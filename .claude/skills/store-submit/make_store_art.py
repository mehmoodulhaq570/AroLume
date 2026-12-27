"""Store logos and screenshots for AroLume. Args: video, icon folder, output folder."""
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

video, icons, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)


def frame(t: float, dest: Path) -> Path:
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", str(video), "-frames:v", "1", str(dest)], check=True)
    return dest


# Screenshots: full-HD frames of the real app from the video.
for i, t in enumerate([5.5, 7.5, 10.5, 14.5], 1):
    frame(t, out / f"screenshot-{i}.png")

# Background: the video's dark purple/orange glow, blurred so no text shows.
bg_src = Image.open(frame(0.0, icons / "bg.png")).convert("RGB").filter(ImageFilter.GaussianBlur(80))
icon = Image.open(icons / "1600x1600.png").convert("RGBA")


def canvas(w: int, h: int) -> Image.Image:
    scale = max(w / bg_src.width, h / bg_src.height)
    bg = bg_src.resize((round(bg_src.width * scale), round(bg_src.height * scale)), Image.LANCZOS)
    left, top = (bg.width - w) // 2, (bg.height - h) // 2
    return bg.crop((left, top, left + w, top + h))


def paste_icon(img: Image.Image, size: int, cy: int) -> None:
    ic = icon.resize((size, size), Image.LANCZOS)
    img.paste(ic, ((img.width - size) // 2, cy - size // 2), ic)


def text(img: Image.Image, s: str, font: str, size: int, cy: int, fill) -> None:
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(font, size)
    w = d.textlength(s, font=f)
    d.text(((img.width - w) / 2, cy), s, font=f, fill=fill, anchor="lm")


BOLD, REG = "C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/segoeui.ttf"

# 1:1 box art
for n in (2160, 1080):
    img = canvas(n, n)
    paste_icon(img, int(n * 0.62), n // 2)
    img.save(out / f"box-art-{n}.png")

# 9:16 poster art
for w, h in ((1440, 2160), (720, 1080)):
    img = canvas(w, h)
    paste_icon(img, int(w * 0.55), int(h * 0.40))
    text(img, "AroLume", BOLD, int(w * 0.13), int(h * 0.64), (255, 255, 255))
    text(img, "A light Windows app for Claude Code", REG, int(w * 0.045), int(h * 0.71), (200, 200, 215))
    img.save(out / f"poster-art-{w}x{h}.png")

# App tile icons (transparent, straight from the brand icon)
for n in (300, 150):
    Image.open(icons / f"{n}x{n}.png").save(out / f"app-tile-{n}.png")

for p in sorted(out.glob("*.png")):
    with Image.open(p) as im:
        assert im.size[0] > 0
        print(p.name, im.size)
