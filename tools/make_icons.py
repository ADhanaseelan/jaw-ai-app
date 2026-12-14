"""Regenerates launcher icons, splash screens and Play Store graphics. Needs Pillow."""
import glob
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android/app/src/main/res")
NAVY, AMBER, ROCK = (36, 52, 71, 255), (242, 169, 59, 255), (201, 206, 211, 255)


def mark(size, scale=1.0, background=NAVY):
    """Jaw-crusher mark on a square, drawn 4x large and downsampled."""
    s = 1024
    im = Image.new("RGBA", (s, s), background)
    d = ImageDraw.Draw(im)

    def pts(points):
        return [(s / 2 + (x - 512) * scale, s / 2 + (y - 512) * scale) for x, y in points]

    d.polygon(pts([(170, 200), (340, 200), (480, 824), (310, 824)]), fill=AMBER)
    d.polygon(pts([(854, 200), (684, 200), (544, 824), (714, 824)]), fill=AMBER)
    d.polygon(pts([(410, 280), (540, 230), (640, 320), (600, 430), (450, 440)]), fill=ROCK)
    d.polygon(pts([(470, 510), (550, 490), (585, 570), (520, 620), (460, 580)]), fill=ROCK)
    return im.resize((size, size), Image.LANCZOS)


def save_like(pattern, make):
    for path in glob.glob(os.path.join(RES, pattern)):
        make(Image.open(path).size).save(path)


save_like("mipmap-*/ic_launcher.png", lambda s: mark(s[0]))
save_like("mipmap-*/ic_launcher_round.png", lambda s: mark(s[0], 0.85))
save_like("mipmap-*/ic_launcher_foreground.png", lambda s: mark(s[0], 0.62, (0, 0, 0, 0)))


def splash(size):
    im = Image.new("RGBA", size, NAVY)
    side = min(size) // 3
    im.alpha_composite(mark(side), ((size[0] - side) // 2, (size[1] - side) // 2))
    return im


save_like("drawable*/splash.png", splash)

with open(os.path.join(RES, "values/ic_launcher_background.xml"), "w") as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
            '    <color name="ic_launcher_background">#243447</color>\n</resources>\n')

store = os.path.join(ROOT, "store")
os.makedirs(store, exist_ok=True)
mark(512).save(os.path.join(store, "play-icon-512.png"))

feature = Image.new("RGBA", (1024, 500), NAVY)
feature.alpha_composite(mark(380), (60, 60))
draw = ImageDraw.Draw(feature)
draw.text((490, 150), "Jaw AI", font=ImageFont.load_default(size=130), fill="white")
draw.text((495, 310), "Jaw crusher monitoring", font=ImageFont.load_default(size=40), fill=ROCK)
feature.convert("RGB").save(os.path.join(store, "feature-graphic-1024x500.png"))
