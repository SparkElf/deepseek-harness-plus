"""Capture the WeChat 4.2 SQLCipher database key (wx_key.dll) during a login event.

Usage:  python capture_key.py [timeout_seconds]
The key is written to <install_dir>/wechat-key.txt (64 hex chars). The hook only
yields the key while WeChat is logging in: log out and back in (or restart WeChat
and click "enter WeChat") while this script is running.
"""
import ctypes, os, re, sys, time
from ctypes import wintypes

HERE = os.path.dirname(os.path.abspath(__file__))
DLL = os.path.join(HERE, "wx_key.dll")
OUT = os.path.join(os.path.dirname(HERE), "wechat-key.txt")
LOG = os.path.join(os.path.dirname(HERE), "key-watch.log")

lib = ctypes.CDLL(DLL)
lib.InitializeHook.argtypes = [wintypes.DWORD]; lib.InitializeHook.restype = ctypes.c_bool
lib.PollKeyData.argtypes = [ctypes.c_void_p, ctypes.c_int]; lib.PollKeyData.restype = ctypes.c_bool
lib.CleanupHook.argtypes = []; lib.CleanupHook.restype = ctypes.c_bool
lib.GetLastErrorMsg.restype = ctypes.c_char_p

k32 = ctypes.WinDLL("kernel32", use_last_error=True)

class PE(ctypes.Structure):
    _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", wintypes.LONG), ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260)]

k32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]; k32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
k32.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PE)]; k32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PE)]

def weixin_pids():
    h = k32.CreateToolhelp32Snapshot(2, 0); out = []; e = PE(); e.dwSize = ctypes.sizeof(e)
    if k32.Process32FirstW(h, ctypes.byref(e)):
        while True:
            if e.szExeFile.lower() == "weixin.exe": out.append(e.th32ProcessID)
            if not k32.Process32NextW(h, ctypes.byref(e)): break
    k32.CloseHandle(h); return out

def log(s):
    try:
        with open(LOG, "a", encoding="utf-8") as f: f.write(s + "\n")
    except OSError:
        pass
    print(s)

t0 = time.time(); timeout = int(sys.argv[1]) if len(sys.argv) > 1 else 1800
attached = None; seen = set(); buf = ctypes.create_string_buffer(128)
log("waiting for WeChat login (timeout %ss) ..." % timeout)
try:
    while time.time() - t0 < timeout:
        if os.path.exists(OUT) and len(open(OUT).read().strip()) == 64: break
        pids = weixin_pids()
        new = [p for p in pids if p not in seen]; seen.update(pids)
        target = None
        if new: target = new[-1]
        elif attached is None or attached not in pids: target = pids[0] if pids else None
        if target and target != attached:
            try: lib.CleanupHook()
            except Exception: pass
            attached = None
            if lib.InitializeHook(target):
                attached = target; log("attached %s" % target)
            else:
                log("initfail %s %r" % (target, lib.GetLastErrorMsg()))
        if attached and lib.PollKeyData(buf, len(buf)):
            k = buf.value.decode("ascii", "ignore").strip()
            if re.fullmatch(r"[0-9a-fA-F]{64}", k):
                with open(OUT, "w") as f: f.write(k)
                log("key captured -> %s" % OUT); break
        time.sleep(0.25)
finally:
    try: lib.CleanupHook()
    except Exception: pass
