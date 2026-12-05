"""桌面自动化小工具：移动鼠标 / 点击 / 截图（仅用于本机验收）"""
import ctypes, sys, time, os
from ctypes import wintypes

u32 = ctypes.windll.user32

def move(x, y):
    u32.SetCursorPos(int(x), int(y))

def click(x=None, y=None):
    if x is not None:
        move(x, y)
    time.sleep(0.12)
    u32.mouse_event(0x0002, 0, 0, 0, 0)   # LEFTDOWN
    time.sleep(0.06)
    u32.mouse_event(0x0004, 0, 0, 0, 0)   # LEFTUP

def drag(x1, y1, x2, y2, steps=24):
    move(x1, y1)
    time.sleep(0.18)
    u32.mouse_event(0x0002, 0, 0, 0, 0)
    time.sleep(0.10)
    for i in range(1, steps + 1):
        move(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps)
        time.sleep(0.012)
    time.sleep(0.10)
    u32.mouse_event(0x0004, 0, 0, 0, 0)

def key(vk):
    u32.keybd_event(vk, 0, 0, 0)
    time.sleep(0.04)
    u32.keybd_event(vk, 0, 2, 0)

def type_text(s):
    for ch in s:
        vk = u32.VkKeyScanW(ord(ch)) & 0xFF
        shift = (u32.VkKeyScanW(ord(ch)) >> 8) & 0xFF
        if shift & 1:
            u32.keybd_event(0x10, 0, 0, 0)
        u32.keybd_event(vk, 0, 0, 0)
        u32.keybd_event(vk, 0, 2, 0)
        if shift & 1:
            u32.keybd_event(0x10, 0, 2, 0)
        time.sleep(0.012)

def shot(path, box=None):
    from PIL import ImageGrab
    img = ImageGrab.grab(all_screens=True)
    if box:
        img = img.crop(box)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    return path

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'move':
        move(int(sys.argv[2]), int(sys.argv[3]))
    elif cmd == 'click':
        click(int(sys.argv[2]), int(sys.argv[3]))
    elif cmd == 'drag':
        drag(*map(int, sys.argv[2:6]))
    elif cmd == 'shot':
        box = tuple(map(int, sys.argv[3:7])) if len(sys.argv) > 3 else None
        print(shot(sys.argv[2], box))
    elif cmd == 'key':
        key(int(sys.argv[2]))
    elif cmd == 'type':
        type_text(sys.argv[2])
    elif cmd == 'paste':
        # 用剪贴板写入，再 Ctrl+V，规避中文输入
        ctypes.windll.clipboard
