"""按窗口内坐标点击/移动：python tools/tap.py click 175 26"""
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

def tap(cx, cy, drag=None):
    b = bounds()
    if not b:
        print('window not found')
        return
    x, y = b['x'] + int(cx), b['y'] + int(cy)
    print(f"window=({b['x']},{b['y']},{b['w']}x{b['h']}) tap=({x},{y})")
    u.SetCursorPos(x, y); time.sleep(0.18)
    if drag:
        x2, y2 = b['x'] + int(drag[0]), b['y'] + int(drag[1])
        u.mouse_event(0x0002, 0, 0, 0, 0); time.sleep(0.12)
        steps = 20
        for i in range(1, steps + 1):
            u.SetCursorPos(int(x + (x2 - x) * i / steps), int(y + (y2 - y) * i / steps))
            time.sleep(0.02)
        time.sleep(0.15)
        u.mouse_event(0x0004, 0, 0, 0, 0)
        print('dragged to', x2, y2)
        return
    u.mouse_event(0x0002, 0, 0, 0, 0); time.sleep(0.06)
    u.mouse_event(0x0004, 0, 0, 0, 0)

if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'click':
        tap(sys.argv[2], sys.argv[3])
    elif mode == 'move':
        b = bounds()
        u.SetCursorPos(b['x'] + int(sys.argv[2]), b['y'] + int(sys.argv[3]))
        print('moved into', b)
    elif mode == 'drag':
        tap(sys.argv[2], sys.argv[3], drag=(sys.argv[4], sys.argv[5]))
