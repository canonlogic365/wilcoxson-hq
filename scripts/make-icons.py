#!/usr/bin/env python3
"""Draw the Wilcoxson HQ porch icon. Uses only the Python standard library."""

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
    night = (36, 23, 56, 255)
    coral = (226, 75, 59, 255)
    cream = (255, 246, 232, 255)
    gold = (255, 198, 87, 255)
    door = (120, 42, 48, 255)

    def setp(x: int, y: int, color: tuple[int, int, int, int]) -> None:
        if 0 <= x < size and 0 <= y < size:
            i = (y * size + x) * 4
            px[i : i + 4] = bytes(color)

    for y in range(size):
        for x in range(size):
            setp(x, y, night)

    def rect(x0: int, y0: int, x1: int, y1: int, color: tuple[int, int, int, int]) -> None:
        for y in range(y0, y1):
            for x in range(x0, x1):
                setp(x, y, color)

    def circle(cx: float, cy: float, r: float, color: tuple[int, int, int, int]) -> None:
        r2 = r * r
        for y in range(int(cy - r) - 1, int(cy + r) + 2):
            for x in range(int(cx - r) - 1, int(cx + r) + 2):
                if (x - cx) ** 2 + (y - cy) ** 2 <= r2:
                    setp(x, y, color)

    circle(size * 0.73, size * 0.28, size * 0.075, gold)
    roof_top = int(size * 0.30)
    roof_bot = int(size * 0.50)
    left = size * 0.16
    right = size * 0.84
    mid = size / 2
    for y in range(roof_top, roof_bot):
        t = (y - roof_top) / max(1, (roof_bot - roof_top))
        x0 = int(mid - t * (mid - left))
        x1 = int(mid + t * (right - mid))
        for x in range(x0, x1):
            setp(x, y, coral)
    rect(int(size * 0.24), int(size * 0.48), int(size * 0.76), int(size * 0.80), cream)
    rect(int(size * 0.30), int(size * 0.56), int(size * 0.42), int(size * 0.68), gold)
    rect(int(size * 0.58), int(size * 0.56), int(size * 0.70), int(size * 0.68), gold)
    rect(int(size * 0.46), int(size * 0.60), int(size * 0.56), int(size * 0.80), door)
    circle(size * 0.50, size * 0.42, size * 0.018, gold)
    return px


def main() -> None:
    out = Path(__file__).resolve().parents[1] / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for size, name in ((32, "favicon-32.png"), (180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")):
        write_png(out / name, size, draw(size))
        print(name)


if __name__ == "__main__":
    main()
