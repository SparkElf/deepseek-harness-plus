import ctypes, sys
from ctypes import wintypes
k = ctypes.WinDLL('kernel32', use_last_error=True)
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
pid = int(sys.argv[1]); dll = sys.argv[2].encode('utf-16le') + b'\0\0'
h = k.OpenProcess(0x1F0FFF, False, pid)
print('OpenProcess h=', h, 'err=', ctypes.get_last_error())
if not h: sys.exit(1)
addr = k.VirtualAllocEx(h, None, len(dll), 0x1000, 0x04)
print('alloc', hex(addr))
n = ctypes.c_size_t(0)
ok = k.WriteProcessMemory(h, addr, dll, len(dll), ctypes.byref(n))
print('write', ok, 'n=', n.value)
ll = k.GetProcAddress(k.GetModuleHandleW('kernel32.dll'), b'LoadLibraryW')
tid = wintypes.DWORD(0)
th = k.CreateRemoteThread(h, None, 0, ll, addr, 0, ctypes.byref(tid))
print('thread', th, 'tid', tid.value, 'err', ctypes.get_last_error())
if th: k.WaitForSingleObject(th, 5000)
