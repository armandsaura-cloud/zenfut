"""Draw the ZENFUT app icon (black rounded square, glowing thin gold ring, heavy italic gold "Z").

Outputs: build/icon.png (1024) + build/icon.ico (16-256) and the PWA icons in web/icons
(icon-192.png, icon-512.png, apple-touch-icon.png 180, full-bleed because iOS rounds it itself).

Usage: python tools/make_icon.py            (needs Pillow)
"""
import math
import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter

SIZE = 1024
RADIUS = 228
BG_TOP, BG_BOTTOM = (24, 18, 10), (4, 3, 2)
GOLD_LIGHT, GOLD, GOLD_DEEP = (246, 213, 138), (227, 176, 75), (168, 118, 31)
RING_CENTER, RING_RADIUS, RING_WIDTH = (512, 512), 376, 16
SHEAR = 0.2  # italic slant
Z_SCALE = 1.14  # grow the Z so it still reads at 32px
# Heavy "Z" before the slant, in 1024px space (bars 88px thick).
Z_POINTS = [(300, 300), (730, 300), (730, 382), (440, 636), (736, 636), (736, 724),
            (292, 724), (292, 642), (582, 388), (300, 388)]
ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def lerp(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def vertical_gradient(stops, y0=0, y1=SIZE):
    """Full-size RGBA image with a vertical multi-stop gradient between y0 and y1 (stops: [(t, rgb), ...])."""
    img = Image.new('RGBA', (SIZE, SIZE))
    d = ImageDraw.Draw(img)
    for y in range(SIZE):
        t = min(1.0, max(0.0, (y - y0) / (y1 - y0)))
        for (ta, ca), (tb, cb) in zip(stops, stops[1:]):
            if ta <= t <= tb:
                d.line([(0, y), (SIZE, y)], fill=lerp(ca, cb, (t - ta) / (tb - ta)) + (255,))
                break
    return img


def blurred(layer, radius):
    return layer.filter(ImageFilter.GaussianBlur(radius))


def background():
    base = vertical_gradient([(0, BG_TOP), (1, BG_BOTTOM)])
    # Warm vignette glow behind the ring.
    glow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([200, 200, 824, 824], fill=GOLD + (46,))
    return Image.alpha_composite(base, blurred(glow, 110))


def ring_layer(width, alpha):
    layer = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    cx, cy = RING_CENTER
    box = [cx - RING_RADIUS, cy - RING_RADIUS, cx + RING_RADIUS, cy + RING_RADIUS]
    ImageDraw.Draw(layer).ellipse(box, outline=GOLD + (alpha,), width=width)
    return layer


def ring():
    """Thin glowing ring, brighter on its upper-left like the logo's."""
    glow = blurred(ring_layer(RING_WIDTH * 3, 190), 22)
    core = ring_layer(RING_WIDTH, 255)
    # Fade the ring along a diagonal so the upper-left arc is hottest.
    fade = Image.new('L', (SIZE, SIZE))
    fd = ImageDraw.Draw(fade)
    for i in range(SIZE * 2):
        v = round(110 + 145 * (1 - i / (SIZE * 2)) ** 1.4)
        fd.line([(i, 0), (0, i)], fill=v, width=2)
    core.putalpha(ImageChops.multiply(core.getchannel('A'), fade))
    return Image.alpha_composite(glow, core)


def z_mask():
    scaled = [(512 + (x - 512) * Z_SCALE, 512 + (y - 512) * Z_SCALE) for x, y in Z_POINTS]
    shear = [(x - SHEAR * (y - 512), y) for x, y in scaled]
    mask = Image.new('L', (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).polygon(shear, fill=255)
    return mask


def z_layer():
    mask = z_mask()
    gold = vertical_gradient([(0, GOLD_LIGHT), (0.45, GOLD), (1, GOLD_DEEP)], 270, 760)
    gold.putalpha(mask)
    # Bevel: light rim on the upper-left edges, dark rim on the lower-right ones.
    lit = ImageChops.subtract(mask, ImageChops.offset(mask, 7, 7))
    dark = ImageChops.subtract(mask, ImageChops.offset(mask, -7, -7))
    rim_light = Image.new('RGBA', (SIZE, SIZE), (255, 240, 200, 0))
    rim_light.putalpha(lit.point(lambda v: round(v * 0.85)))
    rim_dark = Image.new('RGBA', (SIZE, SIZE), (70, 42, 6, 0))
    rim_dark.putalpha(dark.point(lambda v: round(v * 0.7)))
    glow = Image.new('RGBA', (SIZE, SIZE), GOLD + (0,))
    glow.putalpha(mask.point(lambda v: round(v * 0.75)))
    out = Image.alpha_composite(blurred(glow, 26), gold)
    out = Image.alpha_composite(out, rim_dark)
    return Image.alpha_composite(out, rim_light)


def render(rounded: bool) -> Image.Image:
    icon = Image.alpha_composite(background(), ring())
    icon = Image.alpha_composite(icon, z_layer())
    if not rounded:
        return icon
    mask = Image.new('L', (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], RADIUS, fill=255)
    out = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(icon, (0, 0), mask)
    return out


def main() -> None:
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    build = os.path.join(root, 'build')
    icons = os.path.join(root, 'web', 'icons')
    os.makedirs(build, exist_ok=True)
    os.makedirs(icons, exist_ok=True)
    rounded = render(True)
    rounded.save(os.path.join(build, 'icon.png'))
    rounded.save(os.path.join(build, 'icon.ico'), sizes=ICO_SIZES)
    for px in (192, 512):
        rounded.resize((px, px), Image.LANCZOS).save(os.path.join(icons, f'icon-{px}.png'))
    render(False).convert('RGB').resize((180, 180), Image.LANCZOS).save(os.path.join(icons, 'apple-touch-icon.png'))
    print('icons ->', os.path.normpath(build), os.path.normpath(icons), 'ring radius', math.floor(RING_RADIUS))


if __name__ == '__main__':
    main()
