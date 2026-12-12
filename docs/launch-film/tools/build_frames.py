"""Builds the storyboard reference frames (1280x720) and one contact sheet per board,
and writes ../05-storyboard.md from storyboard.py.

Run from this folder:  python3 build_frames.py
Needs Pillow. Uses the live screenshots in ../references/live and the logo renders in ../references/brand.
Frames are references for the motion team, not final art. Recreated app views say so on the frame.
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from storyboard import BOARDS, PANELS

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LIVE = os.path.join(ROOT, "references", "live")
BRAND = os.path.join(ROOT, "references", "brand")
OUT = os.path.join(ROOT, "frames")
W, H = 1280, 720

# Tokens from frontend/src/app/globals.css
BRAND_C = (81, 88, 220)       # #5158dc
INK = (43, 49, 144)            # #2b3190
FG2 = (74, 79, 106)            # #4a4f6a
MUTED = (102, 107, 130)        # #666b82
BORDER = (228, 230, 239)       # #e4e6ef
BG = (247, 248, 252)           # #f7f8fc
SOFT = (242, 243, 255)         # #f2f3ff
SUCCESS = (21, 128, 61)
WARNING = (180, 83, 9)
DANGER = (220, 38, 38)
INFO = (3, 105, 161)
UNAV = (138, 144, 166)
WHITE = (255, 255, 255)

FD = "/usr/share/fonts/opentype/inter/"


def font(size, weight="Regular", display=False):
    name = ("InterDisplay-" if display else "Inter-") + weight + ".otf"
    return ImageFont.truetype(FD + name, size)


def wash():
    """The landing wash: #fff to #f2f3ff to #eaf4fd, top to bottom."""
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    stops = [(0, (255, 255, 255)), (0.55, (242, 243, 255)), (1, (234, 244, 253))]
    for y in range(H):
        t = y / (H - 1)
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if a <= t <= b:
                u = (t - a) / (b - a)
                c = tuple(int(ca[i] + (cb[i] - ca[i]) * u) for i in range(3))
        d.line([(0, y), (W, y)], fill=c)
    return im


def tag(im, p, note=None):
    """Small corner tag with panel id and time, and an optional honesty note."""
    d = ImageDraw.Draw(im)
    label = f"{p['id']}  {fmt(p['start'])}"
    f = font(15, "Medium")
    w = d.textlength(label, font=f)
    d.rounded_rectangle([16, 16, 16 + w + 20, 44], 6, fill=(20, 27, 77))
    d.text((26, 21), label, font=f, fill=WHITE)
    if note:
        f2 = font(14, "Medium")
        w2 = d.textlength(note, font=f2)
        d.rounded_rectangle([W - w2 - 36, 16, W - 16, 44], 6, fill=(255, 247, 237), outline=WARNING)
        d.text((W - w2 - 26, 21), note, font=f2, fill=WARNING)
    return im


def fmt(s):
    m = int(s // 60)
    return f"{m}:{s - m * 60:04.1f}"


def crop_live(name, box):
    im = Image.open(os.path.join(LIVE, name)).convert("RGB")
    return im.crop(box).resize((W, H), Image.LANCZOS)


def logo(name, height):
    im = Image.open(os.path.join(BRAND, name)).convert("RGBA")
    r = height / im.height
    return im.resize((int(im.width * r), height), Image.LANCZOS)


def trails(im, x0, y0, x1, y1, n=3, curve=0.0):
    d = ImageDraw.Draw(im, "RGBA")
    for i in range(n):
        off = (i - 1) * 14
        pts = []
        for k in range(41):
            t = k / 40
            x = x0 + (x1 - x0) * t
            y = y0 + off + (y1 - y0) * t - curve * math.sin(t * math.pi / 2) * (1 + i * 0.15)
            pts.append((x, y))
        for k in range(len(pts) - 1):
            t = k / 40
            c = tuple(int(BRAND_C[j] + ((143, 201, 244)[j] - BRAND_C[j]) * t) for j in range(3))
            d.line([pts[k], pts[k + 1]], fill=c + (int(140 * (0.3 + t * 0.7)),), width=3)


def placeholder_body(im, cx, cy, s=1.0, pose="stand"):
    """Grey dashed outline where the raccoon body asset will go. Not a design."""
    d = ImageDraw.Draw(im, "RGBA")
    w, h = int(230 * s), int(120 * s)
    box = [cx - w // 2, cy - h // 2, cx + w // 2, cy + h // 2]
    for x in range(box[0], box[2], 14):
        d.line([(x, box[1]), (min(x + 7, box[2]), box[1])], fill=MUTED + (255,), width=2)
        d.line([(x, box[3]), (min(x + 7, box[2]), box[3])], fill=MUTED + (255,), width=2)
    for y in range(box[1], box[3], 14):
        d.line([(box[0], y), (box[0], min(y + 7, box[3]))], fill=MUTED + (255,), width=2)
        d.line([(box[2], y), (box[2], min(y + 7, box[3]))], fill=MUTED + (255,), width=2)
    head = logo("cupa-mark.png", int(110 * s))
    # show the mark's head region only as a style reference: crop the right side of the mark
    hr = head.crop((int(head.width * 0.5), int(head.height * 0.18), head.width, int(head.height * 0.62)))
    im.paste(hr, (box[2] - hr.width // 2, box[1] - hr.height // 2), hr)
    f = font(15, "Medium")
    txt = {"stand": "Raccoon body asset, standing", "run": "Raccoon body asset, running", "fast": "Raccoon body asset, full speed"}[pose]
    d.text((box[0] + 12, box[3] - 28), txt, font=f, fill=FG2)
    d.text((box[0] + 12, box[3] + 10), "Head style from the official mark. Body does not exist yet.", font=font(13), fill=MUTED)


def c_reveal(fraction):
    """Reveal the official mark through an angular mask that follows the C from its top right end."""
    mark = logo("cupa-mark.png", 420)
    m = Image.new("L", mark.size, 0)
    d = ImageDraw.Draw(m)
    start = -40  # degrees, PIL measures clockwise from 3 o'clock; the C's top end sits up and right
    d.pieslice([-200, -200, mark.width + 200, mark.height + 200], start - 360 * fraction, start, fill=255) if fraction < 1 else d.rectangle([0, 0, *mark.size], fill=255)
    out = Image.new("RGBA", mark.size, (0, 0, 0, 0))
    out.paste(mark, (0, 0), Image.composite(mark.split()[3], Image.new("L", mark.size, 0), m))
    return out


def ui_shell(title, active):
    """App shell recreated from frontend/src/lib/navigation.js. Reference only."""
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 240, H], fill=WHITE)
    d.line([(240, 0), (240, H)], fill=BORDER)
    mk = logo("cupa-mark.png", 26)
    im.paste(mk, (22, 22), mk)
    d.text((56, 24), "CUPA", font=font(17, "SemiBold", True), fill=BRAND_C)
    nav = [("", "Overview"), ("Intelligence", None), ("", "Wallets"), ("", "Portfolio"), ("", "Tokens and contracts"),
           ("Protection", None), ("", "Approval Guardian"), ("", "Safe Trade Engine"), ("", "Wallet Guardian"),
           ("Investigate", None), ("", "AI Security Investigator"), ("", "Threat Centre"), ("", None), ("", "Notifications"), ("", "Settings")]
    y = 78
    for group, item in nav:
        if item is None and group:
            d.text((22, y + 6), group, font=font(12, "Medium"), fill=MUTED)
            y += 28
            continue
        if item is None:
            y += 10
            continue
        if item == active:
            d.rounded_rectangle([12, y - 4, 228, y + 24], 6, fill=SOFT)
        d.text((24, y), item, font=font(14, "Medium" if item == active else "Regular"), fill=INK if item == active else FG2)
        y += 32
    d.text((272, 26), title, font=font(26, "SemiBold", True), fill=INK)
    return im, d


def card(d, box, title=None):
    d.rounded_rectangle(box, 10, fill=WHITE, outline=BORDER)
    if title:
        d.text((box[0] + 20, box[1] + 16), title, font=font(17, "SemiBold", True), fill=INK)


def dot(d, x, y, c):
    d.ellipse([x, y, x + 8, y + 8], fill=c)


def rows(d, x, y, w, items, gap=34):
    for label, value, tone in items:
        d.text((x, y), label, font=font(14), fill=FG2)
        if tone:
            dot(d, x + w - d.textlength(value, font=font(14, "Medium")) - 16, y + 6, tone)
        d.text((x + w - d.textlength(value, font=font(14, "Medium")), y), value, font=font(14, "Medium"), fill=INK)
        d.line([(x, y + gap - 10), (x + w, y + gap - 10)], fill=BORDER)
        y += gap
    return y


def draw(p):
    k = p["frame"]
    note = None
    if k in ("raccoon_still", "raccoon_run", "raccoon_fast"):
        im = wash()
        d = ImageDraw.Draw(im, "RGBA")
        d.line([(0, 520), (W, 520)], fill=(217, 220, 245, 255), width=2)
        if k == "raccoon_still":
            placeholder_body(im, 460, 420, 1.6, "stand")
        elif k == "raccoon_run":
            trails(im, 60, 500, 450, 500, 3, 0)
            placeholder_body(im, 640, 420, 1.6, "run")
        else:
            trails(im, 0, 500, 1100, 180, 3, 120)
            placeholder_body(im, 460, 410, 1.6, "fast")
            im = im.filter(ImageFilter.GaussianBlur(0.6))
        note = "Needs raccoon body asset"
    elif k == "c_forming":
        im = wash()
        for i, fr in enumerate((0.35, 0.7, 1.0)):
            c = c_reveal(fr).resize((300, 300), Image.LANCZOS)
            im.paste(c, (110 + i * 380, 170), c)
            ImageDraw.Draw(im).text((110 + i * 380 + 110, 490), f"{int(fr * 100)} percent", font=font(16, "Medium"), fill=FG2)
        ImageDraw.Draw(im).text((110, 560), "Official mark revealed through a mask that follows the C. The shape is never redrawn.", font=font(17), fill=FG2)
    elif k in ("mark",):
        im = Image.new("RGB", (W, H), WHITE)
        m = logo("cupa-mark.png", 420)
        im.paste(m, ((W - m.width) // 2, (H - m.height) // 2), m)
    elif k in ("lockup", "lockup_end"):
        im = Image.new("RGB", (W, H), WHITE)
        m = logo("cupa-lockup.png", 200)
        im.paste(m, ((W - m.width) // 2, (H - m.height) // 2 - (0 if k == "lockup" else 40)), m)
        if k == "lockup":
            d = ImageDraw.Draw(im, "RGBA")
            y = (H + m.height) // 2 + 18
            d.line([((W - m.width) // 2, y), ((W + m.width) // 2, y)], fill=BRAND_C + (140,), width=2)
    elif k == "end_card":
        im = Image.new("RGB", (W, H), WHITE)
        m = logo("cupa-lockup.png", 150)
        im.paste(m, ((W - m.width) // 2, 170), m)
        d = ImageDraw.Draw(im)
        for txt, y, f, c in (("SECURITY, WITH INTELLIGENCE.", 370, font(30, "SemiBold", True), INK),
                             ("Your assets. Your control. Smarter security.", 420, font(22), FG2),
                             ("usecupa.vercel.app", 540, ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 18), MUTED)):
            d.text(((W - d.textlength(txt, font=f)) / 2, y), txt, font=f, fill=c)
        note = "Type: Geist on the real film"
    elif k == "swipe":
        hero = crop_live("02-hero.jpg", (0, 0, 1389, 781))
        im = Image.new("RGB", (W, H), WHITE)
        lk = logo("cupa-lockup.png", 170)
        im.paste(lk, (60, (H - lk.height) // 2), lk)
        im.paste(hero, (int(W * 0.45), 0))
        d = ImageDraw.Draw(im, "RGBA")
        d.line([(int(W * 0.45), 0), (int(W * 0.45), H)], fill=BORDER + (255,), width=2)
        for i in range(10):
            d.line([(int(W * 0.45) - 6 - i * 6, 0), (int(W * 0.45) - 6 - i * 6, H)], fill=(255, 255, 255, 120 - i * 12), width=4)
    elif k == "mark_to_header":
        im = crop_live("02-hero.jpg", (0, 0, 1389, 781))
        d = ImageDraw.Draw(im, "RGBA")
        d.arc([140, 60, 760, 560], 200, 270, fill=BRAND_C + (180,), width=3)
        d.rounded_rectangle([108, 32, 230, 76], 6, outline=BRAND_C + (255,), width=3)
        d.text((240, 90), "Mark lands in the header logo slot", font=font(16, "Medium"), fill=BRAND_C)
    elif k == "hero_mid":
        im = crop_live("01-hero-mid-animation.jpg", (0, 0, 1389, 781))
    elif k == "hero":
        im = crop_live("02-hero.jpg", (0, 0, 1389, 781))
    elif k == "product_shot":
        im = crop_live("02-hero.jpg", (200, 455, 870, 832))
    elif k == "findings":
        im = crop_live("03-findings-networks.jpg", (190, 0, 830, 360))
    elif k == "networks":
        im = crop_live("03-findings-networks.jpg", (150, 250, 1240, 863))
    elif k == "scan":
        im = crop_live("04-scan.jpg", (0, 0, 1389, 781))
    elif k == "how":
        im = crop_live("05-how-it-works.jpg", (0, 0, 1389, 781))
    elif k == "tools":
        im = crop_live("06-nine-tools.jpg", (0, 0, 1389, 781))
    elif k == "safety":
        im = crop_live("07-safety-faq.jpg", (0, 0, 1389, 781))
    elif k == "faq":
        im = crop_live("08-faq-closing-band.jpg", (0, 0, 1389, 781))
    elif k == "closing_band":
        im = crop_live("10-footer-wordmark.jpg", (0, 0, 1389, 781))
        d = ImageDraw.Draw(im, "RGBA")
        d.rounded_rectangle([1093, 63, 1178, 98], 6, outline=(255, 255, 255, 255), width=3)
    elif k == "footer":
        im = crop_live("10-footer-wordmark.jpg", (0, 87, 1389, 868))
    elif k == "investigator":
        im = crop_live("02-hero.jpg", (812, 515, 1180, 722))
    elif k == "pullback":
        im = crop_live("10-footer-wordmark.jpg", (0, 0, 1389, 781))
        win, dd = ui_shell("Overview", "Overview")
        win = win.resize((520, 292), Image.LANCZOS)
        im.paste(win, ((W - 520) // 2, 330))
        d = ImageDraw.Draw(im, "RGBA")
        d.rectangle([(W - 520) // 2, 330, (W + 520) // 2, 622], outline=BORDER + (255,), width=2)
        note = "App window recreated from code"
    elif k == "app_signin":
        im = Image.new("RGB", (W, H), BG)
        d = ImageDraw.Draw(im)
        card(d, [440, 120, 840, 600])
        mk = logo("cupa-mark.png", 40)
        im.paste(mk, (620, 150), mk)
        d.text((640 - d.textlength("Sign in to CUPA", font=font(24, "SemiBold", True)) / 2, 205), "Sign in to CUPA", font=font(24, "SemiBold", True), fill=INK)
        d.text((640 - d.textlength("Welcome back to CUPA.", font=font(15)) / 2, 242), "Welcome back to CUPA.", font=font(15), fill=FG2)
        for i, b in enumerate(("Continue with Google", "Sign in with Solana wallet", "Sign in with EVM wallet")):
            y = 300 + i * 58
            d.rounded_rectangle([480, y, 800, y + 44], 8, fill=WHITE, outline=BORDER)
            d.text((640 - d.textlength(b, font=font(15, "Medium")) / 2, y + 12), b, font=font(15, "Medium"), fill=INK)
        d.rounded_rectangle([480, 358, 800, 402], 8, outline=BRAND_C, width=3)
        note = "Recreated from code. Capture the real page"
    elif k == "app_connect":
        im, d = ui_shell("Wallet Intelligence", "Wallets")
        card(d, [272, 90, 740, 330], "Wallet connection")
        d.text((292, 132), "Example wallet A  ·  Solana", font=font(14, "Medium"), fill=FG2)
        dot(d, 292, 172, SUCCESS)
        d.text((308, 166), "Connected with a Solana wallet", font=font(15, "Medium"), fill=INK)
        d.text((292, 200), "Step: Sign the message in your wallet", font=font(14), fill=MUTED)
        d.rounded_rectangle([292, 260, 400, 296], 8, outline=BORDER, fill=WHITE)
        d.text((308, 268), "Disconnect", font=font(14, "Medium"), fill=INK)
        card(d, [760, 90, 1250, 330], "Wallet connection")
        d.text((780, 132), "Example wallet B  ·  Solana", font=font(14, "Medium"), fill=FG2)
        dot(d, 780, 172, UNAV)
        d.text((796, 166), "Watch-only. CUPA can read this wallet but", font=font(15, "Medium"), fill=INK)
        d.text((796, 190), "cannot prepare protective actions for it.", font=font(15, "Medium"), fill=INK)
        d.rounded_rectangle([780, 260, 1010, 296], 8, fill=BRAND_C)
        d.text((796, 268), "Connect with Solana wallet", font=font(14, "Medium"), fill=WHITE)
        note = "Recreated from code. Example data"
    elif k == "app_overview":
        im, d = ui_shell("Overview", "Overview")
        titles = ["Needs attention", "Portfolio value", "Network coverage", "Approval Guardian", "AI Security Investigator"]
        for i, t in enumerate(titles[:3]):
            card(d, [272 + i * 330, 90, 586 + i * 330, 330], t)
            d.text((292 + i * 330, 290), "Example", font=font(13), fill=MUTED)
        card(d, [272, 350, 751, 600], titles[3])
        card(d, [771, 350, 1250, 600], titles[4])
        d.text((292, 395), "Flagged by completed approval checks.", font=font(14), fill=FG2)
        d.text((791, 395), "No investigations yet. Ask a security question", font=font(14), fill=FG2)
        d.text((791, 417), "in the AI Security Investigator.", font=font(14), fill=FG2)
        d.text((292, 132), "Delegate on your USDC account", font=font(14, "Medium"), fill=INK)
        dot(d, 292, 160, WARNING)
        d.text((308, 154), "Potential risk", font=font(13), fill=FG2)
        note = "Recreated from code. Example data"
    elif k == "app_security":
        im = crop_live("02-hero.jpg", (200, 520, 810, 863))
        d = ImageDraw.Draw(im, "RGBA")
        d.rounded_rectangle([0, H - 70, W, H], 0, fill=(255, 255, 255, 235))
        d.text((40, H - 52), "Checks that could not run.  These are not counted as clean.", font=font(22, "Medium"), fill=INK)
        note = "Landing example. Capture the real wallet page"
    elif k == "app_monitoring":
        im, d = ui_shell("Example wallet", "Wallets")
        card(d, [272, 90, 1250, 600], "Monitoring")
        y = rows(d, 292, 140, 940, [("Coverage", "Solana Mainnet", None), ("Last successful check", "Example time", SUCCESS),
                                     ("Next check", "Example time", None), ("Failed checks in a row", "0", None)], 44)
        d.text((292, y + 14), "Observed activity", font=font(16, "SemiBold", True), fill=INK)
        d.text((292, y + 42), "New activity seen by monitoring, newest first. Shown as the data provider reported it.", font=font(14), fill=FG2)
        d.line([(272, 186), (1250, 186)], fill=BRAND_C, width=2)
        note = "Recreated from code. Example data"
    elif k == "app_threats":
        im, d = ui_shell("Threat Centre", "Threat Centre")
        card(d, [272, 90, 1250, 520])
        items = [("Token with a permanent delegate", "High · Confirmed finding", DANGER),
                 ("Delegate on your USDC account", "Medium · Potential risk", WARNING),
                 ("One held token not checked", "Unavailable check", UNAV)]
        for i, (t, s, c) in enumerate(items):
            y = 120 + i * 120
            dot(d, 296, y + 8, c)
            d.text((314, y), t, font=font(17, "Medium"), fill=INK)
            d.text((314, y + 30), s + "  ·  Example wallet", font=font(14), fill=FG2)
            d.rounded_rectangle([1110, y - 2, 1226, y + 34], 8, outline=BORDER, fill=WHITE)
            d.text((1126, y + 6), "Open wallet", font=font(14, "Medium"), fill=INK)
        note = "Recreated from code. Example data"
    elif k == "app_guardian":
        im, d = ui_shell("Approval Guardian", "Approval Guardian")
        card(d, [272, 90, 1250, 300])
        d.text((296, 114), "Example wallet  ·  Solana Mainnet", font=font(14, "Medium"), fill=FG2)
        d.text((296, 160), "Delegate on your USDC account", font=font(18, "Medium"), fill=INK)
        dot(d, 296, 200, WARNING)
        d.text((312, 194), "Active on-chain", font=font(14), fill=FG2)
        d.rounded_rectangle([1130, 160, 1226, 198], 8, fill=BRAND_C)
        d.text((1150, 169), "Revoke", font=font(15, "Medium"), fill=WHITE)
        note = "Recreated from code. Example data"
    elif k == "app_review":
        im, d = ui_shell("Approval Guardian", "Approval Guardian")
        card(d, [272, 90, 1250, 640])
        dot(d, 296, 120, INFO)
        d.text((312, 113), "Prepared, not sent", font=font(15, "Medium"), fill=INFO)
        rows(d, 296, 150, 930, [("Network", "Solana Mainnet (example)", None), ("Program", "Token Program", None), ("Instruction", "Revoke", None),
                                ("Token account", "Example address", None), ("Mint", "Example USDC mint", None), ("Delegate removed", "Example address", None),
                                ("Delegated now", "Example amount, read at slot", None), ("SOL sent", "0", None), ("Estimated fee", "Shown by your wallet", None)], 44)
        note = "Recreated from code. Example values"
    elif k == "app_confirm":
        im, d = ui_shell("Approval Guardian", "Approval Guardian")
        card(d, [272, 200, 1250, 470])
        d.rectangle([296, 236, 314, 254], outline=BRAND_C, width=2)
        d.line([(299, 245), (304, 250), (312, 239)], fill=BRAND_C, width=3)
        d.text((330, 234), "I checked the program, token account and delegate above. I want to", font=font(16), fill=INK)
        d.text((330, 258), "revoke this delegate and pay the network fee.", font=font(16), fill=INK)
        d.rounded_rectangle([296, 320, 470, 362], 8, fill=BRAND_C)
        d.text((316, 330), "Open in my wallet", font=font(15, "Medium"), fill=WHITE)
        d.rounded_rectangle([486, 320, 576, 362], 8, outline=BORDER, fill=WHITE)
        d.text((504, 330), "Cancel", font=font(15, "Medium"), fill=INK)
        note = "Recreated from code"
    elif k == "wallet_sign":
        im, d = ui_shell("Approval Guardian", "Approval Guardian")
        im = im.filter(ImageFilter.GaussianBlur(2))
        d = ImageDraw.Draw(im, "RGBA")
        d.rectangle([0, 0, W, H], fill=(20, 27, 77, 70))
        d.rounded_rectangle([450, 150, 830, 640], 18, fill=WHITE)
        d.text((480, 180), "Your wallet", font=font(20, "SemiBold", True), fill=(20, 27, 77))
        d.text((480, 222), "Approve transaction", font=font(15), fill=FG2)
        rows(d, 480, 280, 320, [("Instruction", "Revoke", None), ("Network fee", "Shown here", None)], 44)
        d.rounded_rectangle([480, 570, 630, 614], 10, outline=BORDER, fill=WHITE)
        d.text((520, 581), "Reject", font=font(15, "Medium"), fill=(20, 27, 77))
        d.rounded_rectangle([650, 570, 800, 614], 10, fill=(20, 27, 77))
        d.text((684, 581), "Approve", font=font(15, "Medium"), fill=WHITE)
        f = font(22, "Medium")
        t = "It never holds your keys or signs for you."
        d.text(((W - d.textlength(t, font=f)) / 2, 670), t, font=f, fill=WHITE)
        note = "Generic wallet, no brand"
    elif k == "app_verified":
        im, d = ui_shell("Approval Guardian", "Approval Guardian")
        card(d, [272, 90, 1250, 420], "Action history")
        for i, (s, c) in enumerate((("Prepared, not sent", INFO), ("Waiting for your wallet", INFO), ("Sent from your wallet", INFO),
                                     ("Checking on-chain", INFO), ("Revoked, verified on-chain", SUCCESS))):
            y = 140 + i * 52
            dot(d, 296, y + 7, c)
            d.text((314, y), f"Example time  ·  {s}  ·  {'by you' if i in (2,) else 'by CUPA'}", font=font(15, "Medium" if i == 4 else "Regular"), fill=INK if i == 4 else FG2)
        note = "Recreated from code. Example data"
    else:
        raise ValueError(k)
    return tag(im, p, note)


def contact_sheet(board, items):
    cols = 3
    tw, th = 400, 225
    rows_n = math.ceil(len(items) / cols)
    sheet = Image.new("RGB", (cols * (tw + 24) + 24, 70 + rows_n * (th + 70)), WHITE)
    d = ImageDraw.Draw(sheet)
    d.text((24, 22), f"Board {board}. {BOARDS[board]}", font=font(24, "SemiBold", True), fill=INK)
    for i, (p, im) in enumerate(items):
        x = 24 + (i % cols) * (tw + 24)
        y = 70 + (i // cols) * (th + 70)
        sheet.paste(im.resize((tw, th), Image.LANCZOS), (x, y))
        d.rectangle([x, y, x + tw, y + th], outline=BORDER)
        d.text((x, y + th + 8), f"{p['id']}  {fmt(p['start'])} to {fmt(p['end'])}", font=font(14, "SemiBold"), fill=INK)
        cap = p["text"] if p["text"] not in ("None.", "None new.") else p["scene"]
        d.text((x, y + th + 30), cap[:58] + ("..." if len(cap) > 58 else ""), font=font(12), fill=FG2)
    return sheet


def storyboard_md():
    out = ["# 05. Numbered storyboard", "",
           "Generated from `tools/storyboard.py`. Edit the data there and run `python3 tools/build_frames.py`, or edit this file by hand.",
           "", "16:9, 1280x720 reference frames in `frames/`. Board contact sheets: `frames/board-A.png` to `frames/board-G.png`.",
           "", f"Running time: {fmt(PANELS[-1]['end'])} ({len(PANELS)} panels). A 75 second cut is in 04-video-narrative.md.", ""]
    board = None
    for p in PANELS:
        b = p["id"][0]
        if b != board:
            board = b
            span = [q for q in PANELS if q["id"][0] == b]
            out += ["", f"## Board {b}. {BOARDS[b]} ({fmt(span[0]['start'])} to {fmt(span[-1]['end'])})", "",
                    f"![Board {b}](frames/board-{b}.png)", ""]
        out += [f"### {p['id']}. {fmt(p['start'])} to {fmt(p['end'])} ({p['end'] - p['start']:.1f}s)", "",
                f"![{p['id']}](frames/{p['id']}.jpg)", "",
                f"- **Visual reference:** {p['ref']}",
                f"- **Scene:** {p['scene']}",
                f"- **Character:** {p['character']}",
                f"- **Camera:** {p['camera']}",
                f"- **Interface:** {p['interface']}",
                f"- **On-screen text:** {p['text']}",
                f"- **Sound effects:** {p['sfx']}",
                f"- **Music:** {p['music']}",
                f"- **Transition out:** {p['transition']}", ""]
    return "\n".join(out)


def main():
    os.makedirs(OUT, exist_ok=True)
    by_board = {}
    for p in PANELS:
        im = draw(p).convert("RGB")
        im.save(os.path.join(OUT, f"{p['id']}.jpg"), quality=86)
        by_board.setdefault(p["id"][0], []).append((p, im))
    for b, items in by_board.items():
        contact_sheet(b, items).save(os.path.join(OUT, f"board-{b}.png"), optimize=True)
    # timing sanity: panels must be back to back
    for a, b in zip(PANELS, PANELS[1:]):
        assert abs(a["end"] - b["start"]) < 1e-6, (a["id"], b["id"])
    with open(os.path.join(ROOT, "05-storyboard.md"), "w") as f:
        f.write(storyboard_md())
    print(f"{len(PANELS)} frames, {len(by_board)} boards, runtime {fmt(PANELS[-1]['end'])}")


if __name__ == "__main__":
    main()
