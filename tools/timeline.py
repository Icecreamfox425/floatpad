"""点击后轮询窗口位置尺寸，输出时间线"""
import ctypes, sys, time
from ctypes import wintypes

u = ctypes.windll.user32
proc = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

def bounds(title='FloatPad'):
    out = {}
    def cb(h, l):
        n = u.GetWindowTextLengthW(h)
        if n:
            b = ctypes.create_unicode_buffer(n + 1)
            u.GetWindowTextW(h, b, n + 1)
            if b.value == title and u.IsWindowVisible(h):
                r = wintypes.RECT()
                u.GetWindowRect(h, ctypes.byref(r))
                out.update(x=r.left, y=r.top, w=r.right - r.left, h=r.bottom - r.top)
        return True
    u.EnumWindows(proc(cb), 0)
    return out

def click(x, y):
    u.SetCursorPos(int(x), int(y)); time.sleep(0.1)
    u.mouse_event(0x0002, 0, 0, 0, 0); time.sleep(0.05)
    u.mouse_event(0x0004, 0, 0, 0, 0)

if __name__ == '__main__':
    dur = float(sys.argv[3]) if len(sys.argv) > 3 else 4.0
    cx, cy = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (None, None)
    t0 = time.time()
    last = None
    clicked = False
    while time.time() - t0 < dur:
        if cx is not None and not clicked and time.time() - t0 > 0.35:
            click(cx, cy); clicked = True
        b = bounds()
        key = (b.get('x'), b.get('y'), b.get('w'), b.get('h'))
        if key != last:
            print(f"{time.time()-t0:6.2f}s  x={b.get('x')} y={b.get('y')} w={b.get('w')} h={b.get('h')}")
            last = key
        time.sleep(0.03)
