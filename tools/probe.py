"""抓取 FloatPad 窗口区域并放大保存"""
import ctypes, sys, time
from ctypes import wintypes
from PIL import ImageGrab

SCALE = 1.25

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

def grab(pad=8, zoom=3, title='FloatPad'):
    b = bounds(title)
    if not b:
        return None, None
    box = (int(b['x'] * SCALE) - pad, int(b['y'] * SCALE) - pad,
           int((b['x'] + b['w']) * SCALE) + pad, int((b['y'] + b['h']) * SCALE) + pad)
    im = ImageGrab.grab().crop(box)
    return b, im.resize((im.width * zoom, im.height * zoom), 1)

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'tools/probe.png'
    z = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    b, im = grab(zoom=z)
    print('bounds(DIP)', b)
    if im:
        im.save(out)
        print('saved', out, im.size)
