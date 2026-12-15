#!/usr/bin/env python3
"""Draw the Wilcoxson HQ navy icon. Uses only the Python standard library."""

import struct
import zlib
from pathlib import Path


def chunk(tag: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def write_png(path: Path, size: int, pixels: bytearray) -> None:
    raw = b"".join(b"\x00" + pixels[y * size * 4 : (y + 1) * size * 4] for y in range(size))
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def draw(size: int) -> bytearray:
    px = bytearray(size * size * 4)
    navy = (7, 20, 40, 255)
    blue = (37, 99, 235, 255)
    sky = (96, 165, 250, 255)
    white = (244, 248, 255, 255)

    def setp(x: int, y: int, color: tuple[int, int, int, int]) -> None:
        if 0 <= x < size and 0 <= y < size:
            i = (y * size + x) * 4
            px[i : i + 4] = bytes(color)

    for y in range(size):
        for x in range(size):
            setp(x, y, navy)

    def rect(x0: int, y0: int, x1: int, y1: int, color: tuple[int, int, int, int]) -> None:
        for y in range(y0, y1):
            for x in range(x0, x1):
                setp(x, y, color)

    # Keep the mark inside the maskable safe zone.
    house_top = int(size * 0.34)
    house_bot = int(size * 0.72)
    left = int(size * 0.30)
    right = int(size * 0.70)
    mid = size / 2
    roof_top = int(size * 0.22)
    for y in range(roof_top, house_top + 2):
        t = (y - roof_top) / max(1, (house_top - roof_top))
        x0 = int(mid - t * (mid - left + size * 0.04))
        x1 = int(mid + t * (right + size * 0.04 - mid))
        for x in range(x0, x1):
            setp(x, y, sky)
    rect(left, house_top, right, house_bot, blue)
    rect(int(size * 0.44), int(size * 0.52), int(size * 0.56), house_bot, white)
    wave_y = int(size * 0.8)
    for x in range(int(size * 0.22), int(size * 0.78)):
        y = int(wave_y + (size * 0.03) * __import__("math").sin(x / (size * 0.08)))
        for thickness in range(max(2, size // 48)):
            setp(x, y + thickness, sky)
    return px


def main() -> None:
    out = Path(__file__).resolve().parents[1] / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for size, name in ((32, "favicon-32.png"), (180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")):
        write_png(out / name, size, draw(size))
        print(name)


if __name__ == "__main__":
    main()
