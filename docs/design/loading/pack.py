# 描いた PNG を切り抜いて WebP にする。使い方: pack.py <PNG のフォルダ> <書き出すフォルダ>（draw.mjs から呼ぶ）
import sys
from pathlib import Path
from PIL import Image

source, target = Path(sys.argv[1]), Path(sys.argv[2])


def load(name):
    return Image.open(source / f"{name}.png").convert("RGBA")


def save(name, image, **options):
    path = target / f"{name}.webp"
    image.save(path, format="WEBP", method=6, **options)
    print(f"{name}.webp {image.width}x{image.height} {path.stat().st_size} バイト")


# 灯りの絵を、色 4 つと濃さ 3 段にそろえて小さくする。
TONES = [tuple(bytes.fromhex(code)) for code in ("e89c4a", "f2c14e", "ffd98a", "ffe9b8")]


def tidy(pixel):
    *color, alpha = pixel
    if alpha < 24:
        return (0, 0, 0, 0)
    tone = min(TONES, key=lambda each: sum((p - q) ** 2 for p, q in zip(each, color)))
    return (*tone, 0 if alpha < 40 else 90 if alpha < 90 else 160 if alpha < 170 else 255)


if (source / "near-base.png").exists():
    save("near", load("near-base"), quality=32, alpha_quality=20)
    save("far", load("far-base"), quality=40, alpha_quality=20)
    lamps = load("lit-lamps")
    lamps.putdata([tidy(pixel) for pixel in lamps.getdata()])
    save("lamps", lamps.crop((45, 30, 848 - 30, 282)), lossless=True, quality=100)
    wake = load("wake")
    save("wake", wake.crop(wake.getbbox()), lossless=True, quality=100)
ship = load("ship")
save("ship", ship.crop(ship.getbbox()), quality=56, alpha_quality=50)
