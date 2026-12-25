# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "scipy", "svgelements"]
# ///
"""Rechnet die Körper der Bot-Figuren als kleine 3D-Bilder nach `public/figures/`.

Nur nötig, wenn sich Formen oder Licht ändern: `uv run scripts/render_figures.py` in `apps/web`.

Die Bilder enthalten keine Farbe, sondern je Bildpunkt drei Anteile: Rot sagt, wie viel von der
Grundfarbe zu sehen ist, Grün wie viel von ihrem hellen Ton, Blau wie viel weiße Spiegelung. Der Rest
ist der dunkle Ton. `components/Creature.tsx` mischt daraus die Farbe des Bots. So reicht ein Bild je
Form für jede Farbe.
"""

from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from svgelements import Path as SvgPath

SIZE = 384
# Doppelt so groß rechnen und verkleinern ergibt glatte Kanten.
GRID = SIZE * 2
OUTPUT = Path(__file__).parent.parent / "public" / "figures"

# Umrisse in einem Feld von 100 × 100. Die Namen stehen auch in `lib/creature.ts`.
SHAPES = {
    "ball": "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z",
    "cushion": "M50 8C85 8 92 15 92 50S85 92 50 92 8 85 8 50 15 8 50 8Z",
    "mountain": "M50 7C62 7 69 17 77 33C87 53 97 66 93 79C89 92 70 92 50 92S11 92 7 79C3 66 13 53 23 33"
    "C31 17 38 7 50 7Z",
    "egg": "M62 9C86 13 98 34 94 56C90 80 67 93 44 91C19 89 3 71 7 50C11 27 36 5 62 9Z",
    "clover": "M50 14.6A25 25 0 0 1 85.4 50A25 25 0 0 1 50 85.4A25 25 0 0 1 14.6 50A25 25 0 0 1 50 14.6Z",
    "bell": "M50 7C77 7 91 27 91 53V79C91 89 85 92 76 92H24C15 92 9 89 9 79V53C9 27 23 7 50 7Z",
}


def silhouette(path: str) -> np.ndarray:
    """Return how much of each pixel the outline covers, with slightly rounded corners."""
    outline = SvgPath(path)
    points = [outline.point(t) for t in np.linspace(0, 1, 1500)]
    image = Image.new("L", (GRID, GRID))
    ImageDraw.Draw(image).polygon([(p.x * GRID / 100, p.y * GRID / 100) for p in points], fill=255)
    soft = gaussian_filter(np.asarray(image) / 255, GRID / 90)
    return np.clip((soft - 0.5) * 24 + 0.5, 0, 1)


def inflate(inside: np.ndarray) -> np.ndarray:
    """Blow the outline up like a balloon; a circle becomes exactly half a sphere."""
    index = np.full(inside.shape, -1)
    index[inside] = np.arange(inside.sum())
    rows, columns = np.nonzero(inside)
    own = index[rows, columns]
    parts = [(own, own, np.full(own.size, 4.0))]
    for down, right in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        other = index[rows + down, columns + right]
        known = other >= 0
        parts.append((own[known], other[known], np.full(known.sum(), -1.0)))
    row, column, value = (np.concatenate(items) for items in zip(*parts, strict=True))
    matrix = coo_matrix((value, (row, column))).tocsc()
    height = np.zeros(inside.shape)
    height[inside] = 2 * np.sqrt(np.maximum(spsolve(matrix, np.ones(own.size)), 0))
    return height


def smoothstep(low: float, high: float, value: np.ndarray) -> np.ndarray:
    """Fade from 0 at `low` to 1 at `high`."""
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def softbox(nx: np.ndarray, ny: np.ndarray, box: tuple[float, ...], blur: float) -> np.ndarray:
    """Return the reflection of a rounded studio lamp: centre, half size and turn in degrees."""
    x, y, width, height, turn = box
    angle = np.radians(turn)
    across = (nx - x) * np.cos(angle) + (ny - y) * np.sin(angle)
    along = -(nx - x) * np.sin(angle) + (ny - y) * np.cos(angle)
    distance = (np.abs(across / width) ** 3 + np.abs(along / height) ** 3) ** (1 / 3)
    return 1 - smoothstep(1 - blur, 1 + blur, distance)


def shade(height: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Light the body and return the shares of base colour, light tone and white reflection."""
    slope_y, slope_x = np.gradient(gaussian_filter(height, 2.5))
    length = np.sqrt(slope_x**2 + slope_y**2 + 1)
    nx, ny, nz = -slope_x / length, -slope_y / length, 1 / length
    edge = 1 - nz

    # Weiches Hauptlicht von links oben. Ganz dunkel wird es nur rechts unten.
    lit = nx * -0.42 + ny * -0.58 + nz * 0.7
    base = smoothstep(-0.55, 0.62, lit)
    # Heller Ton: wo das Licht direkt auftrifft, und unten, wo es durch den Körper scheint.
    light = 0.5 * smoothstep(0.5, 1.02, lit)
    glow = smoothstep(0.35, 0.95, ny * 0.9 + nx * 0.25) * smoothstep(0.12, 0.6, edge)
    light += 0.5 * glow * (1 - 0.6 * smoothstep(0.7, 1.0, edge))

    # Spiegelungen: eine Lampe, schmales Licht am rechten Rand, heller Saum oben. Die Lampe sitzt weit
    # oben, damit sie bei kleinen Figuren nicht mit den hellen Augen verschwimmt.
    lamp = softbox(nx, ny, (-0.42, -0.69, 0.21, 0.1, -32), 0.2) * 0.92
    angle = np.degrees(np.arctan2(ny, nx))
    radius = np.hypot(nx, ny)
    strip = smoothstep(0.78, 0.86, radius) * (1 - smoothstep(0.9, 0.97, radius))
    strip *= smoothstep(-28, 5, angle) * (1 - smoothstep(35, 70, angle)) * 0.42
    sky = smoothstep(0.1, 0.95, -ny) * smoothstep(0.2, 0.9, edge) * 0.34
    white = 1 - (1 - lamp) * (1 - strip) * (1 - sky)

    light = np.clip(light, 0, 1)
    return base * (1 - light), light, np.clip(white, 0, 1)


def render(name: str) -> str:
    """Render one shape and save it."""
    cover = silhouette(SHAPES[name])
    channels = [*shade(inflate(cover > 0.02)), cover]
    # Farbanteile mit der Deckung gewichten, sonst entsteht beim Verkleinern ein dunkler Saum.
    small = [
        (part * (cover if index < 3 else 1)).reshape(SIZE, 2, SIZE, 2).mean(axis=(1, 3))
        for index, part in enumerate(channels)
    ]
    colours = [
        np.divide(part, small[3], out=np.zeros_like(part), where=small[3] > 0) for part in small[:3]
    ]
    pixels = np.dstack([*colours, small[3]])
    image = Image.fromarray(np.round(np.clip(pixels, 0, 1) * 255).astype(np.uint8), "RGBA")
    target = OUTPUT / f"{name}.webp"
    image.save(target, lossless=True, method=6)
    return f"{target.name}: {target.stat().st_size // 1024} KB"


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(3) as pool:
        print("\n".join(pool.map(render, SHAPES)))
