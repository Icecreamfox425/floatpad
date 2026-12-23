"""由 assets/icon-src.png 生成 assets/icon.png（256×256）与 assets/icon.ico（多尺寸）
用法：python assets/make-icon.py   （需要 Pillow）
"""
from PIL import Image, ImageDraw
import os

HERE = os.path.dirname(os.path.abspath(__file__))
S = 256
src = Image.open(os.path.join(HERE, 'icon-src.png')).convert('RGB')
# 裁掉 1px 边缘的白色抗锯齿残留
src = src.crop((1, 1, src.width - 1, src.height - 1))
# 按高度等比缩放到 256，左右用边缘列拉伸补齐（横向渐变，无缝）
w = round(src.width * S / src.height)
body = src.resize((w, S), Image.LANCZOS)
canvas = Image.new('RGB', (S, S))
x0 = (S - w) // 2
canvas.paste(body, (x0, 0))
lcol = body.crop((0, 0, 1, S)).resize((x0, S))
rcol = body.crop((w - 1, 0, w, S)).resize((S - w - x0, S))
canvas.paste(lcol, (0, 0))
canvas.paste(rcol, (x0 + w, 0))
# 圆角方形蒙版（4x 超采样抗锯齿），半径与旧图标比例一致
SS = 4
r = round(14 / 64 * S)
mask = Image.new('L', (S * SS, S * SS), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S * SS - 1, S * SS - 1), radius=r * SS, fill=255)
mask = mask.resize((S, S), Image.LANCZOS)
out = canvas.convert('RGBA')
out.putalpha(mask)
out.save(os.path.join(HERE, 'icon.png'), optimize=True)
out.save(os.path.join(HERE, 'icon.ico'), format='ICO',
         sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('wrote icon.png (256x256) and icon.ico (7 sizes)')
