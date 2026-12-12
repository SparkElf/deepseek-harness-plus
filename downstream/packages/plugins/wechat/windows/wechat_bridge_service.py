#!/usr/bin/env python3
"""WeChat bridge service (Windows side).

Runs on the Windows machine next to a pinned WeChat PC client (3.9.12.51) and
the WeChatFerry SDK (v39.5.2). Exposes the HTTP contract the DSH plugin dials:

    GET  /status      -> service/mode/versions/login/killSwitch
    GET  /groups      -> [{roomId,name,memberCount}]
    GET  /login/qr    -> {qrBase64}
    GET  /events?cursor=&timeout=  -> long-poll {events,nextCursor}
    POST /send {roomId,text,atWxids?} -> {ok,msgId?,error?}
    POST /kill {enabled} -> {ok}

Every route requires `Authorization: Bearer <token>`. The token is generated on
first start, printed once, and stored in bridge-token.txt beside this script.
The DSH plugin never loads the DLL; only this process does, through wcferry.

Usage:  python wechat_bridge_service.py --host 0.0.0.0 --port 8765
"""

import argparse
import base64
import collections
import ctypes
import hmac
import json
import os
import re
import secrets
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

TOKEN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bridge-token.txt")
PINNED_WECHAT = "3.9.12.51"
PINNED_WCF = "39.5.2"


def load_or_create_token():
    if os.path.exists(TOKEN_FILE):
        with open(TOKEN_FILE, "r", encoding="utf-8") as handle:
            return handle.read().strip()
    token = secrets.token_hex(32)
    with open(TOKEN_FILE, "w", encoding="utf-8") as handle:
        handle.write(token + "\n")
    print("[wechat-bridge] service token (copy into the DSH connect page, shown once):")
    print(token)
    return token


def wechat_exe_version():
    """Read the WeChat.exe file version without extra dependencies."""
    candidates = [
        os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), "Tencent", "WeChat", "WeChat.exe"),
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "Tencent", "WeChat", "WeChat.exe"),
    ]
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Tencent\WeChat") as key:
            install_path, _ = winreg.QueryValueEx(key, "InstallPath")
            candidates.insert(0, os.path.join(install_path, "WeChat.exe"))
    except OSError:
        pass
    for path in candidates:
        if not os.path.exists(path):
            continue
        try:
            size = ctypes.windll.version.GetFileVersionInfoSizeW(path, None)
            if not size:
                continue
            buffer = ctypes.create_string_buffer(size)
            if not ctypes.windll.version.GetFileVersionInfoW(path, 0, size, buffer):
                continue
            value = ctypes.c_void_p()
            length = ctypes.c_uint()
            if not ctypes.windll.version.VerQueryValueW(buffer, "\\", ctypes.byref(value), ctypes.byref(length)):
                continue

            class VS_FIXEDFILEINFO(ctypes.Structure):
                _fields_ = [
                    ("dwSignature", ctypes.c_uint32), ("dwStrucVersion", ctypes.c_uint32),
                    ("dwFileVersionMS", ctypes.c_uint32), ("dwFileVersionLS", ctypes.c_uint32),
                    ("dwProductVersionMS", ctypes.c_uint32), ("dwProductVersionLS", ctypes.c_uint32),
                    ("dwFileFlagsMask", ctypes.c_uint32), ("dwFileFlags", ctypes.c_uint32),
                    ("dwFileOS", ctypes.c_uint32), ("dwFileType", ctypes.c_uint32),
                    ("dwFileSubtype", ctypes.c_uint32), ("dwFileDateMS", ctypes.c_uint32),
                    ("dwFileDateLS", ctypes.c_uint32),
                ]

            info = ctypes.cast(value, ctypes.POINTER(VS_FIXEDFILEINFO)).contents
            ms, ls = info.dwFileVersionMS, info.dwFileVersionLS
            return f"{ms >> 16}.{ms & 0xFFFF}.{ls >> 16}.{ls & 0xFFFF}"
        except OSError:
            continue
    return "unknown"


def wcf_sdk_version():
    try:
        from importlib.metadata import version
        parts = version("wcferry").split(".")
        return ".".join(parts[:3])
    except Exception:
        return "unknown"


class Bridge:
    def __init__(self, sdk_port, ring_capacity):
        self.token = load_or_create_token()
        self.sdk_port = sdk_port
        self.wx = None
        self.wx_error = ""
        self.kill_switch = False
        self.self_wxid = ""
        self.nickname = ""
        self.lock = threading.Lock()
        self.seq = 0
        self.events = collections.deque(maxlen=ring_capacity)
        self.new_event = threading.Condition(self.lock)
        self.contacts = {}
        self.member_counts = {}
        self.running = True

    def start_wcf(self):
        try:
            from wcferry import Wcf
            self.wx = Wcf(port=self.sdk_port, block=False)
            self.wx_error = ""
        except Exception as error:  # noqa: BLE001 - report any SDK failure to /status
            self.wx = None
            self.wx_error = str(error)

    def logged_in(self):
        if self.wx is None:
            return False
        try:
            return bool(self.wx.is_login())
        except Exception:  # noqa: BLE001
            return False

    def refresh_identity(self):
        try:
            self.self_wxid = self.wx.get_self_wxid() or ""
            info = self.wx.get_user_info() or {}
            self.nickname = info.get("name", "") if isinstance(info, dict) else ""
            contacts = self.wx.get_contacts() or []
            self.contacts = {
                row.get("wxid", ""): row.get("name", "")
                for row in contacts if isinstance(row, dict)
            }
        except Exception:  # noqa: BLE001 - identity refresh is best-effort; the watcher retries
            pass

    def on_message(self, msg):
        try:
            if msg.from_self():
                return
            at_list = re.findall(r"<atuserlist>(.*?)</atuserlist>", msg.xml or "", re.S)
            at_ids = [part.strip() for part in (at_list[0].split(",") if at_list else []) if part.strip()]
            event = {
                "seq": None,
                "id": str(msg.id),
                "ts": int(msg.ts),
                "roomId": msg.roomid or "",
                "senderWxid": msg.sender or "",
                "senderName": self.contacts.get(msg.sender, msg.sender or ""),
                "type": "text" if msg.is_text() else str(msg.type),
                "text": msg.content or "",
                "atList": at_ids,
                "isAtSelf": bool(self.self_wxid) and msg.is_at(self.self_wxid),
            }
            with self.new_event:
                self.seq += 1
                event["seq"] = self.seq
                self.events.append(event)
                self.new_event.notify_all()
        except Exception as error:  # noqa: BLE001
            print(f"[wechat-bridge] message callback error: {error}", file=sys.stderr)

    def enable_receiving(self):
        try:
            self.wx.enable_recv_msg(self.on_message)
        except Exception as error:  # noqa: BLE001
            print(f"[wechat-bridge] enable receiving failed: {error}", file=sys.stderr)

    def watcher(self):
        """Watch login state; enable receiving once logged in, re-enable after relogin."""
        receiving = False
        while self.running:
            if self.wx is None:
                self.start_wcf()
                time.sleep(5)
                continue
            if self.logged_in():
                if not receiving:
                    self.refresh_identity()
                    if not self.kill_switch:
                        self.enable_receiving()
                    receiving = True
            else:
                receiving = False
            time.sleep(3)

    def groups(self):
        if self.wx is None or not self.logged_in():
            return []
        rows = []
        try:
            for row in self.wx.get_contacts() or []:
                if not isinstance(row, dict):
                    continue
                wxid = row.get("wxid", "")
                if not wxid.endswith("@chatroom"):
                    continue
                if wxid not in self.member_counts:
                    try:
                        self.member_counts[wxid] = len(self.wx.get_chatroom_members(wxid) or [])
                    except Exception:  # noqa: BLE001 - member count is cosmetic; keep the group listed
                        self.member_counts[wxid] = 0
                rows.append({"roomId": wxid, "name": row.get("name", ""), "memberCount": self.member_counts[wxid]})
        except Exception:  # noqa: BLE001 - a contacts read failure answers an empty list, not a crash
            pass
        return rows

    def qr_base64(self):
        if self.wx is None:
            raise RuntimeError("WeChatFerry SDK is not initialized")
        qr = self.wx.get_qrcode()
        if isinstance(qr, bytes):
            return base64.b64encode(qr).decode("ascii")
        if isinstance(qr, str):
            if qr.startswith("http"):
                raise RuntimeError("QR is a URL; the client expects image bytes: " + qr)
            return qr
        raise RuntimeError("unexpected QR payload type")

    def poll(self, cursor, timeout):
        deadline = time.monotonic() + max(0.0, timeout)
        with self.new_event:
            while True:
                pending = [event for event in self.events if event["seq"] > cursor]
                if pending or time.monotonic() >= deadline:
                    return {"events": pending, "nextCursor": str(self.seq)}
                self.new_event.wait(timeout=min(1.0, max(0.05, deadline - time.monotonic())))

    def send(self, room_id, text, at_wxids):
        if self.kill_switch:
            return {"ok": False, "error": "service kill switch engaged"}
        if self.wx is None or not self.logged_in():
            return {"ok": False, "error": "not logged in"}
        try:
            result = self.wx.send_text(text, room_id, ",".join(at_wxids or []))
            ok = result == 0
            return {"ok": ok, "msgId": f"out-{int(time.time() * 1000)}", **({} if ok else {"error": f"send_text returned {result}"})}
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": str(error)}

    def set_kill(self, enabled):
        self.kill_switch = bool(enabled)
        if self.wx is not None:
            try:
                if self.kill_switch:
                    self.wx.disable_recv_msg()
                elif self.logged_in():
                    self.enable_receiving()
            except Exception:  # noqa: BLE001 - the flag already refuses sends; receiving toggles best-effort
                pass
        return {"ok": True}

    def status(self):
        return {
            "service": "wechat-bridge",
            "mode": "wcf",
            "wechatVersion": wechat_exe_version(),
            "wcfVersion": wcf_sdk_version(),
            "loggedIn": self.logged_in(),
            "wxid": self.self_wxid,
            "nickname": self.nickname,
            "killSwitch": self.kill_switch,
            **({"error": self.wx_error} if self.wx_error else {}),
        }


def make_handler(bridge):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):  # quieter default logging
            sys.stderr.write("[wechat-bridge] " + (fmt % args) + "\n")

        def authorized(self):
            header = self.headers.get("Authorization", "")
            supplied = header[7:] if header.startswith("Bearer ") else ""
            return hmac.compare_digest(supplied, bridge.token)

        def reply(self, status, value):
            body = json.dumps(value, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def read_body(self):
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length > 65536:
                raise ValueError("body too large")
            raw = self.rfile.read(length) if length else b"{}"
            value = json.loads(raw.decode("utf-8") or "{}")
            if not isinstance(value, dict):
                raise ValueError("body must be a JSON object")
            return value

        def do_GET(self):
            if not self.authorized():
                self.reply(401, {"error": "unauthorized"})
                return
            parsed = urlparse(self.path)
            query = parse_qs(parsed.query)
            try:
                if parsed.path == "/status":
                    self.reply(200, bridge.status())
                elif parsed.path == "/groups":
                    self.reply(200, bridge.groups())
                elif parsed.path == "/login/qr":
                    self.reply(200, {"qrBase64": bridge.qr_base64()})
                elif parsed.path == "/events":
                    cursor = int(query.get("cursor", ["0"])[0] or "0")
                    timeout = min(60.0, float(query.get("timeout", ["25000"])[0]) / 1000.0)
                    self.reply(200, bridge.poll(cursor, timeout))
                else:
                    self.reply(404, {"error": "unknown route"})
            except Exception as error:  # noqa: BLE001
                self.reply(500, {"error": str(error)})

        def do_POST(self):
            if not self.authorized():
                self.reply(401, {"error": "unauthorized"})
                return
            parsed = urlparse(self.path)
            try:
                body = self.read_body()
                if parsed.path == "/send":
                    room_id = str(body.get("roomId", ""))
                    text = str(body.get("text", ""))
                    at_wxids = body.get("atWxids") or []
                    if not room_id or not text:
                        self.reply(400, {"error": "roomId and text are required"})
                        return
                    self.reply(200, bridge.send(room_id, text, at_wxids))
                elif parsed.path == "/kill":
                    self.reply(200, bridge.set_kill(body.get("enabled") is True))
                else:
                    self.reply(404, {"error": "unknown route"})
            except Exception as error:  # noqa: BLE001
                self.reply(400, {"error": str(error)})

    return Handler


def main():
    parser = argparse.ArgumentParser(description="WeChat bridge service (Windows side)")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--sdk-port", type=int, default=10086)
    parser.add_argument("--ring-capacity", type=int, default=2000)
    parser.add_argument("--mode", default="wcf", choices=["wcf", "wxauto"])
    args = parser.parse_args()
    if args.mode == "wxauto":
        print("wxauto adapter ships in a later release; for now follow the manual fallback runbook (windows/README.md).")
        sys.exit(2)
    bridge = Bridge(args.sdk_port, args.ring_capacity)
    bridge.start_wcf()
    threading.Thread(target=bridge.watcher, daemon=True).start()
    server = ThreadingHTTPServer((args.host, args.port), make_handler(bridge))
    print(f"[wechat-bridge] listening on {args.host}:{args.port} (WeChat pin {PINNED_WECHAT}, WCF pin {PINNED_WCF})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        bridge.running = False
        bridge.set_kill(True)
        server.server_close()


if __name__ == "__main__":
    main()
