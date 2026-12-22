"""
Draws Line's app icon in the Quantum Frost colours: a frost-white "L" whose foot sends out three
signal arcs, on deep navy. Writes the five images in assets/ plus the web favicon.

    python3 tools/make-icons.py [path-to-line-server-public-folder]

Everything is drawn at 4x and scaled down so the edges are smooth.
"""
import math, sys, os
from PIL import Image, ImageDraw
from PIL import ImageChops

S = 4                     # supersampling
N = 1024 * S

INK, NAVY, STEEL, MIST, FROST, SNOW = '#0D1424', '#22334F', '#46607F', '#7E99B3', '#C3D3E0', '#F4F8FB'

def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

def gradient(c1, c2, size=N, diagonal=True):
    """Linear gradient from the top-left corner to the bottom-right corner."""
    a, b = hexrgb(c1), hexrgb(c2)
    ramp = Image.linear_gradient('L').resize((size, size))          # top (0) to bottom (255)
    horiz = ramp.rotate(90, expand=False).transpose(Image.FLIP_LEFT_RIGHT)  # left (0) to right (255)
    t = ImageChops.add(ramp, horiz, scale=2) if diagonal else ramp
    r = Image.merge('RGB', [t.point(lambda v, i=i: round(a[i] + (b[i] - a[i]) * v / 255)) for i in range(3)])
    return r

def radial_bg():
    """Navy that is lighter up and to the left, like light on frosted glass."""
    img = Image.new('RGB', (N, N), hexrgb(INK))
    glow = Image.radial_gradient('L').resize((int(N * 1.5), int(N * 1.5)))   # 0 centre, 255 edge
    glow = ImageChops.invert(glow)                                            # 255 centre
    layer = Image.new('RGB', glow.size, hexrgb(NAVY))
    mask = glow.point(lambda v: int(v * 0.95))
    canvas = Image.new('L', (N, N), 0)
    canvas.paste(mask, (int(-N * 0.45), int(-N * 0.42)))
    img.paste(layer.crop((0, 0, N, N)), (0, 0), canvas)
    return img

def stroke_path(points, radius):
    m = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(m)
    for x, y in points:
        d.ellipse((x * S - radius * S, y * S - radius * S, x * S + radius * S, y * S + radius * S), fill=255)
    return m

def line_pts(p, q, step=0.5):
    n = max(1, int(math.dist(p, q) / step))
    return [(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n) for i in range(n + 1)]

def arc_pts(c, r, a0, a1, step=0.5):
    n = max(2, int(abs(math.radians(a1 - a0)) * r / step))
    return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

# --- the glyph, in 1024-unit coordinates -----------------------------------------------------
def letter_mask():
    pts = line_pts((322, 284), (322, 676)) + arc_pts((384, 676), 62, 180, 90) + line_pts((384, 738), (498, 738))
    return stroke_path(pts, 33)

ARC_CENTRE = (508, 730)
ARCS = [(79, 1.00), (148, 0.78), (218, 0.56)]            # radius, strength

def arc_masks():
    out = []
    for r, k in ARCS:
        out.append((stroke_path(arc_pts(ARC_CENTRE, r, -90, 0), 16.5), k))
    return out

def glyph(mono=False):
    """RGBA picture of the L and its arcs on a transparent background."""
    layer = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    if mono:
        white = Image.new('RGBA', (N, N), (255, 255, 255, 255))
        union = letter_mask()
        for m, _ in arc_masks():
            union = ImageChops.lighter(union, m)
        layer.paste(white, (0, 0), union)
        return layer
    fill = gradient(SNOW, MIST).convert('RGBA')
    layer.paste(fill, (0, 0), letter_mask())
    for m, k in arc_masks():
        alpha = m.point(lambda v, k=k: int(v * k))
        layer.paste(gradient(SNOW, FROST).convert('RGBA'), (0, 0), alpha)
    return layer

def ring():
    layer = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    c = N / 2
    r = 452 * S
    d.ellipse((c - r, c - r, c + r, c + r), outline=hexrgb(FROST) + (46,), width=3 * S)
    return layer

def small(img, size=1024, mode=None):
    out = img.resize((size, size), Image.LANCZOS)
    return out.convert(mode) if mode else out

def main():
    here = os.path.dirname(os.path.abspath(__file__))
    assets = os.path.join(here, '..', 'assets')
    web = sys.argv[1] if len(sys.argv) > 1 else None

    bg = radial_bg()
    full = bg.convert('RGBA')
    full.alpha_composite(ring())
    full.alpha_composite(glyph())
    icon = small(full, 1024, 'RGB')
    icon.save(os.path.join(assets, 'icon.png'))

    small(glyph(), 1024).save(os.path.join(assets, 'android-icon-foreground.png'))
    small(glyph(), 1024).save(os.path.join(assets, 'splash-icon.png'))
    small(glyph(mono=True), 1024).save(os.path.join(assets, 'android-icon-monochrome.png'))
    small(bg, 1024, 'RGB').save(os.path.join(assets, 'android-icon-background.png'))
    fav = icon.resize((196, 196), Image.LANCZOS)
    fav.save(os.path.join(assets, 'favicon.png'))
    if web:
        fav.save(os.path.join(web, 'favicon.png'))
    print('icons written')

main()
