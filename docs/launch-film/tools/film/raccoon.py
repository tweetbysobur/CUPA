"""Running raccoon drawn in the CUPA mark's language.

The head is the real head cut from the official mark (not redrawn).
Body, legs and tail are drawn here in the mark's palette: white fur with
lavender shade, navy (#141B4D) paws and rings, and the mark's cyan to
purple gradient as the back and tail fur.
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

NAVY = (20, 27, 77)
FUR = (255, 255, 255)
SHADE = (214, 218, 246)
GRAD = [(15, 205, 253), (44, 154, 253), (95, 102, 247), (144, 84, 252)]

HEAD = Image.open('/home/claude/film/assets/head_raw.png').convert('RGBA')  # 435x319


def grad_color(t):
    t = max(0.0, min(1.0, t)) * (len(GRAD) - 1)
    i = min(int(t), len(GRAD) - 2)
    f = t - i
    a, b = GRAD[i], GRAD[i + 1]
    return tuple(int(a[k] + (b[k] - a[k]) * f) for k in range(3))


def bezier(pts, n=40):
    out = []
    for i in range(n + 1):
        t = i / n
        p = list(pts)
        while len(p) > 1:
            p = [(p[j][0] + (p[j + 1][0] - p[j][0]) * t, p[j][1] + (p[j + 1][1] - p[j][1]) * t) for j in range(len(p) - 1)]
        out.append(p[0])
    return out


def gradient_fill(size, mask, angle_deg=0, reverse=False):
    """Fill mask with the mark gradient along x (rotated)."""
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    a = math.radians(angle_deg)
    t = (xx * math.cos(a) + yy * math.sin(a))
    t = (t - t.min()) / (t.max() - t.min() + 1e-6)
    if reverse:
        t = 1 - t
    stops = np.array(GRAD, float)
    tt = t * (len(GRAD) - 1)
    i = np.clip(tt.astype(int), 0, len(GRAD) - 2)
    f = (tt - i)[..., None]
    col = stops[i] * (1 - f) + stops[i + 1] * f
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = col.astype(np.uint8)
    out[..., 3] = np.asarray(mask)
    return Image.fromarray(out)


def leg(draw, hip, phase, length, width, front, stand=0.0):
    # gallop: swing angle and knee bend from phase
    swing = math.sin(phase) * (0.85 if front else 0.75) * (1 - stand) + (0.08 if front else -0.08) * stand
    lift = max(0.0, math.cos(phase)) * (1 - stand)
    a1 = math.pi / 2 + swing  # downward plus swing
    k = (hip[0] + math.cos(a1) * length * 0.5, hip[1] + math.sin(a1) * length * 0.5)
    bend = (0.9 if front else -0.9) * (0.35 + 0.65 * lift) * (1 - 0.8 * stand)
    a2 = a1 + bend
    p = (k[0] + math.cos(a2) * length * 0.55, k[1] + math.sin(a2) * length * 0.55)
    draw.line([hip, k], fill=NAVY + (255,), width=int(width * 1.35))
    draw.line([k, p], fill=NAVY + (255,), width=int(width))
    r = width / 2
    rh = width * 0.68
    draw.ellipse([hip[0] - rh, hip[1] - rh, hip[0] + rh, hip[1] + rh], fill=NAVY + (255,))
    for c in (k, p):
        draw.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=NAVY + (255,))
    pr = width * 0.62
    draw.ellipse([p[0] - pr * 1.25, p[1] - pr, p[0] + pr * 1.25, p[1] + pr], fill=NAVY + (255,))


def draw_raccoon(phase, scale=1.0, stretch=0.0, ss=2, stand=0.0):
    """Return RGBA image of the raccoon facing left, mid-run.

    phase: run-cycle angle in radians. stretch: 0..1 extra body stretch for speed.
    Canvas units (before scale): 1000 x 560. Nose near x=40.
    """
    W, H = 1250, 580
    S = scale * ss
    w, h = int(W * S), int(H * S)
    bob = math.sin(phase * 2) * 10 * (1 - stand)
    st = 1 + 0.12 * stretch + 0.05 * math.sin(phase)

    def P(x, y):
        return (x * S, (y + bob) * S)

    # layers
    back = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(back)
    # far legs (slightly lighter navy via alpha)
    leg(d, P(380, 320), phase + 0.9, 205 * S, 36 * S, True, stand)
    leg(d, P(615 * st, 300), phase + math.pi + 0.7, 220 * S, 40 * S, False, stand)
    back = Image.blend(Image.new('RGBA', (w, h), (0, 0, 0, 0)), back, 0.75)

    # tail: big bushy taper, gradient fill with navy rings
    tail_mask = Image.new('L', (w, h), 0)
    td = ImageDraw.Draw(tail_mask)
    wag = math.sin(phase + 1.2) * 20
    tx = 660 * st
    top = bezier([(tx, 250), (tx + 140, 170 + wag), (tx + 300, 150 + wag), (tx + 395, 200 + wag * 1.3)])
    bot = bezier([(tx + 395, 200 + wag * 1.3), (tx + 330, 290 + wag), (tx + 150, 330 + wag * 0.5), (tx, 330)])
    td.polygon([P(*q) for q in top + bot], fill=255)
    tail = gradient_fill((w, h), tail_mask, angle_deg=0, reverse=True)
    # rings
    ring = Image.new('L', (w, h), 0)
    rd = ImageDraw.Draw(ring)
    for k, f in enumerate([0.32, 0.55, 0.78]):
        cx = tx + 395 * f
        rd.polygon([P(cx - 22, 120), P(cx + 22, 120), P(cx + 38, 380), P(cx - 6, 380)], fill=255)
    ringm = Image.fromarray((np.asarray(ring).astype(int) * np.asarray(tail_mask) // 255).astype(np.uint8))
    navy = Image.new('RGBA', (w, h), NAVY + (255,))
    tail.paste(navy, (0, 0), ringm)

    # body: torso shape white with lavender belly shade, gradient back stripe
    body_mask = Image.new('L', (w, h), 0)
    bd = ImageDraw.Draw(body_mask)
    bx1 = 740 * st
    top = bezier([(250, 230), (360, 130), (bx1 - 130, 140), (bx1, 255)])
    bot = bezier([(bx1, 255), (bx1 - 20, 390), (420, 410), (250, 350)])
    bd.polygon([P(*q) for q in top + bot], fill=255)
    bm = np.asarray(body_mask).astype(float) / 255
    yy = np.arange(h)[:, None] / h
    shade = np.clip((yy - 0.42) / 0.28, 0, 1)
    body = np.zeros((h, w, 4), np.uint8)
    for c in range(3):
        body[..., c] = (FUR[c] * (1 - shade) + SHADE[c] * shade).astype(np.uint8)
    body[..., 3] = (bm * 255).astype(np.uint8)
    body = Image.fromarray(body)
    # back stripe in gradient (like the mark's neck strokes)
    stripe_mask = Image.new('L', (w, h), 0)
    sd = ImageDraw.Draw(stripe_mask)
    s_top = bezier([(300, 195), (400, 128), (bx1 - 150, 138), (bx1 - 5, 250)])
    s_bot = bezier([(bx1 - 5, 250), (bx1 - 160, 200), (430, 190), (300, 195)])
    sd.polygon([P(*q) for q in s_top + s_bot], fill=255)
    sm = Image.fromarray((np.asarray(stripe_mask).astype(int) * np.asarray(body_mask) // 255).astype(np.uint8))
    stripe = gradient_fill((w, h), sm, angle_deg=0, reverse=True)

    front = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    fd = ImageDraw.Draw(front)
    leg(fd, P(400, 320), phase, 205 * S, 40 * S, True, stand)
    leg(fd, P(640 * st, 300), phase + math.pi, 220 * S, 44 * S, False, stand)

    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    canvas.alpha_composite(back)
    canvas.alpha_composite(front)
    canvas.alpha_composite(tail)
    canvas.alpha_composite(body)
    canvas.alpha_composite(stripe)
    # head from the mark, tilted slightly with the gait
    hs = 1.0 * S
    head = HEAD.resize((int(HEAD.width * hs), int(HEAD.height * hs)), Image.LANCZOS)
    head = head.rotate(math.sin(phase * 2) * 2.5 * (1 - stand), resample=Image.BICUBIC, expand=True)
    hx, hy = P(0, 50)
    canvas.alpha_composite(head, (int(hx), int(hy)))
    if ss > 1:
        canvas = canvas.resize((int(W * scale), int(H * scale)), Image.LANCZOS)
    return canvas


if __name__ == '__main__':
    sheet = Image.new('RGBA', (1150, 1120), (247, 248, 252, 255))
    for i in range(4):
        r = draw_raccoon(i * math.pi / 2, 0.5, stretch=0.5)
        sheet.alpha_composite(r, ((i % 2) * 575, (i // 2) * 290 + 20))
    big = draw_raccoon(0.4, 1.0, stretch=0.3)
    sheet.alpha_composite(big.resize((575, 280)), (250, 640))
    sheet.convert('RGB').save('/tmp/mk/raccoon_sheet.jpg', quality=90)
