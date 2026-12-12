"""CUPA launch film renderer. 1920x1080, 30 fps, 84 s.

Frames are composed with Pillow from real captures and the official brand
files, then piped to ffmpeg. Usage:
  python3 render.py preview T1 T2 ...   -> /tmp/film_prev/t_<T>.jpg
  python3 render.py render OUT.mp4        -> video only, crf 14
"""
import math
import os
import subprocess
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(__file__))
from raccoon import draw_raccoon, GRAD  # noqa: E402

W, H, FPS, DUR = 1920, 1080, 30, 84.0
ROOT = '/home/claude/film'
BRAND = '/home/claude/cupa/docs/launch-film/references/brand'
MOCK = '/home/claude/gentles-build-brain/mockups'

INK = (43, 49, 144)
BRANDC = (81, 88, 220)
FG2 = (74, 79, 106)
MUTED = (102, 107, 130)
NAVY = (20, 27, 77)

F_GEIST_SB = ROOT + '/fonts/Geist-SemiBold.ttf'
F_GEIST_MD = ROOT + '/fonts/Geist-Medium.ttf'
F_MONO = ROOT + '/fonts/GeistMono-Medium.ttf'
F_INTER = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'
F_INTER_MD = '/usr/share/fonts/opentype/inter/Inter-Medium.otf'


def font(p, s):
    return ImageFont.truetype(p, s)


# ---------------------------------------------------------------- easing
def cubic_bezier(x1, y1, x2, y2):
    def f(t):
        if t <= 0:
            return 0.0
        if t >= 1:
            return 1.0
        lo, hi = 0.0, 1.0
        for _ in range(30):
            m = (lo + hi) / 2
            x = 3 * (1 - m) ** 2 * m * x1 + 3 * (1 - m) * m ** 2 * x2 + m ** 3
            if x < t:
                lo = m
            else:
                hi = m
        m = (lo + hi) / 2
        return 3 * (1 - m) ** 2 * m * y1 + 3 * (1 - m) * m ** 2 * y2 + m ** 3
    return f


E_RISE = cubic_bezier(0.2, 0.8, 0.2, 1)     # site rise
E_FOOT = cubic_bezier(0.16, 1, 0.3, 1)      # footer letters
E_IO = cubic_bezier(0.65, 0, 0.35, 1)       # scan line / camera


def prog(t, a, b):
    if b <= a:
        return 1.0 if t >= b else 0.0
    return max(0.0, min(1.0, (t - a) / (b - a)))


def lerp(a, b, k):
    return a + (b - a) * k


# ---------------------------------------------------------------- assets
def wash():
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    t = (xx / W * 0.55 + yy / H * 0.45)
    stops = np.array([(255, 255, 255), (242, 243, 255), (234, 244, 253)], float)
    tt = np.clip(t, 0, 1) * 2
    i = np.clip(tt.astype(int), 0, 1)
    f = (tt - i)[..., None]
    col = stops[i] * (1 - f) + stops[i + 1] * f
    return Image.fromarray(col.astype(np.uint8)).convert('RGBA')


WASH = wash()
MARK = Image.open(BRAND + '/cupa-mark.png').convert('RGBA')        # 800x800
LOCKUP = Image.open(BRAND + '/cupa-lockup.png').convert('RGBA')    # 800x292
LAND = Image.open(ROOT + '/capture/landing-full.png').convert('RGB')  # 2381x8012
LAND_W, LAND_H = LAND.size
S0 = W / LAND_W  # 0.8064
TILE = Image.open(ROOT + '/capture/p00b.png').convert('RGB')
TILE_X, TILE_Y = 425, 620


def split_mark():
    a = np.asarray(MARK).astype(float)
    r, g, b, al = [a[..., i] for i in range(4)]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = (mx - mn) / (mx + 1e-6)
    headcol = ((sat < 0.22) & (mx > 170)) | ((mx < 110) & (b > r))
    yy, xx = np.mgrid[0:800, 0:800]
    ang = np.degrees(np.arctan2(-(yy - 398), xx - 398))
    opening = (ang > -50) & (ang < 52)
    rr = np.hypot(xx - 398, yy - 398)
    racc = (opening | (rr < 238) | (headcol & (xx > 340) & (yy > 140))) & (al > 0)
    cpart = a.copy()
    cpart[..., 3] = np.where(racc, 0, al)
    rpart = a.copy()
    rpart[..., 3] = np.where(racc, al, 0)
    angle = np.mod(ang, 360)
    return Image.fromarray(cpart.astype(np.uint8)), Image.fromarray(rpart.astype(np.uint8)), angle


MARK_C, MARK_R, MARK_ANG = split_mark()

# world placement of the mark in the opening (zoom 1): 760 px, centred
MK_S = 0.95
MK_X, MK_Y = 960 - 400 * MK_S, 540 - 400 * MK_S


def rounded_mask(size, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255)
    return m


def window_layer(img, radius, margin=160):
    """RGBA layer: image with rounded corners and a soft navy shadow."""
    w, h = img.size
    lay = Image.new('RGBA', (w + 2 * margin, h + 2 * margin), (0, 0, 0, 0))
    sh = Image.new('L', lay.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle([margin, margin + 30, margin + w, margin + h + 30], radius, fill=46)
    sh = sh.filter(ImageFilter.GaussianBlur(48))
    shadow = Image.new('RGBA', lay.size, (20, 27, 77, 0))
    shadow.putalpha(sh)
    lay.alpha_composite(shadow)
    im = img.convert('RGBA')
    im.putalpha(rounded_mask((w, h), radius))
    lay.alpha_composite(im, (margin, margin))
    return lay, margin


def mock_crop(name, family_left):
    im = Image.open(f'{MOCK}/{name}').convert('RGB')
    x0 = 180 if family_left else 760
    return im.crop((x0, 474, x0 + 2480, 474 + 1550))


APPS = {}


def app(key):
    if key not in APPS:
        if key == 'product':
            img = LAND.crop((548, 598, 1835, 1262))
            APPS[key] = window_layer(img, 22)
        else:
            files = {
                'signin': ('cupa-signin-mockup.png', True),
                'wallets': ('cupa-wallets-desktop-mockup.png', False),
                'dash': ('cupa-dash-mockup.png', True),
                'notif': ('cupa-notifications-desktop-mockup.png', False),
                'threats': ('cupa-threats-desktop-mockup.png', False),
                'inv': ('cupa-inv-mockup.png', True),
                'guardian': ('cupa-guardian-desktop-mockup.png', False),
                'actions': ('cupa-actions-desktop-mockup.png', False),
            }
            f, left = files[key]
            APPS[key] = window_layer(mock_crop(f, left), 44)
    return APPS[key]


# ---------------------------------------------------------------- compositing helpers
def paste_scaled(canvas, img, x, y, s, alpha=1.0, resample=Image.BICUBIC):
    """Place img top-left at (x,y) scaled by s, with alpha."""
    if alpha <= 0.002 or s <= 0:
        return
    w, h = max(1, int(round(img.width * s))), max(1, int(round(img.height * s)))
    im = img.resize((w, h), Image.LANCZOS if s < 1 else resample)
    if alpha < 0.999:
        a = im.getchannel('A').point(lambda v: int(v * alpha))
        im.putalpha(a)
    canvas.alpha_composite(im, (int(round(x)), int(round(y)))) if 0 <= int(round(x)) and 0 <= int(round(y)) and x + w <= canvas.width and y + h <= canvas.height else paste_clip(canvas, im, int(round(x)), int(round(y)))


def paste_clip(canvas, im, x, y):
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(canvas.width, x + im.width), min(canvas.height, y + im.height)
    if x1 <= x0 or y1 <= y0:
        return
    canvas.alpha_composite(im.crop((x0 - x, y0 - y, x1 - x, y1 - y)), (x0, y0))


def affine_view(src, cx, cy, scale, out=(W, H), resample=Image.BICUBIC):
    """Render src so that source point (cx,cy) lands at frame centre with scale."""
    a = 1 / scale
    c = cx - out[0] / 2 * a
    f = cy - out[1] / 2 * a
    return src.transform(out, Image.AFFINE, (a, 0, c, 0, a, f), resample=resample)


def with_alpha(im, k):
    im = im.copy()
    im.putalpha(im.getchannel('A').point(lambda v: int(v * k)))
    return im


# ---------------------------------------------------------------- Scene A: raccoon, C, lockup
GROUND = 760
FOOT_U = (440, 548)  # foot anchor in raccoon canvas units


def run_speed(t):
    if t < 2.0:
        return 0.0
    if t < 3.0:
        return lerp(0, 420, E_IO(prog(t, 2.0, 3.0)))
    if t < 5.0:
        return lerp(420, 1500, prog(t, 3.0, 5.0))
    return 1500.0


_XR = {}


def racc_x(t):
    key = round(t * 120)
    if key in _XR:
        return _XR[key]
    x, tt, dt = 1450.0, 0.0, 1 / 120
    while tt < t:
        x -= run_speed(tt) * dt
        tt += dt
    _XR[key] = x
    return x


def run_phase(t):
    # cycle frequency rises with speed
    ph, tt, dt = 0.0, 2.0, 1 / 120
    while tt < t:
        ph += (2 * math.pi) * (1.2 + run_speed(tt) / 520) * dt
        tt += dt
    return ph


def cam_A(t):
    xr = racc_x(t)
    if t < 2:
        return 1350, 640, lerp(1.5, 1.56, prog(t, 0, 2))
    if t < 4.5:
        k = prog(t, 2, 2.6)
        cx = lerp(1350, xr - 60, E_IO(k))
        return cx, lerp(640, 600, prog(t, 2, 4.5)), lerp(1.56, 1.18, E_IO(prog(t, 2.2, 4.5)))
    cx45 = racc_x(4.5) - 60
    k = E_IO(prog(t, 4.5, 6.0))
    return lerp(cx45, 960, k), lerp(600, 540, k), lerp(1.18, 1.0, k)


def world_to_screen(p, cam):
    cx, cy, z = cam
    return ((p[0] - cx) * z + W / 2, (p[1] - cy) * z + H / 2)


def streak(length, thick, head_alpha=0.95):
    """Horizontal light streak, bright at left (head), fading right."""
    L, T = max(2, int(length)), max(2, int(thick))
    x = np.linspace(0, 1, L)
    stops = np.array(GRAD, float)
    tt = x * (len(GRAD) - 1)
    i = np.clip(tt.astype(int), 0, len(GRAD) - 2)
    f = (tt - i)[:, None]
    col = stops[i] * (1 - f) + stops[i + 1] * f
    yv = np.linspace(-1, 1, T)
    prof = np.clip(1 - yv ** 2, 0, 1) ** 0.6
    alpha = (head_alpha * (1 - x) ** 1.4)[None, :] * prof[:, None]
    out = np.zeros((T, L, 4), np.uint8)
    out[..., :3] = col[None, :, :].astype(np.uint8)
    out[..., 3] = (alpha * 255).astype(np.uint8)
    return Image.fromarray(out)


def draw_racc_world(canvas, cam, foot, scale_w, phase, stand=0.0, stretch=0.0, alpha=1.0, blur_dx=0.0):
    cx, cy, z = cam
    s = scale_w * z
    subs = [0.0] if blur_dx < 4 else [-0.5, 0.0, 0.5]
    for d in subs:
        r = draw_raccoon(phase + d * 0.25, scale=s, stretch=stretch, stand=stand)
        sp = world_to_screen((foot[0] + d * blur_dx, foot[1]), cam)
        x = sp[0] - FOOT_U[0] * s
        y = sp[1] - FOOT_U[1] * s
        a = alpha / len(subs) * (1.6 if len(subs) > 1 else 1.0)
        paste_clip(canvas, with_alpha(r, min(1.0, a)), int(x), int(y))


def contact_shadow(canvas, cam, foot, w_world, k=1.0):
    cx, cy, z = cam
    sp = world_to_screen(foot, cam)
    w = w_world * z
    h = w * 0.09
    sh = Image.new('RGBA', (int(w * 1.6), int(h * 4)), (0, 0, 0, 0))
    d = ImageDraw.Draw(sh)
    d.ellipse([w * 0.3, h * 1.5, w * 1.3, h * 2.5], fill=NAVY + (int(28 * k),))
    sh = sh.filter(ImageFilter.GaussianBlur(h * 0.6))
    paste_clip(canvas, sh, int(sp[0] - w * 0.8 + 140 * z * 0.45), int(sp[1] - h * 2))


def scene_A(t):
    canvas = WASH.copy()
    if t < 6.2:
        cam = cam_A(t)
        xr = racc_x(t)
        foot = (xr, GROUND)
        sw = 0.45
        spd = run_speed(t)
        # trails
        if t > 2.3:
            fade_out = 1 - prog(t, 5.5, 6.2)
            n = 3 if t < 4 else 5
            for i in range(n):
                hy = [-260, -200, -330, -150, -390][i]
                start_u = [1000, 900, 1080, 760, 1150][i]
                length = (spd * (0.45 + 0.12 * i)) * prog(t, 2.3 + 0.2 * i, 3.2 + 0.2 * i)
                if length < 8:
                    continue
                thick = [10, 7, 6, 5, 4][i]
                sx = foot[0] + (start_u - FOOT_U[0]) * sw
                p = world_to_screen((sx, foot[1] + hy * sw), cam)
                st = streak(length * cam[2], thick * cam[2], 0.9 * fade_out)
                gl = streak(length * cam[2], thick * 4 * cam[2], 0.22 * fade_out).filter(ImageFilter.GaussianBlur(6))
                paste_clip(canvas, gl, int(p[0]), int(p[1] - gl.height / 2))
                paste_clip(canvas, st, int(p[0]), int(p[1] - st.height / 2))
        stand = 1 - E_IO(prog(t, 2.0, 2.5))
        ph = run_phase(t) if t > 2 else math.pi / 2
        if t < 2:
            ph = math.pi / 2 + 0.03 * math.sin(t * 3)
        contact_shadow(canvas, cam, foot, 520 * sw, 1.0 - 0.5 * min(1, spd / 1500))
        draw_racc_world(canvas, cam, foot, sw, ph, stand=stand, stretch=min(1, spd / 1500),
                        blur_dx=spd / 30 * 0.6 if spd > 700 else 0)
    if t >= 5.7:
        cam = (960, 540, lerp(1.04, 1.0, E_IO(prog(t, 5.7, 7.4)))) if t < 9 else (960, 540, 1.0)
        z = cam[2]
        ms = MK_S * z
        mx, my = world_to_screen((MK_X, MK_Y), cam)
        # C reveal by angular sweep from 52 deg counter-clockwise to 312 deg
        k = E_IO(prog(t, 5.75, 7.3))
        a_end = 52 + 260 * k
        feather = 7.0
        rel = MARK_ANG - 52
        m = np.clip((a_end - 52 - rel) / feather + 0.5, 0, 1)
        m[rel < -1] = 0
        cimg = MARK_C.copy()
        al = np.asarray(cimg.getchannel('A')).astype(float) * m
        cimg.putalpha(Image.fromarray(al.astype(np.uint8)))
        paste_scaled(canvas, cimg, mx, my, ms)
        # comet at the leading edge
        if 0.0 < k < 1.0:
            ang = math.radians(a_end)
            rr = 300 * ms
            cxp = mx + 398 * ms + math.cos(ang) * rr
            cyp = my + 398 * ms - math.sin(ang) * rr
            rad = int(46 * z)
            g = Image.new('RGBA', (rad * 2, rad * 2), (255, 255, 255, 0))
            dd = ImageDraw.Draw(g)
            dd.ellipse([rad * 0.72, rad * 0.72, rad * 1.28, rad * 1.28], fill=(255, 255, 255, 235))
            g = g.filter(ImageFilter.GaussianBlur(rad * 0.1))
            halo = Image.new('RGBA', (rad * 2, rad * 2), GRAD[0] + (0,))
            ImageDraw.Draw(halo).ellipse([rad * 0.4, rad * 0.4, rad * 1.6, rad * 1.6], fill=GRAD[0] + (110,))
            halo = halo.filter(ImageFilter.GaussianBlur(rad * 0.22))
            paste_clip(canvas, halo, int(cxp - rad), int(cyp - rad))
            paste_clip(canvas, g, int(cxp - rad), int(cyp - rad))
        # raccoon leaps in from the right and lands in the opening
        if t >= 7.6:
            land = 8.45
            kk = prog(t, 7.6, land)
            e = E_RISE(kk)
            head_w = (MK_X + 351 * MK_S, MK_Y + 151 * MK_S)
            s_end = MK_S
            top_left_end = (head_w[0], head_w[1] - 50 * s_end)
            foot_end = (top_left_end[0] + FOOT_U[0] * s_end, top_left_end[1] + FOOT_U[1] * s_end)
            foot_start = (2250, 880)
            s_r = lerp(0.62, s_end, e)
            fx = lerp(foot_start[0], foot_end[0], e)
            fy = lerp(foot_start[1], foot_end[1], e) - math.sin(math.pi * kk) * 170
            ph = math.pi * (0.0 + 6 * e) if kk < 1 else 2 * math.pi
            fade = 1 - E_IO(prog(t, 8.3, 8.58))
            if fade > 0:
                rimg = draw_raccoon(ph, scale=s_r * z, stretch=0.6 * (1 - e), stand=prog(t, 8.2, 8.45))
                sp = world_to_screen((fx, fy), cam)
                paste_clip(canvas, with_alpha(rimg, fade), int(sp[0] - FOOT_U[0] * s_r * z), int(sp[1] - FOOT_U[1] * s_r * z))
            ra = E_IO(prog(t, 8.28, 8.56))
            if ra > 0:
                paste_scaled(canvas, MARK_R, mx, my, ms, alpha=ra)
    if t >= 9.0:
        canvas = WASH.copy()
        canvas = lockup_frame(canvas, t)
    return canvas


LK_TARGET_W = 1100


def lockup_frame(canvas, t):
    k = E_RISE(prog(t, 9.0, 9.8))
    ls = LK_TARGET_W / 800
    lx = 960 - 400 * ls
    ly = 540 - 146 * ls
    # mark in lockup: mark px (3,23)->(1,8), f = 286/784
    f = 286 / 784
    mk_x_end = lx + (1 - 3 * f) * ls
    mk_y_end = ly + (8 - 23 * f) * ls
    s_end = f * ls
    if t < 10.15:
        mx = lerp(MK_X, mk_x_end, k)
        my = lerp(MK_Y, mk_y_end, k)
        s = lerp(MK_S, s_end, k)
        paste_scaled(canvas, MARK, mx, my, s)
        # wordmark wipe in with a small rise
        w = E_RISE(prog(t, 9.35, 10.05))
        if w > 0:
            word = LOCKUP.crop((330, 0, 800, 292))
            ww = int(word.width * w)
            if ww > 0:
                part = word.crop((0, 0, ww, 292))
                paste_scaled(canvas, part, lx + 330 * ls, ly + 14 * (1 - w) * ls, ls, alpha=min(1, w * 1.4))
        a = prog(t, 9.95, 10.15)
        if a > 0:
            paste_scaled(canvas, LOCKUP, lx, ly, ls, alpha=a)
    else:
        paste_scaled(canvas, LOCKUP, lx, ly, ls)
    return canvas


# ---------------------------------------------------------------- hero build (landing top)
BGCOL = np.asarray(LAND.crop((10, 0, 11, 1400))).reshape(-1, 3)


def clear_rect(arr, x0, y0, x1, y1, color=None):
    if color is None:
        arr[y0:y1, x0:x1] = BGCOL[y0:y1][:, None, :]
    else:
        arr[y0:y1, x0:x1] = color


RING_C = (TILE_X + 229, TILE_Y + 232)
TOP_BASE = np.asarray(LAND.crop((0, 0, LAND_W, 1400))).copy()


def product_state(t):
    """Product frame region (full coords 430..1950, 505..1270) at time t."""
    arr = TOP_BASE.copy()
    x0, y0, x1, y1 = 430, 505, 1950, 1270
    BOX = (244, 245, 250)
    ring_k = E_RISE(prog(t, 12.6, 13.5))
    done = prog(t, 13.5, 13.7)
    # ring and number
    cxr, cyr = RING_C
    clear_rect(arr, cxr - 46, cyr - 46, cxr + 47, cyr + 47, BOX)
    clear_rect(arr, 714, 826, 776, 868, BOX)
    clear_rect(arr, 714, 878, 776, 900, BOX)
    # findings and AI answer
    clear_rect(arr, 580, 1000, 1325, 1216, (255, 255, 255))
    clear_rect(arr, 1368, 742, 1806, 1050, (248, 249, 252))
    im = Image.fromarray(arr)
    # ring drawn at 4x for smooth edges
    R = 4
    g = Image.new('RGBA', (100 * R, 100 * R), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    ro, wdt = 39 * R, 9 * R
    c = 50 * R
    d.ellipse([c - ro, c - ro, c + ro, c + ro], outline=(238, 240, 245, 255), width=wdt)
    if ring_k > 0:
        d.arc([c - ro, c - ro, c + ro, c + ro], -90, -90 + 360 * 0.64 * ring_k, fill=(220, 38, 38, 255), width=wdt)
    g = g.resize((100, 100), Image.LANCZOS)
    im = im.convert('RGBA')
    im.alpha_composite(g, (cxr - 50, cyr - 50))
    dd = ImageDraw.Draw(im)
    num = int(round(64 * ring_k))
    if ring_k > 0:
        dd.text((720, 862), str(num), font=font(F_GEIST_SB, 36), fill=INK, anchor='ls')
    orig = LAND.crop((0, 0, LAND_W, 1400)).convert('RGBA')
    if done > 0:
        for box in [(cxr - 46, cyr - 46, cxr + 47, cyr + 47), (714, 826, 776, 900)]:
            im.alpha_composite(with_alpha(orig.crop(box), done), (box[0], box[1]))
    # findings rows rise in
    rows = [(1000, 1072), (1072, 1144), (1144, 1216)]
    for i, (ra, rb) in enumerate(rows):
        k = E_RISE(prog(t, 13.4 + 0.15 * i, 14.0 + 0.15 * i))
        if k > 0:
            crop = orig.crop((580, ra, 1325, rb))
            im.alpha_composite(with_alpha(crop, k), (580, int(ra + 12 * (1 - k))))
    kq = E_RISE(prog(t, 13.5, 14.0))
    if kq > 0:
        crop = orig.crop((1500, 742, 1806, 800))
        im.alpha_composite(with_alpha(crop, kq), (1500, int(742 + 12 * (1 - kq))))
    ka = E_RISE(prog(t, 13.9, 14.55))
    if ka > 0:
        crop = orig.crop((1368, 800, 1806, 1050))
        im.alpha_composite(with_alpha(crop, ka), (1368, int(800 + 12 * (1 - ka))))
    return im.crop((x0, y0, x1, y1))


def hero_top(t):
    """Top 1400 px of the landing page at hero time t (11.3..14.6)."""
    if t >= 14.6:
        return None
    arr = TOP_BASE.copy()
    clear_rect(arr, 430, 250, 1280, 445)
    clear_rect(arr, 1360, 185, 1950, 432)
    clear_rect(arr, 430, 505, 1950, 1272)
    base = Image.fromarray(arr).convert('RGBA')
    orig = LAND.crop((0, 0, LAND_W, 1400)).convert('RGBA')
    for (a, b, box, dy) in [(11.5, 12.2, (430, 250, 1280, 445), 18), (11.65, 12.35, (1360, 185, 1950, 432), 18)]:
        k = E_RISE(prog(t, a, b))
        if k > 0:
            base.alpha_composite(with_alpha(orig.crop(box), k), (box[0], int(box[1] + dy * (1 - k))))
    k = E_RISE(prog(t, 11.8, 12.7))
    if k > 0:
        ps = product_state(t)
        base.alpha_composite(with_alpha(ps, k), (430, int(505 + 28 * (1 - k))))
    return base


# ---------------------------------------------------------------- landing camera
LKF = [
    (11.3, 1190.5, 669.5, 1.0),
    (14.6, 1190.5, 669.5, 1.0),
    (16.4, 1190.5, 800, 1.08),
    (17.6, 1190.5, 905, 1.42),
    (19.4, 1100, 930, 1.5),
    (20.6, 950, 1090, 1.6),
    (22.0, 1560, 900, 1.6),
    (23.0, 1190.5, 1500, 1.0),
    (24.5, 1190.5, 1540, 1.02),
    (25.4, 1190.5, 2270, 1.0),
    (27.3, 1190.5, 2310, 1.03),
    (28.2, 1190.5, 3190, 1.0),
    (31.1, 1190.5, 3250, 1.04),
    (32.0, 1190.5, 4270, 1.0),
    (34.9, 1190.5, 4300, 1.02),
    (35.8, 1190.5, 5250, 1.0),
    (37.9, 1190.5, 5285, 1.03),
    (38.8, 1190.5, 6170, 1.0),
    (40.3, 1190.5, 6200, 1.02),
    (41.1, 1190.5, 7000, 1.0),
    (42.45, 1666, 7096, 2.4),
    (42.6, 1666, 7096, 2.5),
]


def land_cam(t):
    for i in range(len(LKF) - 1):
        a, b = LKF[i], LKF[i + 1]
        if a[0] <= t <= b[0]:
            k = E_IO(prog(t, a[0], b[0]))
            return lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)
    return LKF[-1][1:]


def landing_frame(t, cam=None):
    cx, cy, z = cam or land_cam(t)
    s = S0 * z
    top = hero_top(t)
    if top is not None:
        src = LAND.crop((0, 0, LAND_W, 2800)).convert('RGBA')
        src.alpha_composite(top, (0, 0))
        fr = affine_view(src, cx, cy, s)
    else:
        fr = affine_view(LAND, cx, cy, s).convert('RGBA')
    return fr.convert('RGBA')


def scene_B(t):
    fr = landing_frame(t, (1190.5, 669.5, 1.0))
    # page wipes in from the right behind a brand scan line
    k = E_IO(prog(t, 10.4, 11.0))
    edge = int(W * (1 - k))
    canvas = WASH.copy()
    if edge < W:
        canvas.alpha_composite(fr.crop((edge, 0, W, H)), (edge, 0))
        if 0 < k < 1:
            ln = Image.new('RGBA', (3, H), BRANDC + (140,))
            canvas.alpha_composite(ln, (max(0, edge - 1), 0))
    # lockup shrinks onto the header logo position
    ls0 = LK_TARGET_W / 800
    lx0, ly0 = 960 - 400 * ls0, 540 - 146 * ls0
    hx0, hy0 = 468 * S0, 50 * S0
    hw = (563 - 468) * S0
    ls1 = hw / 800
    kk = E_RISE(prog(t, 10.4, 11.15))
    ls = lerp(ls0, ls1, kk)
    lx = lerp(lx0, hx0, kk)
    ly = lerp(ly0, hy0, kk)
    a = 1 - prog(t, 10.95, 11.25)
    paste_scaled(canvas, LOCKUP, lx, ly, ls, alpha=a)
    return canvas


def scene_C(t):
    fr = landing_frame(t)
    if t > 42.0:
        k = E_IO(prog(t, 42.0, 42.6))
        cx, cy, z = land_cam(t)
        cxs = (1666 - cx) * S0 * z + W / 2
        cys = (7096 - cy) * S0 * z + H / 2
        r = int(k * 2300)
        if r > 0:
            m = Image.new('L', (W, H), 0)
            ImageDraw.Draw(m).ellipse([cxs - r, cys - r, cxs + r, cys + r], fill=255)
            fill = Image.new('RGBA', (W, H), BRANDC + (255,))
            fr.paste(fill, (0, 0), m)
    return fr


# ---------------------------------------------------------------- app panels D-F
PANELS = [
    # start, end, key, (fx0, fy0, z0), (fx1, fy1, z1)
    (42.6, 44.4, 'signin', (0.5, 0.5, 0.98), (0.33, 0.48, 1.22)),
    (44.4, 46.4, 'wallets', (0.48, 0.42, 1.06), (0.42, 0.34, 1.32)),
    (46.4, 49.0, 'dash', (0.5, 0.5, 1.0), (0.56, 0.42, 1.2)),
    (49.0, 52.4, 'product', (0.5, 0.5, 1.0), (0.34, 0.86, 1.55)),
    (52.4, 55.6, 'notif', (0.52, 0.42, 1.06), (0.46, 0.36, 1.34)),
    (55.6, 58.4, 'threats', (0.55, 0.4, 1.06), (0.5, 0.3, 1.32)),
    (58.4, 62.0, 'inv', (0.5, 0.5, 1.0), (0.42, 0.4, 1.36)),
    (62.0, 64.0, 'guardian', (0.52, 0.45, 1.08), (0.48, 0.36, 1.36)),
    (64.0, 66.6, 'actions', (0.5, 0.45, 1.05), (0.38, 0.34, 1.75)),
    (70.8, 73.0, 'actions', (0.38, 0.26, 1.75), (0.42, 0.3, 1.45)),
]
WIN_W = 1640  # window width on screen at zoom 1


def app_frame(key, fx, fy, z, alpha=1.0, dy=0.0, base=None):
    lay, m = app(key)
    iw = lay.width - 2 * m
    s = WIN_W / iw * z
    cx = m + fx * iw
    cy = m + fy * (lay.height - 2 * m)
    # keep the window edge from leaving a gap when zoomed out
    v = affine_view(lay, cx, cy - dy / s, s, resample=Image.BICUBIC)
    canvas = base if base is not None else WASH.copy()
    canvas.alpha_composite(with_alpha(v, alpha) if alpha < 1 else v)
    return canvas


def panel_at(t):
    for p in PANELS:
        if p[0] <= t < p[1]:
            return p
    return None


def panel_state(p, t):
    k = E_IO(prog(t, p[0], p[1]))
    a, b = p[3], p[4]
    return lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)


SCAN_COL = BRANDC


def scene_DE(t):
    p = panel_at(t)
    fx, fy, z = panel_state(p, t)
    canvas = WASH.copy()
    # incoming: rise 40px + fade over 0.45 s; previous panel fades under it
    k = E_RISE(prog(t, p[0], p[0] + 0.5))
    idx = PANELS.index(p)
    if k < 1 and idx > 0 and PANELS[idx - 1][1] == p[0]:
        q = PANELS[idx - 1]
        qx, qy, qz = panel_state(q, q[1])
        canvas = app_frame(q[2], qx, qy, qz * (1 + 0.03 * k), alpha=1.0, base=canvas)
    canvas = app_frame(p[2], fx, fy, z, alpha=k if (idx > 0 and PANELS[idx - 1][1] == p[0]) or p[2] == 'signin' else 1.0,
                       dy=40 * (1 - k), base=canvas)
    if p[2] == 'signin' and t < 43.1:
        a = 1 - E_IO(prog(t, 42.6, 43.1))
        canvas.alpha_composite(Image.new('RGBA', (W, H), BRANDC + (int(255 * a),)))
    if p[2] == 'notif':
        ks = E_IO(prog(t, 53.2, 54.3))
        if 0 < ks < 1:
            x = int(lerp(-40, W + 40, ks))
            ln = Image.new('RGBA', (3, H), SCAN_COL + (140,))
            canvas.alpha_composite(ln, (min(W - 3, max(0, x)), 0))
    return canvas


def text_center(d, y, s, f, fill, tracking=0):
    if tracking == 0:
        d.text((W / 2, y), s, font=f, fill=fill, anchor='ms')
        return
    widths = [f.getlength(ch) for ch in s]
    total = sum(widths) + tracking * (len(s) - 1)
    x = W / 2 - total / 2
    for ch, w in zip(s, widths):
        d.text((x, y), ch, font=f, fill=fill, anchor='ls')
        x += w + tracking


def blurred_actions(t, focus=(0.38, 0.34, 1.75)):
    base = app_frame('actions', *focus)
    b = base.filter(ImageFilter.GaussianBlur(18))
    veil = Image.new('RGBA', (W, H), (247, 248, 252, 205))
    b.alpha_composite(veil)
    return b


_BLUR = {}


def blur_bg():
    if 'a' not in _BLUR:
        _BLUR['a'] = blurred_actions(0)
    return _BLUR['a'].copy()


def scene_F34(t):
    canvas = blur_bg()
    k_in = E_IO(prog(t, 66.6, 67.1))
    if k_in < 1:
        sharp = app_frame('actions', 0.38, 0.34, 1.75)
        canvas = Image.blend(sharp, canvas, k_in)
    d = ImageDraw.Draw(canvas)
    if t < 68.6:
        k = E_RISE(prog(t, 67.1, 67.75))
        lines = ['I checked the program, token account and delegate above.',
                 'I want to revoke this delegate and pay the network fee.']
        f = font(F_INTER, 40)
        lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        dl = ImageDraw.Draw(lay)
        for i, s in enumerate(lines):
            text_center(dl, 470 + i * 62, s, f, INK)
        kb = E_RISE(prog(t, 67.5, 68.1))
        fb = font(F_GEIST_MD, 40)
        lab = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        text_center(ImageDraw.Draw(lab), 680, 'Open in my wallet', fb, BRANDC)
        out = 1 - prog(t, 68.35, 68.6)
        canvas.alpha_composite(with_alpha(lay, k * out), (0, int(14 * (1 - k))))
        canvas.alpha_composite(with_alpha(lab, kb * out), (0, int(14 * (1 - kb))))
        return canvas
    # F4: the status steps, one after another
    steps = [('Prepared, not sent', MUTED), ('Waiting for your wallet', (180, 83, 9)),
             ('Sent from your wallet', BRANDC), ('Checking on-chain', BRANDC),
             ('Revoked, verified on-chain', (21, 128, 61))]
    t0, step = 68.6, 0.44
    f = font(F_GEIST_SB, 64)
    for i, (s, col) in enumerate(steps):
        a = t0 + i * step
        k = E_RISE(prog(t, a, a + 0.35))
        o = 0.0 if i == len(steps) - 1 else E_IO(prog(t, a + step - 0.16, a + step))
        if k <= 0 or o >= 1:
            continue
        lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        dl = ImageDraw.Draw(lay)
        tw = f.getlength(s)
        x = W / 2 - tw / 2 + 22
        dl.ellipse([x - 52, 500 - 14 - 22, x - 24, 500 - 14 + 6], fill=col)
        dl.text((x, 500), s, font=f, fill=INK, anchor='ls')
        canvas.alpha_composite(with_alpha(lay, k * (1 - o)), (0, int(30 * (1 - k) - 30 * o)))
    kl = E_RISE(prog(t, 68.9, 69.6))
    if kl > 0:
        lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        text_center(ImageDraw.Draw(lay), 640, 'It never holds your keys or signs for you.', font(F_INTER, 38), FG2)
        out = 1 - prog(t, 70.55, 70.8)
        canvas.alpha_composite(with_alpha(lay, kl * out), (0, int(14 * (1 - kl))))
    return canvas


def scene_F5(t):
    p = PANELS[-1]
    fx, fy, z = panel_state(p, t)
    canvas = app_frame('actions', fx, fy, z)
    k = E_IO(prog(t, 70.8, 71.25))
    if k < 1:
        canvas = Image.blend(blur_bg(), canvas, k)
    return canvas


# ---------------------------------------------------------------- G: pullback, footer, lockup, end card
FOOT_TOP = LAND_H - 1339
WORD_BOX = (452, 7690, 1925, 8012)


def footer_letters():
    a = np.asarray(LAND.crop(WORD_BOX)).astype(int)
    ink = (np.abs(a - 255).sum(2) > 30)
    cols = np.where(ink.any(0))[0]
    runs, s, pv = [], cols[0], cols[0]
    for c in cols[1:]:
        if c > pv + 12:
            runs.append((s, pv))
            s = c
        pv = c
    runs.append((s, pv))
    return runs


_runs = footer_letters()
# U has an open middle, so merge the two U columns into one letter
LETTERS = [_runs[0], (_runs[1][0], _runs[2][1]), _runs[3], _runs[4]] if len(_runs) == 5 else _runs


def footer_page(t):
    """Landing bottom with the wordmark letters animating (from 75.3)."""
    src = LAND.crop((0, FOOT_TOP, LAND_W, LAND_H)).convert('RGBA')
    x0, y0, x1, y1 = WORD_BOX
    yo = y0 - FOOT_TOP
    word = LAND.crop(WORD_BOX).convert('RGBA')
    ImageDraw.Draw(src).rectangle([x0, yo, x1, yo + (y1 - y0)], fill=(255, 255, 255, 255))
    hh = y1 - y0
    for i, (a, b) in enumerate(LETTERS):
        k = E_FOOT(prog(t, 75.3 + 0.07 * i, 76.2 + 0.07 * i))
        if k <= 0:
            continue
        piece = word.crop((max(0, a - 4), 0, min(word.width, b + 5), hh))
        off = int(hh * (1 - k))
        vis = piece.crop((0, 0, piece.width, hh - off))
        src.alpha_composite(vis, (x0 + max(0, a - 4), yo + off))
    ks = E_IO(prog(t, 75.86, 76.96))
    if 0 < ks < 1:
        xl = int(lerp(x0, x1, ks))
        ln = Image.new('RGBA', (3, hh), BRANDC + (140,))
        src.alpha_composite(ln, (xl, yo))
    return src


def scene_G(t):
    if t < 75.0:
        k = E_IO(prog(t, 73.0, 74.4))
        page = footer_page(70.0)
        bgv = affine_view(page, 1190.5, 669.5, S0 * lerp(1.12, 1.0, k)).convert('RGBA')
        canvas = WASH.copy()
        canvas = Image.blend(canvas, bgv, E_IO(prog(t, 73.2, 74.2)))
        # app window shrinks away
        s = lerp(1.45, 0.42, k)
        a = 1 - E_IO(prog(t, 73.9, 74.6))
        if a > 0:
            lay, m = app('actions')
            iw = lay.width - 2 * m
            sc = WIN_W / iw * s
            v = affine_view(lay, m + 0.42 * iw + (0.5 - 0.42) * iw * k, m + lerp(0.3, 0.5, k) * (lay.height - 2 * m), sc)
            canvas.alpha_composite(with_alpha(v, a))
        return canvas
    if t < 78.2:
        page = footer_page(t)
        z = lerp(1.0, 1.08, E_IO(prog(t, 75.0, 78.2)))
        cy = lerp(669.5, 760, E_IO(prog(t, 75.0, 78.2)))
        cy = min(cy, 1339 - 540 / (S0 * z))
        fr = affine_view(page, 1190.5, cy, S0 * z).convert('RGBA')
        if t > 77.85:
            fr = Image.blend(fr, WASH, E_IO(prog(t, 77.85, 78.2)))
        return fr
    canvas = WASH.copy()
    if t < 80.4:
        k = E_RISE(prog(t, 78.2, 79.0))
        ls = lerp(0.97, 1.0, k) * 1000 / 800
        paste_scaled(canvas, LOCKUP, 960 - 400 * ls, 540 - 146 * ls, ls, alpha=k)
        return canvas
    k = E_IO(prog(t, 80.4, 81.2))
    ls = lerp(1000, 640, k) / 800
    cy = lerp(540, 352, k)
    paste_scaled(canvas, LOCKUP, 960 - 400 * ls, cy - 146 * ls, ls)
    items = [
        (81.0, 'SECURITY, WITH INTELLIGENCE.', font(F_GEIST_SB, 58), INK, 6, 650),
        (81.35, 'Your assets. Your control. Smarter security.', font(F_INTER, 38), FG2, 0, 730),
        (81.75, 'usecupa.vercel.app', font(F_MONO, 34), BRANDC, 0, 830),
    ]
    for a, s, f, col, tr, y in items:
        kk = E_RISE(prog(t, a, a + 0.7))
        if kk <= 0:
            continue
        lay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        text_center(ImageDraw.Draw(lay), y, s, f, col, tracking=tr)
        canvas.alpha_composite(with_alpha(lay, kk), (0, int(18 * (1 - kk))))
    return canvas


# ---------------------------------------------------------------- dispatch
def frame(t):
    if t < 10.4:
        im = scene_A(t)
    elif t < 11.3:
        im = scene_B(t)
    elif t < 42.6:
        im = scene_C(t)
    elif t < 66.6:
        im = scene_DE(t)
    elif t < 70.8:
        im = scene_F34(t)
    elif t < 73.0:
        im = scene_F5(t)
    else:
        im = scene_G(t)
    return im.convert('RGB')


def render_index(i):
    return frame(i / FPS).tobytes()


if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'preview':
        os.makedirs('/tmp/film_prev', exist_ok=True)
        for a in sys.argv[2:]:
            t = float(a)
            frame(t).save(f'/tmp/film_prev/t_{a}.jpg', quality=88)
            print('ok', a)
    elif mode == 'render':
        out = sys.argv[2]
        n0 = int(sys.argv[3]) if len(sys.argv) > 3 else 0
        n1 = int(sys.argv[4]) if len(sys.argv) > 4 else int(DUR * FPS)
        cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}',
               '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14',
               '-pix_fmt', 'yuv420p', out]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        with Pool(4) as pool:
            for k, b in enumerate(pool.imap(render_index, range(n0, n1), chunksize=6)):
                p.stdin.write(b)
                if k % 150 == 0:
                    print('frame', n0 + k, flush=True)
        p.stdin.close()
        p.wait()
        print('done', out)
