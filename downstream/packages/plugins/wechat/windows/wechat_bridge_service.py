#!/usr/bin/env python3
"""WeChat bridge service (Windows side).

Runs on the Windows machine next to a pinned WeChat PC client (3.9.12.51) and
the WeChatFerry SDK (v39.5.2). Exposes the HTTP contract the DSH plugin dials:

    GET  /status      -> service/mode/versions/login/killSwitch
    GET  /health      -> aggregated service/wechat/login/events-loop health
    GET  /groups      -> [{roomId,name,memberCount}]
    GET  /login/qr    -> {qrBase64}
    GET  /events?cursor=&timeout=  -> long-poll {events,nextCursor}
    POST /send {roomId,text,atWxids?,atNames?,quote?} -> {ok,msgId?,error?}
        (atWxids accepts several wxids; '@all' maps to the transport's @all token;
         hook4 quote={svrid?,text?} quotes the latest message in the open chat via UI)
    POST /revoke {roomId} -> {ok,clicked?,error?}   (hook4: UI-automated recall of newest own message; chat must be open)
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
import html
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
        self.started_at = time.time()
        self.receiving = False
        self.watcher_last_tick = 0.0
        self.last_poll_at = None
        self.last_event_at = None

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
            msg_type = "text" if msg.is_text() else str(msg.type)
            text, extras = _format_message_content(msg_type, msg.content or "")
            event = {
                "seq": None,
                "id": str(msg.id),
                "ts": int(msg.ts),
                "roomId": msg.roomid or "",
                "senderWxid": msg.sender or "",
                "senderName": self.contacts.get(msg.sender, msg.sender or ""),
                "type": msg_type,
                "text": text,
                "atList": at_ids,
                "isAtSelf": bool(self.self_wxid) and msg.is_at(self.self_wxid),
                **extras,
            }
            with self.new_event:
                self.seq += 1
                event["seq"] = self.seq
                self.events.append(event)
                self.last_event_at = time.time()
                self.new_event.notify_all()
        except Exception as error:  # noqa: BLE001
            print(f"[wechat-bridge] message callback error: {error}", file=sys.stderr)

    def enable_receiving(self):
        try:
            self.wx.enable_recv_msg(self.on_message)
            self.receiving = True
        except Exception as error:  # noqa: BLE001
            self.receiving = False
            print(f"[wechat-bridge] enable receiving failed: {error}", file=sys.stderr)

    def watcher(self):
        """Watch login state; enable receiving once logged in, re-enable after relogin."""
        receiving = False
        while self.running:
            self.watcher_last_tick = time.time()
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
                self.receiving = False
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

    def contacts_list(self):
        if self.wx is None or not self.logged_in():
            return []
        rows = []
        try:
            for row in self.wx.get_contacts() or []:
                if not isinstance(row, dict):
                    continue
                wxid = row.get("wxid", "")
                if not wxid or wxid.endswith("@chatroom"):
                    continue
                rows.append({"wxid": wxid, "name": row.get("name", "") or wxid})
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
        self.last_poll_at = time.time()
        deadline = time.monotonic() + max(0.0, timeout)
        with self.new_event:
            while True:
                pending = [event for event in self.events if event["seq"] > cursor]
                if pending or time.monotonic() >= deadline:
                    return {"events": pending, "nextCursor": str(self.seq)}
                self.new_event.wait(timeout=min(1.0, max(0.05, deadline - time.monotonic())))

    def _wcf_room_name(self, room_id, wxid):
        name = ""
        if self.wx is not None:
            try:
                name = self.wx.get_alias_in_chatroom(wxid, room_id) or ""
            except Exception:  # noqa: BLE001 - alias lookup falls back to the contact cache
                name = ""
        return name or self.contacts.get(wxid, "") or ""

    def send(self, room_id, text, at_wxids, at_names=None, quote=None):
        if self.kill_switch:
            return {"ok": False, "error": "service kill switch engaged"}
        if quote is not None:
            return {"ok": False, "error": "quote is only supported in hook4 mode"}
        if self.wx is None or not self.logged_in():
            return {"ok": False, "error": "not logged in"}
        try:
            overrides = at_names or {}
            payload, tokens = _compose_wcf_at(
                text,
                at_wxids,
                lambda wxid: overrides.get(wxid) or (AT_ALL_DISPLAY if wxid == "@all" else self._wcf_room_name(room_id, wxid)),
            )
            result = self.wx.send_text(payload, room_id, ",".join(tokens))
            ok = result == 0
            return {"ok": ok, "msgId": f"out-{int(time.time() * 1000)}", **({} if ok else {"error": f"send_text returned {result}"})}
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": str(error)}


    def set_kill(self, enabled):
        self.kill_switch = bool(enabled)
        if self.wx is not None:
            try:
                if self.kill_switch:
                    self.receiving = False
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

    def health(self):
        now = time.time()
        return _health_payload(
            self.status(),
            watcher_alive=bool(self.watcher_last_tick) and now - self.watcher_last_tick <= 15.0,
            receiving=self.receiving,
            last_poll_at=self.last_poll_at,
            last_event_at=self.last_event_at,
            queued=len(self.events),
            seq=self.seq,
            started_at=self.started_at,
        )


# ---- hook4 mode: WeChat 4.2 client (SQLCipher database receive) ----

import hashlib as _hashlib

HOOK4_ZSTD_MAGIC = b"\x28\xb5\x2f\xfd"


def _hook4_derived_key(path, passphrase_hex):
    """Per-file SQLCipher key: PBKDF2-HMAC-SHA512(passphrase, file salt) + salt."""
    with open(path, "rb") as handle:
        salt = handle.read(16)
    if len(salt) != 16:
        raise ValueError("database has no SQLCipher salt")
    derived = _hashlib.pbkdf2_hmac("sha512", bytes.fromhex(passphrase_hex), salt, 256000, 32).hex()
    return derived + salt.hex()


def _hook4_open(path, passphrase_hex):
    """Open one SQLCipher database; raises when the key is rejected."""
    from sqlcipher3 import dbapi2
    conn = dbapi2.connect(path, check_same_thread=False)
    conn.execute('PRAGMA key = "x\'%s\'";' % _hook4_derived_key(path, passphrase_hex))
    conn.execute("SELECT count(*) FROM sqlite_master").fetchone()
    return conn




def _hook4_weixin_main_pid():
    """Pid of the Weixin.exe process that owns a visible top-level window (or None)."""
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    candidates = []
    cb_type = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def collect(hwnd, _lp):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
            buf = ctypes.create_unicode_buffer(64)
            user32.GetWindowTextW(hwnd, buf, 64)
            if buf.value in ("微信", "Weixin"):
                candidates.append(pid.value)
        return True

    user32.EnumWindows(cb_type(collect), 0)
    if candidates:
        return candidates[0]
    try:
        import subprocess
        out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq Weixin.exe", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=10)
        for line in out.stdout.splitlines():
            parts = [x.strip('"') for x in line.split('","')]
            if len(parts) >= 2 and parts[0].lower() == "weixin.exe":
                return int(parts[1])
    except Exception:  # noqa: BLE001 - best effort lookup
        pass
    return None


def _hook4_inject_dll(pid, dll_path):
    """CreateRemoteThread(LoadLibraryW) into pid. Returns True when the thread was queued."""
    import ctypes
    from ctypes import wintypes

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = wintypes.HANDLE
    k.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    k.VirtualAllocEx.restype = wintypes.LPVOID
    k.VirtualAllocEx.argtypes = [wintypes.HANDLE, wintypes.LPVOID, ctypes.c_size_t, wintypes.DWORD, wintypes.DWORD]
    k.WriteProcessMemory.argtypes = [wintypes.HANDLE, wintypes.LPVOID, wintypes.LPCVOID, ctypes.c_size_t, ctypes.POINTER(ctypes.c_size_t)]
    k.GetModuleHandleW.restype = wintypes.HMODULE
    k.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
    k.GetProcAddress.restype = wintypes.LPVOID
    k.GetProcAddress.argtypes = [wintypes.HMODULE, wintypes.LPCSTR]
    k.CreateRemoteThread.restype = wintypes.HANDLE
    k.CreateRemoteThread.argtypes = [wintypes.HANDLE, wintypes.LPVOID, ctypes.c_size_t, wintypes.LPVOID, wintypes.LPVOID, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]

    handle = k.OpenProcess(0x1F0FFF, False, int(pid))
    if not handle:
        return False
    try:
        payload = dll_path.encode("utf-16le") + b"\x00\x00"
        addr = k.VirtualAllocEx(handle, None, len(payload), 0x1000, 0x04)
        if not addr:
            return False
        written = ctypes.c_size_t(0)
        if not k.WriteProcessMemory(handle, addr, payload, len(payload), ctypes.byref(written)):
            return False
        loader = k.GetProcAddress(k.GetModuleHandleW("kernel32.dll"), b"LoadLibraryW")
        if not loader:
            return False
        tid = wintypes.DWORD(0)
        thread = k.CreateRemoteThread(handle, None, 0, loader, addr, 0, ctypes.byref(tid))
        if not thread:
            return False
        k.WaitForSingleObject(thread, 5000)
        k.CloseHandle(thread)
        return True
    finally:
        k.CloseHandle(handle)


_HOOK4_MSG_TYPES = {
    1: "text", 3: "image", 34: "voice", 42: "card", 43: "video", 47: "emoji",
    48: "location", 49: "appmsg", 10000: "sysmsg",
}
_HOOK4_MSG_TYPE_LABEL = {
    "image": "[图片]", "voice": "[语音]", "video": "[视频]", "emoji": "[表情]",
    "card": "[名片]", "location": "[位置]", "appmsg": "[链接/文件]", "sysmsg": "[系统消息]",
}


def _decode_xml_text(value):
    """Unwrap CDATA, strip nested tags, decode entities, and trim one XML text value."""
    if not isinstance(value, str):
        return ""
    text = re.sub(r"<!\[CDATA\[([\s\S]*?)\]\]>", lambda match: match.group(1), value)
    text = re.sub(r"<[^>]*>", "", text)
    return html.unescape(text).strip()


def _xml_tag_text(xml, tag):
    """Extract one XML tag's unwrapped text; empty when the tag is absent."""
    pattern = r"<%s(?:\s[^>]*)?>([\s\S]*?)</%s>" % (re.escape(tag), re.escape(tag))
    match = re.search(pattern, xml, flags=re.I)
    return _decode_xml_text(match.group(1)) if match is not None else ""


def _parse_xml_attrs(attrs):
    """Parse tag attributes into a lowercase name -> decoded value map."""
    parsed = {}
    pattern = r"""([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')"""
    for match in re.finditer(pattern, attrs, flags=re.S):
        name = match.group(1).lower()
        raw = match.group(2) if match.group(2) is not None else (match.group(3) or "")
        if name and name not in parsed:
            parsed[name] = html.unescape(raw).strip()
    return parsed


def _parse_image_xml(xml):
    """Parse md5/size facts from an <img> element in image or appmsg XML."""
    if not isinstance(xml, str) or "<" not in xml:
        return None
    match = re.search(r"<img\b([^>]*)>", xml, flags=re.I | re.S)
    if match is None:
        return None
    attrs = _parse_xml_attrs(match.group(1))
    info = {}
    md5 = attrs.get("md5", "")
    if md5:
        info["md5"] = md5
    raw_size = attrs.get("size") or attrs.get("length") or ""
    if raw_size.isdigit():
        info["size"] = int(raw_size)
    return info or None


def _parse_appmsg_xml(xml):
    """Parse appmsg (type 49) XML into ({appmsg fields}, quote or None)."""
    if not isinstance(xml, str) or "<" not in xml:
        return {}, None
    quote = None
    refer_match = re.search(r"<refermsg(?:\s[^>]*)?>([\s\S]*?)</refermsg>", xml, flags=re.I)
    if refer_match is not None:
        refer = refer_match.group(1)
        quote_title = _xml_tag_text(refer, "title") or _xml_tag_text(refer, "content")
        quote_ref = _xml_tag_text(refer, "svrid") or _xml_tag_text(refer, "fromusr")
        if quote_title or quote_ref:
            quote = {"title": quote_title, "ref": quote_ref}
    body = re.sub(r"<refermsg(?:\s[^>]*)?>[\s\S]*?</refermsg>", "", xml, count=1, flags=re.I)
    appmsg = {"title": _xml_tag_text(body, "title")}
    des = _xml_tag_text(body, "des")
    url = _xml_tag_text(body, "url")
    subtype_text = _xml_tag_text(body, "type")
    if des:
        appmsg["des"] = des
    if url:
        appmsg["url"] = url
    if subtype_text.isdigit():
        appmsg["subtype"] = int(subtype_text)
    image = _parse_image_xml(body)
    if image:
        appmsg["image"] = image
    return appmsg, quote


def _canonical_msg_type(type_value):
    """Map a numeric or named platform message type to the hook4 name."""
    key = str(type_value or "").strip().lower()
    if key.isdigit():
        return _HOOK4_MSG_TYPES.get(int(key), "other")
    return key or "other"


def _format_message_content(type_value, content):
    """Normalize one message content into (text, extras) for an event payload.

    Appmsg XML becomes title/description/URL lines plus appmsg fields and any
    refermsg quote; image XML keeps the [图片] placeholder and exposes md5/size
    as `image`; sysmsg keeps its raw XML so the plugin can parse revokemsg;
    other non-text types keep their placeholder label.
    """
    raw = content if isinstance(content, str) else ""
    canonical = _canonical_msg_type(type_value)
    if canonical == "text":
        return raw, {}
    if canonical == "appmsg":
        if "<" not in raw:
            return (raw.strip() or _HOOK4_MSG_TYPE_LABEL["appmsg"]), {}
        appmsg, quote = _parse_appmsg_xml(raw)
        title = appmsg.get("title", "")
        des = appmsg.get("des", "")
        url = appmsg.get("url", "")
        lines = [title] if title else []
        if des and des != title:
            lines.append(des)
        if url and url not in (title, des):
            lines.append(url)
        text = "\n".join(lines) if lines else _HOOK4_MSG_TYPE_LABEL["appmsg"]
        extras = {}
        if title or des or url or "subtype" in appmsg or "image" in appmsg:
            extras["appmsg"] = appmsg
        if quote is not None:
            extras["quote"] = quote
        return text, extras
    if canonical == "image":
        image = _parse_image_xml(raw)
        return _HOOK4_MSG_TYPE_LABEL["image"], ({"image": image} if image else {})
    if canonical == "sysmsg":
        return (raw if raw.strip() else _HOOK4_MSG_TYPE_LABEL["sysmsg"]), {}
    return _HOOK4_MSG_TYPE_LABEL.get(canonical, "[其他消息]"), {}




def _hook4_weixin_hwnd(pid):
    """Visible top-level window handle of the given Weixin process, or None."""
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)
    found = []
    cb_type = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def collect(hwnd, _lp):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
            found.append(hwnd)
        return True

    user32.EnumWindows(cb_type(collect), 0)
    return found[0] if found else None


def _hook4_decode_content(raw):
    """message_content -> text; BLOB frames are zstd-compressed."""
    if isinstance(raw, str):
        return raw
    if not raw:
        return ""
    data = bytes(raw)
    if data[:4] == HOOK4_ZSTD_MAGIC:
        try:
            import zstandard
            return zstandard.ZstdDecompressor().decompress(data).decode("utf-8", "ignore")
        except Exception:  # noqa: BLE001 - an undecodable frame yields empty text
            return ""
    return data.decode("utf-8", "ignore")


def _file_version(path):
    """Read a PE file's FileVersion as dotted text."""
    try:
        size = ctypes.windll.version.GetFileVersionInfoSizeW(path, None)
        if not size:
            return ""
        buffer = ctypes.create_string_buffer(size)
        if not ctypes.windll.version.GetFileVersionInfoW(path, 0, size, buffer):
            return ""
        value = ctypes.c_void_p()
        length = ctypes.c_uint()
        if not ctypes.windll.version.VerQueryValueW(buffer, "\\", ctypes.byref(value), ctypes.byref(length)):
            return ""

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
        return ""


def hook4_client_exe():
    """Best-effort path of the Weixin.exe (WeChat 4.x) client."""
    explicit = os.environ.get("WECHAT_HOOK4_EXE", "")
    if explicit and os.path.exists(explicit):
        return explicit
    candidates = []
    try:
        import winreg
        for sub in (r"Software\Tencent\Weixin",):
            for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
                try:
                    with winreg.OpenKey(hive, sub) as key:
                        install, _ = winreg.QueryValueEx(key, "InstallPath")
                        candidates.append(os.path.join(install, "Weixin.exe"))
                except OSError:
                    pass
    except OSError:
        pass
    candidates += [
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "Tencent", "Weixin", "Weixin.exe"),
        r"D:\software\wx\Weixin\Weixin.exe",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return ""



AT_ALL_DISPLAY = "所有人"
AT_ALL_WCF_TOKEN = "notify@all"


def _normalize_at_list(at_wxids):
    """Normalize optional atWxids entries; any @all spelling becomes one '@all' entry."""
    normalized = []
    for value in at_wxids or []:
        item = str(value or "").strip()
        if not item:
            continue
        if item.lower() in ("@all", "notify@all"):
            item = "@all"
        if item not in normalized:
            normalized.append(item)
    return normalized


def _compose_wcf_at(text, at_wxids, name_for):
    """Build the WeChatFerry message text and aters list for atWxids.

    WeChatFerry expects one '@' placeholder in the message text per aters entry
    and uses the special token 'notify@all' for @all. Entries whose display name
    cannot be resolved are omitted from both text and aters so the counts stay
    aligned and the message still sends.
    """
    mentions = []
    tokens = []
    for wxid in _normalize_at_list(at_wxids):
        if wxid == "@all":
            token, name = AT_ALL_WCF_TOKEN, AT_ALL_DISPLAY
        else:
            token, name = wxid, (name_for(wxid) or "")
        if not name or token in tokens:
            continue
        mentions.append("@" + name + "\u2005")
        tokens.append(token)
    return "".join(mentions) + text, tokens


# WeChat 4.2.1.53 message context menu order: 复制, 放大阅读, 翻译, 搜一搜,
# 转发..., 收藏, 多选, 提醒, 引用, (置顶,). 「引用」 is the 9th item both for
# group chats (11 items with 置顶) and private chats (10 items without it).
QUOTE_MENU_INDEX = 8
QUOTE_MENU_DOWN_PRESSES = QUOTE_MENU_INDEX + 1


def _parse_quote_request(value):
    """Validate the optional /send quote payload into ({svrid, text} or None, error)."""
    if value is None:
        return None, ""
    if not isinstance(value, dict):
        return None, "quote must be an object with svrid and/or text"
    raw_svrid = value.get("svrid")
    raw_text = value.get("text")
    if isinstance(raw_svrid, bool) or (raw_svrid is not None and not isinstance(raw_svrid, (str, int))):
        return None, "quote.svrid must be a string"
    if raw_text is not None and not isinstance(raw_text, str):
        return None, "quote.text must be a string"
    svrid = str(raw_svrid).strip() if raw_svrid is not None else ""
    text = raw_text.strip() if isinstance(raw_text, str) else ""
    if not svrid and not text:
        return None, "quote requires svrid or text"
    return {"svrid": svrid, "text": text}, ""


def _quote_matches_latest(quote, server_id, content):
    """Whether the normalized quote guard identifies the latest message row."""
    svrid = (quote or {}).get("svrid", "")
    if svrid:
        return str(server_id if server_id is not None else "") == svrid
    expected = (quote or {}).get("text", "").strip()
    if not expected:
        return False
    if isinstance(content, (bytes, bytearray, memoryview)):
        decoded = _hook4_decode_content(content)
    else:
        decoded = str(content or "")
    return decoded == expected or expected in decoded


def _group_row_bands(rows):
    """Group sorted bright screenshot row indices into context-menu text bands."""
    bands = []
    for y in rows:
        if bands and y - bands[-1][1] <= 3:
            bands[-1][1] = y
        else:
            bands.append([y, y])
    return [(start, end) for start, end in bands if end - start >= 8]


def _quote_menu_row(rows):
    """Return the (start, end) band of the 「引用」 context-menu item, or None."""
    return rows[QUOTE_MENU_INDEX] if len(rows) > QUOTE_MENU_INDEX else None


def _is_quote_reply_for(content, target_svrid, text=""):
    """Whether a stored message body is a type-57 quote reply referencing target_svrid."""
    if isinstance(content, (bytes, bytearray, memoryview)):
        raw = _hook4_decode_content(content)
    else:
        raw = str(content or "")
    appmsg, quote = _parse_appmsg_xml(raw)
    if appmsg.get("subtype") != 57 or quote is None:
        return False
    if str(quote.get("ref", "")) != str(target_svrid):
        return False
    if text and appmsg.get("title", "") != text:
        return False
    return True


def _health_payload(status, *, watcher_alive, receiving, last_poll_at, last_event_at, queued, seq, started_at, poll_error=""):
    """Aggregate service/wechat/login/events-loop state for GET /health."""
    logged_in = bool(status.get("loggedIn"))
    kill_switch = bool(status.get("killSwitch"))
    status_error = str(status.get("error", "") or "")
    poll_error = str(poll_error or "")
    ok = bool(logged_in and watcher_alive and not kill_switch and not status_error and not poll_error)
    now = time.time()
    return {
        "ok": ok,
        "service": status.get("service", "wechat-bridge"),
        "mode": status.get("mode", ""),
        "time": round(now, 3),
        "uptimeSec": round(max(0.0, now - started_at), 3) if started_at else 0.0,
        "wechat": {
            "version": status.get("wechatVersion", ""),
            "wcfVersion": status.get("wcfVersion", ""),
        },
        "login": {
            "loggedIn": logged_in,
            "wxid": status.get("wxid", ""),
            "nickname": status.get("nickname", ""),
        },
        "killSwitch": kill_switch,
        "events": {
            "watcherAlive": bool(watcher_alive),
            "receiving": bool(receiving),
            "lastPollAt": last_poll_at,
            "lastEventAt": last_event_at,
            "queued": int(queued),
            "seq": int(seq),
            "error": poll_error,
        },
        **({"error": status_error} if status_error else {}),
    }


def _pb_varint(buf, i):
    shift = 0
    value = 0
    while i < len(buf):
        byte = buf[i]
        i += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, i
        shift += 7
        if shift > 63:
            break
    return None, i


def _pb_fields(buf):
    """Yield (field number, wire type, value) from protobuf bytes; stop safely on truncation."""
    i = 0
    end = len(buf)
    while i < end:
        tag = buf[i]
        i += 1
        number, wire = tag >> 3, tag & 7
        if number == 0:
            return
        if wire == 0:
            value, i = _pb_varint(buf, i)
            if value is None:
                return
            yield number, wire, value
        elif wire == 2:
            length, i = _pb_varint(buf, i)
            if length is None or length < 0 or i + length > end:
                return
            yield number, wire, buf[i:i + length]
            i += length
        elif wire == 1:
            if i + 8 > end:
                return
            yield number, wire, buf[i:i + 8]
            i += 8
        elif wire == 5:
            if i + 4 > end:
                return
            yield number, wire, buf[i:i + 4]
            i += 4
        else:
            return


def _decode_pb_text(raw):
    return raw.decode("utf-8", "ignore").replace("\x00", "").strip()


def _valid_member_text(value, limit):
    return bool(value) and len(value) <= limit and not any(ord(ch) < 32 or ch == "\ufffd" for ch in value)


def _parse_member_entry(entry):
    """Parse one ChatRoomMember entry: field 1 = wxid, field 2 = room display name."""
    wxid = name = ""
    for number, wire, value in _pb_fields(entry):
        if wire != 2:
            continue
        if number == 1 and not wxid:
            wxid = _decode_pb_text(value)
        elif number == 2 and not name:
            name = _decode_pb_text(value)
    if not _valid_member_text(wxid, 128) or wxid.endswith("@chatroom"):
        return "", ""
    if not _valid_member_text(name, 200):
        name = ""
    return wxid, name


def _parse_room_ext_members(buffer):
    """Extract [(wxid, group display name)] from chat_room.ext_buffer.

    Top-level field 1 is the repeated ChatRoomMember list in WeChat 4.0 while
    some 4.2 builds use top-level field 2; both carry field 1 = wxid and field 2
    = room display name. A single wrapper level and unknown/truncated fields are
    tolerated so one malformed entry never drops the rest of the members.
    """
    if not isinstance(buffer, (bytes, bytearray, memoryview)):
        return []
    data = bytes(buffer)
    entries = []
    seen = set()

    def collect(buf, depth):
        for number, wire, value in _pb_fields(buf):
            if wire != 2 or number not in (1, 2):
                continue
            wxid, name = _parse_member_entry(value)
            if wxid and name:
                if wxid not in seen:
                    seen.add(wxid)
                    entries.append((wxid, name))
                continue
            if depth > 0:
                before = len(entries)
                collect(value, depth - 1)
                if len(entries) == before and wxid and wxid not in seen:
                    seen.add(wxid)
                    entries.append((wxid, ""))
            elif wxid and wxid not in seen:
                seen.add(wxid)
                entries.append((wxid, ""))

    collect(data, 1)
    return entries


def _parse_room_ext(buffer):
    """chat_room.ext_buffer -> {group display name: wxid} (group nicknames)."""
    shown = {}
    for wxid, name in _parse_room_ext_members(buffer):
        if wxid and name:
            shown.setdefault(name, wxid)
    return shown


def _merge_room_display(group_nicknames, members):
    """Merge group-specific nicknames with member-list names for one room.

    Group nicknames from ext_buffer take priority; members without one fall back
    to the member list display name (contact remark/nickname/alias), so newly
    created groups without room nicknames still populate _room_display and
    resolve @ mentions without atNames overrides.
    """
    merged = {}
    seen_wxids = set()
    for name, wxid in (group_nicknames or {}).items():
        if name and wxid and name not in merged and wxid not in seen_wxids:
            merged[name] = wxid
            seen_wxids.add(wxid)
    for member in members or []:
        wxid = str((member or {}).get("wxid", "") or "")
        name = str((member or {}).get("name", "") or "")
        if not wxid or not name or wxid in seen_wxids or name in merged:
            continue
        merged[name] = wxid
        seen_wxids.add(wxid)
    return merged


class Hook4Bridge:
    """WeChat 4.2 (hook4) bridge: receive from the SQLCipher message databases.

    Receive reads the per-conversation Msg_* tables of the local WeChat 4.2
    database and emits inbox events through the same HTTP contract as wcf.
    Sending needs the native hook DLL (not wired yet) and answers with a
    clear error until that transport exists.
    """

    def __init__(self, key_file, ring_capacity=2000):
        self.token = load_or_create_token()
        self.key_file = key_file
        self.kill_switch = False
        self.self_wxid = ""
        self.nickname = ""
        self.lock = threading.Lock()
        self.seq = 0
        self.events = collections.deque(maxlen=ring_capacity)
        self.new_event = threading.Condition(self.lock)
        self.contacts = {}
        self._name_to_wxid = {}
        self._room_display = {}
        self._room_members = {}
        self.group_rows = []
        self.running = True
        self.ready = False
        self.error = ""
        self.started_at = time.time()
        self.watcher_last_tick = 0.0
        self.last_poll_at = None
        self.last_event_at = None
        self.poll_error = ""
        self._passphrase = ""
        self._db_root = ""
        self._shards = []
        self._group_tables = {}
        self._cursors = {}
        self._db_lock = threading.Lock()
        self._load()

    def _find_db_root(self):
        explicit = os.environ.get("WECHAT_HOOK4_DB_ROOT", "")
        if explicit and os.path.isdir(explicit):
            return explicit
        base = os.path.join(os.path.expanduser("~"), "xwechat_files")
        try:
            names = sorted(os.listdir(base))
        except OSError:
            names = []
        for name in names:
            candidate = os.path.join(base, name, "db_storage")
            if os.path.isdir(candidate):
                return candidate
        raise RuntimeError("xwechat_files db_storage not found")

    def _load(self):
        try:
            with open(self.key_file, "r", encoding="utf-8") as handle:
                self._passphrase = handle.read().strip()
            if len(self._passphrase) != 64:
                raise ValueError("key file is not a 64-hex database key")
            self._db_root = self._find_db_root()
            owner = os.path.basename(os.path.dirname(self._db_root))
            parts = owner.split("_")
            if len(parts) >= 2 and parts[0] == "wxid":
                self.self_wxid = parts[0] + "_" + parts[1]
            self._load_contacts()
            self._load_message_shards()
            self.ready = True
        except Exception as error:  # noqa: BLE001 - surfaced through /status
            self.error = str(error)

    def _load_contacts(self):
        contact_db = os.path.join(self._db_root, "contact", "contact.db")
        conn = _hook4_open(contact_db, self._passphrase)
        try:
            rows = conn.execute(
                "SELECT username, COALESCE(NULLIF(remark,''), NULLIF(nick_name,''), NULLIF(alias,''), username) FROM contact"
            ).fetchall()
            self.contacts = {username: name for username, name in rows if username}
            names = {}
            for username, name in self.contacts.items():
                if name and name not in names:
                    names[name] = username
            self._name_to_wxid = names
            if self.self_wxid:
                row = conn.execute("SELECT nick_name FROM contact WHERE username = ?", (self.self_wxid,)).fetchone()
                self.nickname = (row[0] if row and row[0] else self.contacts.get(self.self_wxid, ""))
            counts = {}
            try:
                for username, count in conn.execute(
                    "SELECT c.username, COUNT(*) FROM chatroom_member m JOIN contact c ON c.id = m.room_id GROUP BY m.room_id"
                ):
                    counts[username] = count
            except Exception:  # noqa: BLE001 - member counts are cosmetic
                counts = {}
            room_nicknames = {}
            try:
                for room, ext in conn.execute("SELECT username, ext_buffer FROM chat_room"):
                    if not ext:
                        continue
                    parsed = {}
                    for wxid, display in _parse_room_ext_members(bytes(ext)):
                        name = display or self.contacts.get(wxid, "")
                        if name:
                            parsed.setdefault(name, wxid)
                    if parsed:
                        room_nicknames[room] = parsed
            except Exception:  # noqa: BLE001 - group nicknames are best-effort enrichment
                room_nicknames = {}
            self.group_rows = [
                {"roomId": username, "name": name, "memberCount": int(counts.get(username, 0))}
                for username, name in self.contacts.items()
                if username.endswith("@chatroom")
            ]
            members = {}
            try:
                for room_username, member_username, member_name in conn.execute(
                    "SELECT r.username, c.username, COALESCE(NULLIF(c.remark,''), NULLIF(c.nick_name,''), c.alias, c.username) "
                    "FROM chatroom_member m JOIN contact r ON r.id = m.room_id JOIN contact c ON c.id = m.member_id"
                ):
                    members.setdefault(room_username, []).append({"wxid": member_username, "name": member_name or member_username})
            except Exception:  # noqa: BLE001 - members are best-effort enrichment
                members = {}
            self._room_members = members
            self._room_display = {}
            for room in set(room_nicknames) | set(members):
                merged = _merge_room_display(room_nicknames.get(room, {}), members.get(room, []))
                if merged:
                    self._room_display[room] = merged
        finally:
            conn.close()

    def _load_message_shards(self):
        msg_dir = os.path.join(self._db_root, "message")
        try:
            names = sorted(name for name in os.listdir(msg_dir) if name.startswith("message_") and name.endswith(".db"))
        except OSError:
            names = []
        table_to_room = {
            "Msg_" + _hashlib.md5(room.encode("utf-8")).hexdigest(): room
            for room in self.contacts
        }
        for name in names:
            path = os.path.join(msg_dir, name)
            try:
                conn = _hook4_open(path, self._passphrase)
            except Exception:  # noqa: BLE001 - other shards stay usable
                continue
            try:
                tables = {
                    row[0] for row in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'Msg\\_%' ESCAPE '\\'"
                    )
                }
                name2id = {}
                try:
                    for rowid, user_name in conn.execute("SELECT rowid, user_name FROM Name2Id"):
                        name2id[rowid] = user_name
                except Exception:  # noqa: BLE001 - sender names degrade to empty
                    name2id = {}
                index = len(self._shards)
                self._shards.append((conn, name2id))
                for table in tables & table_to_room.keys():
                    self._group_tables[(index, table)] = table_to_room[table]
                    try:
                        max_id = conn.execute('SELECT COALESCE(MAX(local_id), 0) FROM "%s"' % table).fetchone()[0]
                    except Exception:  # noqa: BLE001 - treat unreadable table as empty
                        max_id = 0
                    self._cursors[(index, table)] = int(max_id)
            except Exception:  # noqa: BLE001 - keep the other shards
                pass

    def _mentions(self, text, room=None):
        names = re.findall(r"@([^\u2005]{1,80})\u2005", text)
        at = []
        room_names = self._room_display.get(room, {}) if room else {}
        for name in names:
            wxid = room_names.get(name) or self._name_to_wxid.get(name)
            if wxid and wxid not in at:
                at.append(wxid)
        return names, at

    def _poll_once(self):
        with self._db_lock:
            self._poll_once_locked()

    def _poll_once_locked(self):
        for (index, table), room in list(self._group_tables.items()):
            if index >= len(self._shards):
                continue
            conn, name2id = self._shards[index]
            cursor = self._cursors.get((index, table), 0)
            try:
                rows = conn.execute(
                    'SELECT local_id, server_id, local_type, real_sender_id, create_time, message_content '
                    'FROM "%s" WHERE local_id > ? ORDER BY local_id' % table,
                    (cursor,),
                ).fetchall()
            except Exception:  # noqa: BLE001 - try again next tick
                continue
            for local_id, server_id, local_type, real_sender_id, created, raw in rows:
                self._cursors[(index, table)] = int(local_id)
                base_type = int(local_type) & 0xFFFFFFFF
                type_name = _HOOK4_MSG_TYPES.get(base_type, "other")
                text, extras = _format_message_content(type_name, _hook4_decode_content(raw))
                sender = name2id.get(real_sender_id, "")
                if sender and sender == self.self_wxid and os.environ.get("WECHAT_HOOK4_SELF_EVENTS", "") != "1":
                    continue
                prefix = sender + ":\n" if sender else ""
                if prefix and text.startswith(prefix):
                    text = text[len(prefix):]
                elif ":\\n" in text[:80]:
                    candidate = text.split(":\n", 1)[0]
                    if candidate and candidate in name2id.values():
                        sender = candidate
                        text = text.split(":\n", 1)[1]
                names, at = self._mentions(text, room)
                event = {
                    "seq": None,
                    "id": str(server_id or local_id),
                    "ts": int(created),
                    "roomId": room,
                    "senderWxid": sender,
                    "senderName": self.contacts.get(sender, sender),
                    "type": type_name,
                    "text": text,
                    "atList": at,
                    "isAtSelf": (self.nickname != "" and self.nickname in names) or (self.self_wxid in at) or any(self._room_display.get(room, {}).get(name) == self.self_wxid for name in names),
                    **extras,
                }
                with self.new_event:
                    self.seq += 1
                    event["seq"] = self.seq
                    self.events.append(event)
                    self.last_event_at = time.time()
                    self.new_event.notify_all()

    def watcher(self):
        last_anchor_check = 0.0
        while self.running:
            self.watcher_last_tick = time.time()
            if self.ready:
                try:
                    self._poll_once()
                    self.last_poll_at = time.time()
                    self.poll_error = ""
                except Exception as error:  # noqa: BLE001 - keep polling
                    self.poll_error = str(error)
                    print(f"[wechat-bridge] hook4 poll error: {error}", file=sys.stderr)
                if time.monotonic() - last_anchor_check > 15.0:
                    last_anchor_check = time.monotonic()
                    try:
                        self.ensure_sender_anchor()
                    except Exception:  # noqa: BLE001 - anchor recovery is best effort
                        pass
            time.sleep(1.5)

    def status(self):
        exe = hook4_client_exe()
        return {
            "service": "wechat-bridge",
            "mode": "hook4",
            "wechatVersion": _file_version(exe) if exe else "",
            "wcfVersion": "",
            "loggedIn": bool(self.ready),
            "wxid": self.self_wxid,
            "nickname": self.nickname,
            "killSwitch": self.kill_switch,
            **({"error": self.error} if self.error else {}),
        }

    def health(self):
        now = time.time()
        return _health_payload(
            self.status(),
            watcher_alive=bool(self.watcher_last_tick) and now - self.watcher_last_tick <= 15.0,
            receiving=self.ready,
            last_poll_at=self.last_poll_at,
            last_event_at=self.last_event_at,
            queued=len(self.events),
            seq=self.seq,
            started_at=self.started_at,
            poll_error=self.poll_error,
        )

    def groups(self):
        return [] if not self.ready else self.group_rows

    def ensure_sender_anchor(self):
        """If this.txt points at a dead Weixin process, inject thisprobe into the current one."""
        this_file = os.environ.get("WECHAT_HOOK4_THIS_FILE", r"D:\tmp\wxbridge\this.txt")
        pid = 0
        try:
            pid = int(open(this_file, "r", encoding="utf-8").read().split()[0])
        except Exception:  # noqa: BLE001
            pid = 0
        alive = False
        if pid:
            try:
                import ctypes as _ct
                _k32 = _ct.WinDLL("kernel32", use_last_error=True)
                _h = _k32.OpenProcess(0x400, False, pid)
                if _h:
                    alive = True
                    _k32.CloseHandle(_h)
            except Exception:  # noqa: BLE001
                alive = False
        if alive:
            return {"ok": True, "action": "none", "pid": pid}
        new_pid = _hook4_weixin_main_pid()
        if not new_pid:
            return {"ok": False, "error": "Weixin main window not found"}
        dll = os.environ.get("WECHAT_HOOK4_THISPROBE", os.path.join(os.path.dirname(os.path.abspath(__file__)), "thisprobe.dll"))
        if not os.path.isfile(dll):
            return {"ok": False, "error": "thisprobe.dll not found: %s" % dll}
        injected = _hook4_inject_dll(new_pid, dll)
        bootstrapped = False
        if injected:
            # Only auto-trigger the anchor capture when the most recent session is a one-to-one chat.
            # A group would receive an unintended visible message, so groups wait for a manual send.
            safe = False
            try:
                session_path = os.path.join(self._db_root, "session", "session.db")
                conn = _hook4_open(session_path, self._passphrase)
                try:
                    row = conn.execute("SELECT username FROM SessionTable ORDER BY sort_timestamp DESC LIMIT 1").fetchone()
                finally:
                    conn.close()
                safe = bool(row and row[0] and not str(row[0]).endswith("@chatroom"))
            except Exception:  # noqa: BLE001 - unknown session: stay safe, no auto send
                safe = False
            if safe:
                try:
                    import ctypes
                    from ctypes import wintypes
                    user32 = ctypes.WinDLL("user32", use_last_error=True)
                    hwnd = _hook4_weixin_hwnd(new_pid)
                    if hwnd:
                        text = os.environ.get("WECHAT_HOOK4_BOOTSTRAP_TEXT", "[wechat-hook4] auto reconnect")
                        data = text.encode("utf-16-le")
                        for i in range(0, len(data), 2):
                            user32.PostMessageW(hwnd, 0x0102, int.from_bytes(data[i:i + 2], "little"), 0)
                        time.sleep(0.05)
                        user32.PostMessageW(hwnd, 0x0100, 0x0D, 0x001C0001)
                        user32.PostMessageW(hwnd, 0x0101, 0x0D, 0xC01C0001)
                        bootstrapped = True
                        time.sleep(0.8)
                except Exception:  # noqa: BLE001 - bootstrap is best effort
                    bootstrapped = False
        return {"ok": bool(injected), "pid": new_pid, "injected": bool(injected), "bootstrapped": bootstrapped,
                "note": "this anchor is captured when the UI send path fires"}

    def contacts_list(self):
        if not getattr(self, "ready", False):
            return []
        return [{"wxid": wxid, "name": name} for wxid, name in self.contacts.items() if wxid and not wxid.endswith("@chatroom")]

    def members(self, room_id):
        if not getattr(self, "ready", False):
            return []
        return list(getattr(self, "_room_members", {}).get(room_id, []))

    def messages(self, room_id, limit=50):
        """Recent messages of a conversation, read straight from the SQLCipher message shards."""
        if not getattr(self, "ready", False) or not room_id:
            return []
        limit = max(1, min(500, int(limit or 50)))
        table = "Msg_" + _hashlib.md5(room_id.encode("utf-8")).hexdigest()
        rows_out = []
        for index, (conn, name2id) in enumerate(self._shards):
            try:
                rows = conn.execute(
                    'SELECT local_id, create_time, real_sender_id, message_content FROM "%s" ORDER BY local_id DESC LIMIT ?' % table,
                    (limit,),
                ).fetchall()
            except Exception:  # noqa: BLE001 - table missing in this shard
                continue
            for local_id, create_time, real_sender_id, raw in rows:
                sender = name2id.get(real_sender_id, "")
                rows_out.append({
                    "localId": local_id,
                    "ts": int(create_time or 0),
                    "senderWxid": sender,
                    "senderName": self.contacts.get(sender, ""),
                    "text": _hook4_decode_content(raw)[:4000],
                })
        rows_out.sort(key=lambda row: row["ts"], reverse=True)
        return rows_out[:limit]

    def qr_base64(self):
        raise RuntimeError("hook4 mode has no QR login; sign in with the WeChat client")

    def poll(self, cursor, timeout):
        deadline = time.monotonic() + max(0.0, timeout)
        with self.new_event:
            while True:
                pending = [event for event in self.events if event["seq"] > cursor]
                if pending or time.monotonic() >= deadline:
                    return {"events": pending, "nextCursor": str(self.seq)}
                self.new_event.wait(timeout=min(1.0, max(0.05, deadline - time.monotonic())))

    def _room_nickname(self, room, wxid, overrides=None):
        """Display name the mention picker filters on: override, group nickname, else contact name."""
        if overrides and overrides.get(wxid):
            return overrides[wxid]
        if wxid == "@all":
            return AT_ALL_DISPLAY
        for nick, member in (self._room_display.get(room, {}) or {}).items():
            if member == wxid and nick:
                return nick
        return self.contacts.get(wxid, "")

    def _ui_send_raw(self, room_id, text, at_wxids=None, at_names=None):
        """Send text by temporarily pointing the client's current-chat wxid at room_id."""
        import struct
        from ctypes import wintypes

        this_file = os.environ.get("WECHAT_HOOK4_THIS_FILE", r"D:\tmp\wxbridge\this.txt")
        try:
            with open(this_file, "r", encoding="utf-8") as handle:
                parts = handle.read().split()
            pid, this_ptr = int(parts[0]), int(parts[1], 16)
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "sender anchor missing: %s" % error}
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        k32.OpenProcess.restype = wintypes.HANDLE
        handle = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
        if not handle:
            return {"ok": False, "error": "cannot open WeChat process"}

        def rd(addr, n):
            buf = ctypes.create_string_buffer(n)
            got = ctypes.c_size_t(0)
            if not k32.ReadProcessMemory(handle, ctypes.c_void_p(addr), buf, n, ctypes.byref(got)):
                raise OSError("ReadProcessMemory failed")
            return buf.raw[:got.value]

        def wr(addr, data):
            n = ctypes.c_size_t(0)
            if not k32.WriteProcessMemory(handle, ctypes.c_void_p(addr), data, len(data), ctypes.byref(n)):
                raise OSError("WriteProcessMemory failed")

        base = this_ptr + 0x270
        try:
            raw = rd(base, 0x20)
            ptr = struct.unpack_from("<Q", raw, 0)[0]
            size = struct.unpack_from("<Q", raw, 0x10)[0]
            cap = struct.unpack_from("<Q", raw, 0x18)[0]
            buf = ptr if cap >= 16 else base
            old = rd(buf, size) if size else b""
            data = room_id.encode("utf-8")
            if len(data) > cap:
                return {"ok": False, "error": "room id exceeds target capacity"}
            wr(buf, data + b"\x00")
            wr(base + 0x10, struct.pack("<Q", len(data)))
            try:
                found = []
                callback = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

                def collect(hwnd, _lparam):
                    owner = wintypes.DWORD()
                    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
                    if owner.value == pid and user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
                        found.append(hwnd)
                    return True

                user32.EnumWindows(callback(collect), 0)
                hwnd = found[0] if found else None
                if not hwnd:
                    return {"ok": False, "error": "WeChat window not found"}
                rect = wintypes.RECT()
                if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
                    width = rect.right - rect.left
                    height = rect.bottom - rect.top
                    px = int(width * 0.62)
                    py = int(height * 0.84)
                    if at_wxids:
                        # The @ member picker only appears after a real foreground click on the
                        # input box; a posted mouse message types text but raises no picker.
                        user32.SetForegroundWindow(hwnd)
                        user32.SetCursorPos(rect.left + px, rect.top + py)
                        user32.mouse_event(0x0002, 0, 0, 0, 0)
                        user32.mouse_event(0x0004, 0, 0, 0, 0)
                        time.sleep(0.3)
                    else:
                        point = (py << 16) | (px & 0xFFFF)
                        user32.PostMessageW(hwnd, 0x0200, 0, point)
                        user32.PostMessageW(hwnd, 0x0201, 1, point)
                        user32.PostMessageW(hwnd, 0x0202, 0, point)
                        time.sleep(0.15)
                for wxid in at_wxids or []:
                    nick = self._room_nickname(room_id, wxid, at_names)
                    if not nick:
                        continue
                    user32.PostMessageW(hwnd, 0x0102, ord("@"), 0)
                    time.sleep(0.35)
                    for ch in nick:
                        user32.PostMessageW(hwnd, 0x0102, ord(ch), 0)
                        time.sleep(0.07)
                    time.sleep(0.9)
                    user32.PostMessageW(hwnd, 0x0100, 0x0D, 0x001C0001)
                    user32.PostMessageW(hwnd, 0x0101, 0x0D, 0xC01C0001)
                    time.sleep(0.7)
                payload = text.encode("utf-16-le")
                for i in range(0, len(payload), 2):
                    user32.PostMessageW(hwnd, 0x0102, int.from_bytes(payload[i:i + 2], "little"), 0)
                time.sleep(0.05)
                user32.PostMessageW(hwnd, 0x0100, 0x0D, 0x001C0001)
                user32.PostMessageW(hwnd, 0x0101, 0x0D, 0xC01C0001)
                time.sleep(0.5)
            finally:
                try:
                    wr(buf, (old + b"\x00") if old else b"\x00")
                    wr(base + 0x10, struct.pack("<Q", size))
                except Exception:  # noqa: BLE001
                    pass
        finally:
            k32.CloseHandle(handle)
        return {"ok": True}

    def _table_snapshot(self, table):
        with self._db_lock:
            out = []
            for conn, _name2id in self._shards:
                try:
                    row = conn.execute('SELECT COALESCE(MAX(local_id), 0) FROM "%s"' % table).fetchone()
                    out.append(int(row[0]) if row else 0)
                except Exception:  # noqa: BLE001
                    out.append(-1)
            return out

    def _wait_sent(self, table, before, text, timeout=3.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            with self._db_lock:
                for index, (conn, _name2id) in enumerate(self._shards):
                    floor = before[index] if index < len(before) else 0
                    try:
                        rows = conn.execute(
                            'SELECT local_id, server_id, message_content FROM "%s" WHERE local_id > ?' % table,
                            (max(floor, 0),),
                        ).fetchall()
                    except Exception:  # noqa: BLE001
                        continue
                    for local_id, server_id, raw in rows:
                        if _hook4_decode_content(raw) == text:
                            return str(server_id or local_id)
            time.sleep(0.1)
        return None

    def _latest_message_row(self, room_id):
        """Latest stored message of room_id as {localId, serverId, sender, content}, or None."""
        table = "Msg_" + _hashlib.md5(room_id.encode("utf-8")).hexdigest()
        latest = None
        with self._db_lock:
            for conn, name2id in self._shards:
                try:
                    row = conn.execute(
                        'SELECT local_id, server_id, real_sender_id, message_content FROM "%s" ORDER BY local_id DESC LIMIT 1' % table
                    ).fetchone()
                except Exception:  # noqa: BLE001 - table missing in this shard
                    continue
                if row is None:
                    continue
                local_id = int(row[0])
                if latest is None or local_id > latest[0]:
                    latest = (local_id, row[1], name2id.get(row[2], ""), row[3])
        if latest is None:
            return None
        return {"localId": latest[0], "serverId": latest[1], "sender": latest[2], "content": latest[3]}

    def _wait_quote_sent(self, table, before, text, target_svrid, timeout=4.0):
        """Wait for a new type-57 quote reply; returns (msg_id or None, plain_text_seen)."""
        deadline = time.monotonic() + timeout
        plain_seen = False
        while time.monotonic() < deadline:
            with self._db_lock:
                for index, (conn, _name2id) in enumerate(self._shards):
                    floor = before[index] if index < len(before) else 0
                    try:
                        rows = conn.execute(
                            'SELECT local_id, server_id, local_type, message_content FROM "%s" WHERE local_id > ?' % table,
                            (max(floor, 0),),
                        ).fetchall()
                    except Exception:  # noqa: BLE001
                        continue
                    for local_id, server_id, local_type, raw in rows:
                        decoded = _hook4_decode_content(raw)
                        if _is_quote_reply_for(decoded, target_svrid, text):
                            return str(server_id or local_id), False
                        if (int(local_type) & 0xFFFFFFFF) == 1 and decoded == text:
                            plain_seen = True
            time.sleep(0.1)
        return None, plain_seen

    def _quote_ui_send_raw(self, room_id, text, target_svrid):
        """Quote the latest message in the open room via the context menu, type text, press Enter.

        The target chat must be the currently open chat with the newest message
        at the bottom; the bubble is located as the lowest green (own) bubble.
        """
        import struct
        from ctypes import wintypes

        try:
            from PIL import ImageGrab
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "ui automation unavailable: %s" % error}
        this_file = os.environ.get("WECHAT_HOOK4_THIS_FILE", r"D:\tmp\wxbridge\this.txt")
        try:
            parts = open(this_file, "r", encoding="utf-8").read().split()
            pid, this_ptr = int(parts[0]), int(parts[1], 16)
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "sender anchor missing: %s" % error}
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        try:
            user32.SetProcessDPIAware()
        except Exception:  # noqa: BLE001
            pass
        k32.OpenProcess.restype = wintypes.HANDLE
        hproc = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
        if not hproc:
            return {"ok": False, "error": "cannot open WeChat process"}

        def rd(addr, n):
            buf = ctypes.create_string_buffer(n)
            got = ctypes.c_size_t(0)
            if not k32.ReadProcessMemory(hproc, ctypes.c_void_p(addr), buf, n, ctypes.byref(got)):
                raise OSError("ReadProcessMemory failed")
            return buf.raw[:got.value]

        try:
            base = this_ptr + 0x270
            raw = rd(base, 0x20)
            ptr = struct.unpack_from("<Q", raw, 0)[0]
            size = struct.unpack_from("<Q", raw, 0x10)[0]
            cap = struct.unpack_from("<Q", raw, 0x18)[0]
            buf = ptr if cap >= 16 else base
            current = rd(buf, size).decode("utf-8", "ignore") if size else ""
        finally:
            k32.CloseHandle(hproc)
        if current != room_id:
            return {"ok": False, "error": "quote send requires the target chat to be open; current chat is %r" % current}

        found = []
        cb = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

        def collect(hwnd, _lp):
            owner = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
            if owner.value == pid and user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
                found.append(hwnd)
            return True

        user32.EnumWindows(cb(collect), 0)
        hwnd = None
        rect = wintypes.RECT()
        best_area = 0
        for candidate in found:
            r = wintypes.RECT()
            if user32.GetWindowRect(candidate, ctypes.byref(r)):
                area = (r.right - r.left) * (r.bottom - r.top)
                if area > best_area:
                    best_area = area
                    hwnd = candidate
                    rect = r
        if hwnd is None:
            return {"ok": False, "error": "WeChat window not found"}

        user32.SetWindowPos.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
        user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
        user32.IsIconic.restype = ctypes.c_bool
        if user32.IsIconic(hwnd) or rect.left < -1000 or (rect.right - rect.left) < 200:
            user32.ShowWindow(hwnd, 9)
            time.sleep(0.35)
            r2 = wintypes.RECT()
            if user32.GetWindowRect(hwnd, ctypes.byref(r2)):
                rect = r2
        user32.SetWindowPos(hwnd, ctypes.c_void_p(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
        time.sleep(0.2)
        try:
            user32.SetForegroundWindow(hwnd)
            time.sleep(0.25)
            if user32.GetForegroundWindow() != hwnd:
                fg = user32.GetForegroundWindow()
                fg_tid = user32.GetWindowThreadProcessId(fg, None)
                cur_tid = k32.GetCurrentThreadId()
                user32.AttachThreadInput(cur_tid, fg_tid, True)
                user32.SetForegroundWindow(hwnd)
                user32.BringWindowToTop(hwnd)
                user32.AttachThreadInput(cur_tid, fg_tid, False)
                time.sleep(0.2)

            width = rect.right - rect.left
            height = rect.bottom - rect.top
            user32.SetCursorPos(rect.left + int(width * 0.55), rect.top + int(height * 0.45))
            time.sleep(0.1)
            for _ in range(20):
                user32.mouse_event(0x0800, 0, 0, -120, 0)
                time.sleep(0.02)
            time.sleep(0.35)

            def is_green(r, g, b):
                return abs(r - 53) < 45 and abs(g - 210) < 45 and abs(b - 141) < 45

            def grab_window():
                return ImageGrab.grab(bbox=(rect.left, rect.top, rect.right, rect.bottom))

            img = grab_window()
            px = img.load()
            img_w, img_h = img.size
            bubble = None
            for y in range(img_h - 140, 140, -3):
                xs = []
                for x in range(int(img_w * 0.35), img_w - 4, 3):
                    r, g, b = px[x, y][:3]
                    if is_green(r, g, b):
                        xs.append(x)
                if len(xs) > 10:
                    runs = []
                    start = prev = xs[0]
                    for xx in xs[1:]:
                        if xx - prev > 30:
                            runs.append((start, prev))
                            start = xx
                        prev = xx
                    runs.append((start, prev))
                    run = max(runs, key=lambda pair: pair[1] - pair[0])
                    if run[1] - run[0] > 50:
                        bubble = (run[0], run[1], y)
                        break
            if bubble is None:
                return {"ok": False, "error": "no own message bubble found in the open chat"}
            bx = (bubble[0] + bubble[1]) // 2
            top_y = bubble[2]
            while top_y > 140 and sum(
                1 for x in range(bubble[0], bubble[1], 4)
                if is_green(*px[x, min(img_h - 1, top_y - 2)][:3])
            ) >= 4:
                top_y -= 3
            by = (top_y + bubble[2]) // 2

            user32.SetCursorPos(rect.left + bx, rect.top + by)
            time.sleep(0.15)
            user32.mouse_event(0x0008, 0, 0, 0, 0)
            time.sleep(0.05)
            user32.mouse_event(0x0010, 0, 0, 0, 0)
            time.sleep(0.4)

            menu = grab_window()
            mpx = menu.load()
            mw, mh = menu.size
            min_x = min_y = 1 << 30
            max_x = max_y = -1
            for y in range(mh // 4, mh):
                for x in range(mw // 2, mw):
                    r, g, b = mpx[x, y][:3]
                    if r == g == b and 34 <= r <= 40:
                        if x < min_x:
                            min_x = x
                        if x > max_x:
                            max_x = x
                        if y < min_y:
                            min_y = y
                        if y > max_y:
                            max_y = y
            if max_x < 0 or (max_x - min_x) < 80 or (max_y - min_y) < 200:
                return {"ok": False, "error": "quote context menu did not open"}
            bright_rows = []
            for y in range(min_y + 5, max_y - 4):
                count = 0
                for x in range(min_x + 30, max_x - 10, 2):
                    r, g, b = mpx[x, y][:3]
                    if r > 200 or g > 200 or b > 200:
                        count += 1
                if count > 1:
                    bright_rows.append(y)
            rows = _group_row_bands(bright_rows)
            if _quote_menu_row(rows) is None:
                user32.keybd_event(0x1B, 0, 0, 0)
                time.sleep(0.04)
                user32.keybd_event(0x1B, 0, 2, 0)
                return {"ok": False, "error": "quote menu item not found (detected %d menu rows)" % len(rows)}

            if user32.GetForegroundWindow() != hwnd:
                fg = user32.GetForegroundWindow()
                fg_tid = user32.GetWindowThreadProcessId(fg, None)
                cur_tid = k32.GetCurrentThreadId()
                user32.AttachThreadInput(cur_tid, fg_tid, True)
                user32.SetForegroundWindow(hwnd)
                user32.BringWindowToTop(hwnd)
                user32.AttachThreadInput(cur_tid, fg_tid, False)
                time.sleep(0.2)
            for _ in range(QUOTE_MENU_DOWN_PRESSES):
                user32.keybd_event(0x28, 0, 0, 0)
                time.sleep(0.04)
                user32.keybd_event(0x28, 0, 2, 0)
                time.sleep(0.06)
            time.sleep(0.15)
            user32.keybd_event(0x0D, 0, 0, 0)
            time.sleep(0.05)
            user32.keybd_event(0x0D, 0, 2, 0)
            time.sleep(0.5)

            payload = text.encode("utf-16-le")
            for i in range(0, len(payload), 2):
                user32.PostMessageW(hwnd, 0x0102, int.from_bytes(payload[i:i + 2], "little"), 0)
                time.sleep(0.02)
            time.sleep(0.05)
            user32.PostMessageW(hwnd, 0x0100, 0x0D, 0x001C0001)
            user32.PostMessageW(hwnd, 0x0101, 0x0D, 0xC01C0001)
            time.sleep(0.5)
            return {"ok": True}
        finally:
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-2), 0, 0, 0, 0, 0x0001 | 0x0002)

    def send(self, room_id, text, at_wxids, at_names=None, quote=None):
        if self.kill_switch:
            return {"ok": False, "error": "service kill switch engaged"}
        if not self.ready:
            return {"ok": False, "error": "bridge is not ready"}
        normalized_quote, quote_error = _parse_quote_request(quote)
        if quote_error:
            return {"ok": False, "error": quote_error}
        at_wxids = _normalize_at_list(at_wxids)
        table = "Msg_" + _hashlib.md5(room_id.encode("utf-8")).hexdigest()
        if normalized_quote is not None:
            if at_wxids:
                return {"ok": False, "error": "quote cannot be combined with atWxids/atNames"}
            latest = self._latest_message_row(room_id)
            if latest is None:
                return {"ok": False, "error": "no message found in the room to quote"}
            if not _quote_matches_latest(normalized_quote, latest["serverId"], latest["content"]):
                return {"ok": False, "error": "quote target does not match the latest message in the room; only the latest message can be quoted"}
            if str(latest["serverId"] or "").strip() in ("", "0"):
                return {"ok": False, "error": "latest message has no server id to quote yet"}
            if latest["sender"] != self.self_wxid:
                return {"ok": False, "error": "quoting another member's message is not supported by the hook4 UI transport; only the logged-in account's latest message can be quoted"}
            target_svrid = str(latest["serverId"])
            before = self._table_snapshot(table)
            result = self._quote_ui_send_raw(room_id, text, target_svrid)
            if not result.get("ok"):
                return result
            msg_id, plain_seen = self._wait_quote_sent(table, before, text, target_svrid)
            if msg_id is None:
                return {"ok": False, "error": "message sent as plain text without the quote" if plain_seen else "quote reply not observed in database"}
            if not hasattr(self, "_last_send"):
                self._last_send = {}
            self._last_send[room_id] = time.time()
            return {"ok": True, "msgId": msg_id}
        names = []
        for wxid in at_wxids:
            name = self._room_nickname(room_id, wxid, at_names)
            if name:
                names.append(name)
        payload = "".join("@%s\u2005" % name for name in names) + text
        before = self._table_snapshot(table)
        result = self._ui_send_raw(room_id, text, at_wxids, at_names)
        if not result.get("ok"):
            return result
        msg_id = self._wait_sent(table, before, payload)
        if msg_id is None:
            return {"ok": False, "error": "sent but message not observed in database"}
        if not hasattr(self, "_last_send"):
            self._last_send = {}
        self._last_send[room_id] = time.time()
        return {"ok": True, "msgId": msg_id}


    def send_image(self, room_id, image_path):
        """Send an image file to room_id via clipboard (CF_DIB) + Ctrl+V UI paste."""
        if self.kill_switch:
            return {"ok": False, "error": "service kill switch engaged"}
        if not self.ready:
            return {"ok": False, "error": "bridge is not ready"}
        if not image_path or not os.path.isfile(image_path):
            return {"ok": False, "error": "image path not found: %r" % (image_path,)}
        try:
            import ctypes
            import io
            import struct
            from ctypes import wintypes
            from PIL import Image
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "send_image unavailable: %s" % error}
        this_file = os.environ.get("WECHAT_HOOK4_THIS_FILE", r"D:\tmp\wxbridge\this.txt")
        try:
            parts = open(this_file).read().split()
            pid, this_ptr = int(parts[0]), int(parts[1], 16)
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "sender anchor missing: %s" % error}
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        try:
            user32.SetProcessDPIAware()
        except Exception:  # noqa: BLE001
            pass
        k32.OpenProcess.restype = wintypes.HANDLE
        hproc = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
        if not hproc:
            return {"ok": False, "error": "cannot open WeChat process"}

        def rd(addr, n):
            buf = ctypes.create_string_buffer(n)
            got = ctypes.c_size_t(0)
            if not k32.ReadProcessMemory(hproc, ctypes.c_void_p(addr), buf, n, ctypes.byref(got)):
                raise OSError("ReadProcessMemory failed")
            return buf.raw[:got.value]

        def wr(addr, data):
            n = ctypes.c_size_t(0)
            if not k32.WriteProcessMemory(hproc, ctypes.c_void_p(addr), data, len(data), ctypes.byref(n)):
                raise OSError("WriteProcessMemory failed")

        base = this_ptr + 0x270
        try:
            raw = rd(base, 0x20)
            ptr = struct.unpack_from("<Q", raw, 0)[0]
            size = struct.unpack_from("<Q", raw, 0x10)[0]
            cap = struct.unpack_from("<Q", raw, 0x18)[0]
            buf = ptr if cap >= 16 else base
            old = rd(buf, size) if size else b""
            data = room_id.encode("utf-8")
            if len(data) > cap:
                return {"ok": False, "error": "room id exceeds target capacity"}
            wr(buf, data + b"\x00")
            wr(base + 0x10, struct.pack("<Q", len(data)))
        finally:
            k32.CloseHandle(hproc)

        table = "Msg_" + _hashlib.md5(room_id.encode("utf-8")).hexdigest()
        before = self._table_snapshot(table)
        try:
            try:
                img = Image.open(image_path).convert("RGB")
                buf2 = io.BytesIO()
                img.save(buf2, "BMP")
                dib = buf2.getvalue()[14:]
            except Exception as error:  # noqa: BLE001
                return {"ok": False, "error": "bad image: %s" % error}
            k32.GlobalAlloc.restype = ctypes.c_void_p
            k32.GlobalLock.restype = ctypes.c_void_p
            k32.GlobalLock.argtypes = [ctypes.c_void_p]
            k32.GlobalUnlock.argtypes = [ctypes.c_void_p]
            if not user32.OpenClipboard(None):
                return {"ok": False, "error": "OpenClipboard failed"}
            try:
                user32.EmptyClipboard()
                handle = k32.GlobalAlloc(0x0002, len(dib))
                ptr2 = k32.GlobalLock(handle)
                ctypes.memmove(ptr2, dib, len(dib))
                k32.GlobalUnlock(handle)
                user32.SetClipboardData(8, ctypes.c_void_p(handle))
            finally:
                user32.CloseClipboard()
            found = []
            cb = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

            def collect(hwnd, _lp):
                owner = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
                if owner.value == pid and user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
                    found.append(hwnd)
                return True

            user32.EnumWindows(cb(collect), 0)
            if not found:
                return {"ok": False, "error": "WeChat window not found"}
            hwnd = None
            rect = wintypes.RECT()
            best_area = 0
            for candidate in found:
                r = wintypes.RECT()
                if user32.GetWindowRect(candidate, ctypes.byref(r)):
                    area = (r.right - r.left) * (r.bottom - r.top)
                    if area > best_area:
                        best_area = area
                        hwnd = candidate
                        rect = r
            if hwnd is None:
                return {"ok": False, "error": "GetWindowRect failed"}
            user32.SetWindowPos.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
            user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
            user32.IsIconic.restype = ctypes.c_bool
            if user32.IsIconic(hwnd) or rect.left < -1000 or (rect.right - rect.left) < 200:
                user32.ShowWindow(hwnd, 9)
                time.sleep(0.35)
                r2 = wintypes.RECT()
                if user32.GetWindowRect(hwnd, ctypes.byref(r2)):
                    rect = r2
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
            time.sleep(0.3)
            user32.SetCursorPos(rect.left + int((rect.right - rect.left) * 0.37), rect.top + 25)
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
            time.sleep(0.25)
            user32.SetCursorPos(rect.left + int((rect.right - rect.left) * 0.62), rect.top + int((rect.bottom - rect.top) * 0.84))
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
            time.sleep(0.35)
            user32.keybd_event(0x11, 0, 0, 0)
            time.sleep(0.05)
            user32.keybd_event(0x56, 0, 0, 0)
            time.sleep(0.05)
            user32.keybd_event(0x56, 0, 2, 0)
            user32.keybd_event(0x11, 0, 2, 0)
            time.sleep(0.9)
            user32.keybd_event(0x0D, 0, 0, 0)
            user32.keybd_event(0x0D, 0, 2, 0)
            time.sleep(1.2)
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-2), 0, 0, 0, 0, 0x0001 | 0x0002)
        finally:
            try:
                hproc2 = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
                if hproc2:
                    n = ctypes.c_size_t(0)
                    k32.WriteProcessMemory(hproc2, ctypes.c_void_p(buf), (old + b"\x00") if old else b"\x00", len(old) + 1, ctypes.byref(n))
                    k32.WriteProcessMemory(hproc2, ctypes.c_void_p(base + 0x10), struct.pack("<Q", size), 8, ctypes.byref(n))
                    k32.CloseHandle(hproc2)
            except Exception:  # noqa: BLE001
                pass
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            with self._db_lock:
                for index, (conn, _n2i) in enumerate(self._shards):
                    floor = before[index] if index < len(before) else 0
                    try:
                        rows = conn.execute('SELECT local_type FROM "%s" WHERE local_id > ?' % table, (max(floor, 0),)).fetchall()
                    except Exception:  # noqa: BLE001
                        continue
                    if any((int(r[0]) & 0xFFFFFFFF) == 3 for r in rows):
                        return {"ok": True}
            time.sleep(0.2)
        return {"ok": False, "error": "image not observed in database"}

    def send_file(self, room_id, file_path):
        """Send an image file to room_id via clipboard (CF_DIB) + Ctrl+V UI paste."""
        if self.kill_switch:
            return {"ok": False, "error": "service kill switch engaged"}
        if not self.ready:
            return {"ok": False, "error": "bridge is not ready"}
        if not file_path or not os.path.isfile(file_path):
            return {"ok": False, "error": "file path not found: %r" % (file_path,)}
        try:
            import ctypes
            import io
            import struct
            from ctypes import wintypes
            from PIL import Image
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "send_image unavailable: %s" % error}
        this_file = os.environ.get("WECHAT_HOOK4_THIS_FILE", r"D:\tmp\wxbridge\this.txt")
        try:
            parts = open(this_file).read().split()
            pid, this_ptr = int(parts[0]), int(parts[1], 16)
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "sender anchor missing: %s" % error}
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        try:
            user32.SetProcessDPIAware()
        except Exception:  # noqa: BLE001
            pass
        k32.OpenProcess.restype = wintypes.HANDLE
        hproc = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
        if not hproc:
            return {"ok": False, "error": "cannot open WeChat process"}

        def rd(addr, n):
            buf = ctypes.create_string_buffer(n)
            got = ctypes.c_size_t(0)
            if not k32.ReadProcessMemory(hproc, ctypes.c_void_p(addr), buf, n, ctypes.byref(got)):
                raise OSError("ReadProcessMemory failed")
            return buf.raw[:got.value]

        def wr(addr, data):
            n = ctypes.c_size_t(0)
            if not k32.WriteProcessMemory(hproc, ctypes.c_void_p(addr), data, len(data), ctypes.byref(n)):
                raise OSError("WriteProcessMemory failed")

        base = this_ptr + 0x270
        try:
            raw = rd(base, 0x20)
            ptr = struct.unpack_from("<Q", raw, 0)[0]
            size = struct.unpack_from("<Q", raw, 0x10)[0]
            cap = struct.unpack_from("<Q", raw, 0x18)[0]
            buf = ptr if cap >= 16 else base
            old = rd(buf, size) if size else b""
            data = room_id.encode("utf-8")
            if len(data) > cap:
                return {"ok": False, "error": "room id exceeds target capacity"}
            wr(buf, data + b"\x00")
            wr(base + 0x10, struct.pack("<Q", len(data)))
        finally:
            k32.CloseHandle(hproc)

        table = "Msg_" + _hashlib.md5(room_id.encode("utf-8")).hexdigest()
        before = self._table_snapshot(table)
        try:
            try:
                with open(file_path, "rb") as fh:
                    fh.read(1)
                drop_files = (file_path + "\0").encode("utf-16le") + b"\0\0"
                dib = struct.pack("<IiiII", 20, 0, 0, 0, 1) + drop_files
            except Exception as error:  # noqa: BLE001
                return {"ok": False, "error": "bad file: %s" % error}
            k32.GlobalAlloc.restype = ctypes.c_void_p
            k32.GlobalLock.restype = ctypes.c_void_p
            k32.GlobalLock.argtypes = [ctypes.c_void_p]
            k32.GlobalUnlock.argtypes = [ctypes.c_void_p]
            if not user32.OpenClipboard(None):
                return {"ok": False, "error": "OpenClipboard failed"}
            try:
                user32.EmptyClipboard()
                handle = k32.GlobalAlloc(0x0002, len(dib))
                ptr2 = k32.GlobalLock(handle)
                ctypes.memmove(ptr2, dib, len(dib))
                k32.GlobalUnlock(handle)
                user32.SetClipboardData(15, ctypes.c_void_p(handle))
            finally:
                user32.CloseClipboard()
            found = []
            cb = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

            def collect(hwnd, _lp):
                owner = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
                if owner.value == pid and user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
                    found.append(hwnd)
                return True

            user32.EnumWindows(cb(collect), 0)
            if not found:
                return {"ok": False, "error": "WeChat window not found"}
            hwnd = None
            rect = wintypes.RECT()
            best_area = 0
            for candidate in found:
                r = wintypes.RECT()
                if user32.GetWindowRect(candidate, ctypes.byref(r)):
                    area = (r.right - r.left) * (r.bottom - r.top)
                    if area > best_area:
                        best_area = area
                        hwnd = candidate
                        rect = r
            if hwnd is None:
                return {"ok": False, "error": "GetWindowRect failed"}
            user32.SetWindowPos.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
            user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]
            user32.IsIconic.restype = ctypes.c_bool
            if user32.IsIconic(hwnd) or rect.left < -1000 or (rect.right - rect.left) < 200:
                user32.ShowWindow(hwnd, 9)
                time.sleep(0.35)
                r2 = wintypes.RECT()
                if user32.GetWindowRect(hwnd, ctypes.byref(r2)):
                    rect = r2
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
            time.sleep(0.3)
            user32.SetCursorPos(rect.left + int((rect.right - rect.left) * 0.37), rect.top + 25)
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
            time.sleep(0.25)
            user32.SetCursorPos(rect.left + int((rect.right - rect.left) * 0.62), rect.top + int((rect.bottom - rect.top) * 0.84))
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
            time.sleep(0.35)
            user32.keybd_event(0x11, 0, 0, 0)
            time.sleep(0.05)
            user32.keybd_event(0x56, 0, 0, 0)
            time.sleep(0.05)
            user32.keybd_event(0x56, 0, 2, 0)
            user32.keybd_event(0x11, 0, 2, 0)
            time.sleep(0.9)
            user32.keybd_event(0x0D, 0, 0, 0)
            user32.keybd_event(0x0D, 0, 2, 0)
            time.sleep(1.2)
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-2), 0, 0, 0, 0, 0x0001 | 0x0002)
        finally:
            try:
                hproc2 = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
                if hproc2:
                    n = ctypes.c_size_t(0)
                    k32.WriteProcessMemory(hproc2, ctypes.c_void_p(buf), (old + b"\x00") if old else b"\x00", len(old) + 1, ctypes.byref(n))
                    k32.WriteProcessMemory(hproc2, ctypes.c_void_p(base + 0x10), struct.pack("<Q", size), 8, ctypes.byref(n))
                    k32.CloseHandle(hproc2)
            except Exception:  # noqa: BLE001
                pass
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            with self._db_lock:
                for index, (conn, _n2i) in enumerate(self._shards):
                    floor = before[index] if index < len(before) else 0
                    try:
                        rows = conn.execute('SELECT local_type FROM "%s" WHERE local_id > ?' % table, (max(floor, 0),)).fetchall()
                    except Exception:  # noqa: BLE001
                        continue
                    if any((int(r[0]) & 0xFFFFFFFF) == 49 for r in rows):
                        return {"ok": True}
            time.sleep(0.2)
        return {"ok": False, "error": "file not observed in database"}

    def revoke(self, room_id):
        """Recall the newest own message in room_id via the chat context menu (UI automation)."""
        if self.kill_switch:
            return {"ok": False, "error": "service kill switch engaged"}
        if not self.ready:
            return {"ok": False, "error": "bridge is not ready"}
        sent_at = getattr(self, "_last_send", {}).get(room_id, 0.0)
        if time.time() - sent_at > 110.0:
            return {"ok": False, "error": "no recent own message to revoke (call /send first within 2 minutes)"}
        try:
            import ctypes
            from ctypes import wintypes
            import struct
            from PIL import ImageGrab
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "ui automation unavailable: %s" % error}
        this_file = os.environ.get("WECHAT_HOOK4_THIS_FILE", r"D:\tmp\wxbridge\this.txt")
        try:
            parts = open(this_file).read().split()
            pid, this_ptr = int(parts[0]), int(parts[1], 16)
        except Exception as error:  # noqa: BLE001
            return {"ok": False, "error": "sender anchor missing: %s" % error}
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        user32 = ctypes.WinDLL("user32", use_last_error=True)
        try:
            user32.SetProcessDPIAware()
        except Exception:  # noqa: BLE001
            pass
        k32.OpenProcess.restype = wintypes.HANDLE
        hproc = k32.OpenProcess(0x10 | 0x8 | 0x20 | 0x400, False, pid)
        if not hproc:
            return {"ok": False, "error": "cannot open WeChat process"}

        def rd(addr, n):
            buf = ctypes.create_string_buffer(n)
            got = ctypes.c_size_t(0)
            if not k32.ReadProcessMemory(hproc, ctypes.c_void_p(addr), buf, n, ctypes.byref(got)):
                raise OSError("ReadProcessMemory failed")
            return buf.raw[:got.value]

        try:
            base = this_ptr + 0x270
            raw = rd(base, 0x20)
            ptr = struct.unpack_from("<Q", raw, 0)[0]
            size = struct.unpack_from("<Q", raw, 0x10)[0]
            cap = struct.unpack_from("<Q", raw, 0x18)[0]
            buf = ptr if cap >= 16 else base
            current = rd(buf, size).decode("utf-8", "ignore") if size else ""
        finally:
            k32.CloseHandle(hproc)
        if current != room_id:
            return {"ok": False, "error": "current chat is %r; open the room first" % current}

        table = "Msg_" + _hashlib.md5(room_id.encode("utf-8")).hexdigest()
        before = self._table_snapshot(table)

        def is_green(r, g, b):
            return abs(r - 53) < 45 and abs(g - 210) < 45 and abs(b - 141) < 45

        def is_red(r, g, b):
            return r > 150 and r > g + 40 and r > b + 40

        user32.SetWindowPos.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
        user32.ShowWindow.argtypes = [ctypes.c_void_p, ctypes.c_int]

        last_error = "revoke was not observed in database"
        for _attempt in range(2):
            found = []
            cb = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

            def collect(hwnd, _lp):
                owner = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
                if owner.value == pid and user32.IsWindowVisible(hwnd) and user32.GetWindowTextLengthW(hwnd) > 0:
                    found.append(hwnd)
                return True

            user32.EnumWindows(cb(collect), 0)
            if not found:
                return {"ok": False, "error": "WeChat window not found"}
            hwnd = None
            rect = wintypes.RECT()
            best_area = 0
            for candidate in found:
                r = wintypes.RECT()
                if user32.GetWindowRect(candidate, ctypes.byref(r)):
                    area = (r.right - r.left) * (r.bottom - r.top)
                    if area > best_area:
                        best_area = area
                        hwnd = candidate
                        rect = r
            if hwnd is None:
                return {"ok": False, "error": "GetWindowRect failed"}
            user32.IsIconic.restype = ctypes.c_bool
            if user32.IsIconic(hwnd) or rect.left < -1000 or (rect.right - rect.left) < 200:
                user32.ShowWindow(hwnd, 9)
                time.sleep(0.35)
                r2 = wintypes.RECT()
                if user32.GetWindowRect(hwnd, ctypes.byref(r2)):
                    rect = r2
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
            time.sleep(0.5)

            # bring the chat pane to the newest message: click the header for foreground focus,
            # then click the "N条新消息" pill if it is visible.
            user32.SetCursorPos(rect.left + int((rect.right - rect.left) * 0.37), rect.top + 25)
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
            time.sleep(0.3)

            probe_img = ImageGrab.grab()
            probe_px = probe_img.load()
            pill_pixels = 0
            for yy in range(max(0, rect.top + 230), min(probe_img.size[1] - 1, rect.top + 300), 2):
                for xx in range(max(0, rect.left + int((rect.right - rect.left) * 0.70)), min(probe_img.size[0] - 1, rect.right - 40), 2):
                    r, g, b = probe_px[xx, yy][:3]
                    if g > 80 and g > r + 30 and g > b:
                        pill_pixels += 1
            if pill_pixels > 30:
                user32.SetCursorPos(rect.right - 170, rect.top + 260)
                user32.mouse_event(0x0002, 0, 0, 0, 0)
                user32.mouse_event(0x0004, 0, 0, 0, 0)
                time.sleep(0.7)

            img = ImageGrab.grab()
            try: img.save(r"D:\\tmp\\wx4test\\revoke_pre.png")
            except Exception: pass
            px = img.load()
            w = rect.right - rect.left
            imgw, imgh = img.size
            best = None
            for y in range(min(imgh - 1, rect.bottom - 140), max(0, rect.top + 150), -3):
                xs = []
                for x in range(rect.left + int(w * 0.35), min(imgw - 1, rect.right - 4), 3):
                    r, g, b = px[x, y][:3]
                    if is_green(r, g, b):
                        xs.append(x)
                if xs:
                    best = (min(xs), max(xs), y)
                    break
            if best is None:
                last_error = "no own message bubble found"
                continue
            bx = (best[0] + best[1]) // 2
            by = best[2] - 12
            user32.SetCursorPos(bx, by)
            time.sleep(0.05)
            user32.mouse_event(0x0008, 0, 0, 0, 0)
            user32.mouse_event(0x0010, 0, 0, 0, 0)
            time.sleep(0.8)

            img = ImageGrab.grab()
            try: img.save(r"D:\\tmp\\wx4test\\revoke_menu.png")
            except Exception: pass
            px = img.load()
            reds = []
            for y in range(max(0, by), min(img.size[1] - 1, rect.bottom, by + 700)):
                for x in range(max(0, bx - 60), min(img.size[0] - 1, rect.right, bx + 420)):
                    r, g, b = px[x, y][:3]
                    if is_red(r, g, b):
                        reds.append((x, y))
            if not reds:
                last_error = "no recall menu item found"
                continue
            mx = sum(p[0] for p in reds) // len(reds)
            my = sum(p[1] for p in reds) // len(reds)
            user32.SetCursorPos(mx, my)
            time.sleep(0.05)
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
            time.sleep(1.0)
            user32.SetWindowPos(hwnd, ctypes.c_void_p(-2), 0, 0, 0, 0, 0x0001 | 0x0002)

            deadline = time.monotonic() + 4.0
            msg_dir = os.path.join(self._db_root, "message")
            while time.monotonic() < deadline:
                try:
                    names = [n for n in os.listdir(msg_dir) if n.startswith("message_") and n.endswith(".db")]
                except OSError:
                    names = []
                for name in names:
                    fresh = None
                    try:
                        fresh = _hook4_open(os.path.join(msg_dir, name), self._passphrase)
                        rows = fresh.execute(
                            'SELECT message_content FROM "%s" ORDER BY local_id DESC LIMIT 6' % table
                        ).fetchall()
                    except Exception:  # noqa: BLE001
                        rows = []
                    finally:
                        if fresh is not None:
                            try:
                                fresh.close()
                            except Exception:  # noqa: BLE001
                                pass
                    if any("revokemsg" in _hook4_decode_content(row[0]) for row in rows):
                        return {"ok": True, "clicked": [mx, my]}
                time.sleep(0.25)
            last_error = "clicked but no revokemsg observed, retrying"
        return {"ok": False, "error": last_error}

    def set_kill(self, enabled):
        self.kill_switch = bool(enabled)
        return {"ok": True}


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
                elif parsed.path == "/health":
                    self.reply(200, bridge.health())
                elif parsed.path == "/groups":
                    self.reply(200, bridge.groups())
                elif parsed.path == "/login/qr":
                    self.reply(200, {"qrBase64": bridge.qr_base64()})
                elif parsed.path == "/anchor/refresh":
                    self.reply(200, bridge.ensure_sender_anchor())
                elif parsed.path == "/contacts":
                    self.reply(200, {"contacts": bridge.contacts_list()})
                elif parsed.path == "/members":
                    room_id = query.get("roomId", [""])[0]
                    self.reply(200, {"members": bridge.members(room_id)})
                elif parsed.path == "/messages":
                    room_id = query.get("roomId", [""])[0]
                    limit = int(query.get("limit", ["50"])[0] or "50")
                    self.reply(200, {"messages": bridge.messages(room_id, limit)})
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
                    at_names = body.get("atNames") or None
                    quote = body.get("quote")
                    if not room_id or not text:
                        self.reply(400, {"error": "roomId and text are required"})
                        return
                    self.reply(200, bridge.send(room_id, text, at_wxids, at_names, quote=quote))
                elif parsed.path == "/send_file":
                    room_id = str(body.get("roomId", ""))
                    path = str(body.get("path", ""))
                    if not room_id or not path:
                        self.reply(400, {"error": "roomId and path are required"})
                        return
                    self.reply(200, bridge.send_file(room_id, path))
                elif parsed.path == "/send_image":
                    room_id = str(body.get("roomId", ""))
                    path = str(body.get("path", ""))
                    if not room_id or not path:
                        self.reply(400, {"error": "roomId and path are required"})
                        return
                    self.reply(200, bridge.send_image(room_id, path))
                elif parsed.path == "/kill":
                    self.reply(200, bridge.set_kill(body.get("enabled") is True))
                elif parsed.path == "/revoke":
                    room_id = str(body.get("roomId", ""))
                    if not room_id:
                        self.reply(400, {"error": "roomId is required"})
                        return
                    self.reply(200, bridge.revoke(room_id))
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
    parser.add_argument("--mode", default="wcf", choices=["wcf", "wxauto", "hook4"])
    parser.add_argument("--key-file", default="", help="hook4: path to the 64-hex database key")
    args = parser.parse_args()
    if args.mode == "wxauto":
        print("wxauto adapter ships in a later release; for now follow the manual fallback runbook (windows/README.md).")
        sys.exit(2)
    if args.mode == "hook4":
        key_file = args.key_file or os.path.join(os.path.dirname(os.path.abspath(__file__)), "wechat-key.txt")
        bridge = Hook4Bridge(key_file, args.ring_capacity)
        threading.Thread(target=bridge.watcher, daemon=True).start()
    else:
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
