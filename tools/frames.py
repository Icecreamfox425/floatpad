"""点击后连拍，用于观察动画中间帧"""
import ctypes, sys, time
from PIL import ImageGrab, Image

SCALE = 1.25
u = ctypes.windll.user32

def move(x, y):
    u.SetCursorPos(int(x), int(y))

def click(x, y):
    move(x, y); time.sleep(0.10)
    u.mouse_event(0x0002, 0, 0, 0, 0); time.sleep(0.05)
    u.mouse_event(0x0004, 0, 0, 0, 0)

def run(out, cx, cy, x1, y1, x2, y2, n=10, dt=0.06, zoom=2, cols=5, label=''):
    box = (int(x1*SCALE), int(y1*SCALE), int(x2*SCALE), int(y2*SCALE))
    click(cx, cy)
    t0 = time.time()
    frames = []
    for i in range(n):
        target = t0 + 0.05 + i * dt
        while time.time() < target:
            time.sleep(0.002)
        im = ImageGrab.grab().crop(box)
        im = im.resize((im.width*zoom, im.height*zoom), 1)
        frames.append((round(time.time()-t0, 3), im))
    w, h = frames[0][1].size
    rows = (n + cols - 1)//cols
    sheet = Image.new('RGB', (cols*(w+6), rows*(h+6)), (24, 26, 30))
    for i, (t, im) in enumerate(frames):
        sheet.paste(im, ((i % cols)*(w+6), (i//cols)*(h+6)))
    sheet.save(out)
    print('saved', out, sheet.size, [f[0] for f in frames])

if __name__ == '__main__':
    out = sys.argv[1]
    args = list(map(float, sys.argv[2:8]))
    n = int(sys.argv[8]) if len(sys.argv) > 8 else 10
    dt = float(sys.argv[9]) if len(sys.argv) > 9 else 0.06
    cols = int(sys.argv[10]) if len(sys.argv) > 10 else 5
    run(out, *args, n=n, dt=dt, cols=cols)
