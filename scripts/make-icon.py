"""Generate the Windows icon for the packaged desktop build.

Run: python scripts/make-icon.py

Produces `build/icon.png` (512 px, used by the window/taskbar) and
`build/icon.ico` (16-256 px, used by electron-builder for the exe and shortcuts).

The mark stays legible at 16 px: a navy tile with a white "passage" card and an
amber highlight line, which is the one visual the app is built around.
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
SIZE = 1024
NAVY_TOP = (23, 65, 111)
NAVY_BOTTOM = (11, 31, 56)
PAPER = (255, 255, 255)
INK = (18, 32, 47)
AMBER = (240, 180, 41)


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def build() -> Image.Image:
    # Vertical navy gradient.
    gradient = Image.new("RGB", (SIZE, SIZE))
    draw = ImageDraw.Draw(gradient)
    for y in range(SIZE):
        t = y / (SIZE - 1)
        draw.line(
            [(0, y), (SIZE, y)],
            fill=tuple(round(NAVY_TOP[i] + (NAVY_BOTTOM[i] - NAVY_TOP[i]) * t) for i in range(3)),
        )

    # Soft sweep, so the tile does not read as a flat rectangle on a dark taskbar.
    sweep = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(sweep).ellipse((-SIZE * 0.25, -SIZE * 0.45, SIZE * 0.9, SIZE * 0.55), fill=46)
    gradient = Image.composite(Image.new("RGB", (SIZE, SIZE), (43, 131, 207)), gradient, sweep)

    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(gradient, (0, 0), rounded_mask(SIZE, radius=round(SIZE * 0.2)))

    draw = ImageDraw.Draw(canvas)
    pad = round(SIZE * 0.17)
    card_top = round(SIZE * 0.21)
    card_bottom = SIZE - round(SIZE * 0.19)
    card = (pad, card_top, SIZE - pad, card_bottom)
    draw.rounded_rectangle(card, radius=round(SIZE * 0.045), fill=PAPER)

    line_height = round(SIZE * 0.045)
    gap = round(SIZE * 0.052)
    left = pad + round(SIZE * 0.075)
    right = SIZE - pad - round(SIZE * 0.075)
    y = card_top + round(SIZE * 0.105)
    for index in range(4):
        width = right if index != 3 else right - round(SIZE * 0.13)
        colour = AMBER if index == 1 else INK
        # The amber line is the highlight: slightly taller, so it reads at 16 px.
        height = line_height + (round(SIZE * 0.012) if index == 1 else 0)
        draw.rounded_rectangle((left, y, width, y + height), radius=height // 2, fill=colour)
        y += gap + line_height

    return canvas


def main() -> None:
    BUILD.mkdir(parents=True, exist_ok=True)
    master = build()

    png = master.resize((512, 512), Image.LANCZOS)
    png.save(BUILD / "icon.png")

    ico_base = master.resize((256, 256), Image.LANCZOS)
    ico_base.save(
        BUILD / "icon.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"wrote {BUILD / 'icon.png'} and {BUILD / 'icon.ico'}")


if __name__ == "__main__":
    main()
