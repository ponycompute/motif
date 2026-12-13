"""Writes the PNG fixtures in this directory with Pillow and ImageMagick.

Run from this directory: python3 make.py
It also writes expected.json: every file's pixels as Pillow reads them, which
src/png/decode.test.ts compares with what Motif's decoder reads.
"""

import glob
import json
import struct
import subprocess
import zlib

from PIL import Image

W, H = 9, 5


def red(x, y):
    return (x * 29 + y * 53) % 256


def green(x, y):
    return (x * 97 + 31) % 256


def blue(x, y):
    return (y * 61 + x * 7) % 256


def alpha(x, y):
    return (0, 128, 255)[(x + y) % 3]


def image(mode, pixel):
    result = Image.new(mode, (W, H))
    result.putdata([pixel(x, y) for y in range(H) for x in range(W)])
    return result


def magick(source, target, *arguments):
    subprocess.run(
        ["magick", source, *arguments, "-define", "png:exclude-chunks=date,time", target],
        check=True,
    )


rgba = image("RGBA", lambda x, y: (red(x, y), green(x, y), blue(x, y), alpha(x, y)))
rgba.save("rgba8.png")
image("RGB", lambda x, y: (red(x, y), green(x, y), blue(x, y))).save("rgb8.png")
image("L", green).save("gray8.png")
image("LA", lambda x, y: (green(x, y), alpha(x, y))).save("gray-alpha8.png")

# Indexed: colour i is (i * 40, 255 - i * 30, i * 17); colours 0 and 3 are see-through.
for bits, colors in ((8, 7), (4, 7), (2, 4), (1, 2)):
    indexed = image("P", lambda x, y: (x + y * 2) % colors)
    palette = []
    for index in range(colors):
        palette += [index * 40, 255 - index * 30, index * 17]
    indexed.putpalette(palette)
    transparency = bytes([0, 255, 255, 128][:colors])
    indexed.save(f"palette{bits}.png", bits=bits, transparency=transparency)

# Grey below 8 bits: every value is an exact step of the depth, so nothing is rounded.
for bits in (4, 2, 1):
    step = 255 // ((1 << bits) - 1)
    source = image("L", lambda x, y: ((x + y * 3) % (1 << bits)) * step)
    source.save("temporary.png")
    magick(
        "temporary.png",
        f"gray{bits}.png",
        "-depth", str(bits),
        "-define", "png:color-type=0",
        "-define", f"png:bit-depth={bits}",
    )

# One colour named as transparent: grey 31 (x = 0) and the RGB of pixel (2, 1).
image("L", green).save("gray-key.png", transparency=green(0, 0))
image("RGB", lambda x, y: (red(x, y), green(x, y), blue(x, y))).save(
    "rgb-key.png", transparency=(red(2, 1), green(2, 1), blue(2, 1))
)

# 16 bits: one that is 8 bits repeated (nothing lost), one with real 16-bit values.
magick(
    "rgba8.png",
    "rgba16.png",
    "-depth", "16",
    "-define", "png:color-type=6",
    "-define", "png:bit-depth=16",
)
gray16 = Image.new("I;16", (W, H))
gray16.putdata([(x * 7001 + y * 12007) % 65536 for y in range(H) for x in range(W)])
gray16.save("gray16.png")

# Interlaced, and each fixed scanline filter (the ones digit of -quality picks the filter).
magick("rgba8.png", "interlaced-rgba8.png", "-interlace", "PNG", "-define", "png:color-type=6")
magick(
    "palette4.png",
    "interlaced-palette4.png",
    "-interlace", "PNG",
    "-define", "png:preserve-colormap=true",
    "-define", "png:color-type=3",
    "-define", "png:bit-depth=4",
)


def chunk(kind, body):
    return (
        struct.pack(">I", len(body))
        + kind
        + body
        + struct.pack(">I", zlib.crc32(kind + body))
    )


def filtered(pixels, number):
    """RGBA rows with one scanline filter applied to every row, as the PNG spec defines it."""
    stride, bpp, out, previous = W * 4, 4, b"", bytes(W * 4)
    for y in range(H):
        row = pixels[y * stride : (y + 1) * stride]
        line = bytearray([number])
        for index, value in enumerate(row):
            left = row[index - bpp] if index >= bpp else 0
            up = previous[index]
            up_left = previous[index - bpp] if index >= bpp else 0
            if number == 1:
                predicted = left
            elif number == 2:
                predicted = up
            elif number == 3:
                predicted = (left + up) // 2
            else:
                estimate = left + up - up_left
                distances = [abs(estimate - left), abs(estimate - up), abs(estimate - up_left)]
                predicted = (left, up, up_left)[distances.index(min(distances))]
            line.append((value - predicted) % 256)
        out += bytes(line)
        previous = row
    return out


# ImageMagick and Pillow choose filters themselves, so these are written by hand and then
# read back with Pillow to prove they are valid.
for number, name in ((1, "sub"), (2, "up"), (3, "average"), (4, "paeth")):
    path = f"filter-{name}.png"
    with open(path, "wb") as file:
        file.write(
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(filtered(rgba.tobytes(), number)))
            + chunk(b"IEND", b"")
        )
    assert Image.open(path).tobytes() == rgba.tobytes(), path

# Animated: the still image is rgba8, the second frame is blank.
rgba.save(
    "animated.png",
    save_all=True,
    append_images=[Image.new("RGBA", (W, H))],
    duration=100,
)

subprocess.run(["rm", "temporary.png"], check=True)


def expected_rgba(path):
    opened = Image.open(path)
    if opened.mode == "I;16":
        # Pillow keeps all 16 bits; Motif keeps the upper 8.
        raw = opened.tobytes()
        values = struct.unpack(f"<{len(raw) // 2}H", raw)
        return bytes(channel for value in values for channel in (value >> 8,) * 3 + (255,))
    return opened.convert("RGBA").tobytes()


with open("expected.json", "w") as file:
    json.dump(
        {path: expected_rgba(path).hex() for path in sorted(glob.glob("*.png"))},
        file,
        indent=2,
    )
    file.write("\n")


def describe(path):
    data = open(path, "rb").read()
    offset, chunks, idat = 8, [], b""
    while offset < len(data):
        length, kind = struct.unpack(">I4s", data[offset : offset + 8])
        chunks.append(kind.decode())
        if kind == b"IHDR":
            width, height, depth, color, _, _, interlace = struct.unpack(
                ">IIBBBBB", data[offset + 8 : offset + 21]
            )
        if kind == b"IDAT":
            idat += data[offset + 8 : offset + 8 + length]
        offset += 12 + length
    raw = zlib.decompress(idat)
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color]
    stride = (width * channels * depth + 7) // 8 + 1
    filters = (
        sorted({raw[row * stride] for row in range(height)}) if not interlace else "-"
    )
    print(
        f"{path:26} {width}x{height} depth {depth:2} type {color} interlace {interlace} "
        f"filters {filters} {'acTL' if 'acTL' in chunks else ''}"
    )


for path in sorted(glob.glob("*.png")):
    describe(path)
