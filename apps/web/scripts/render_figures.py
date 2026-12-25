# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.2.6", "numpy", "pillow", "scipy", "svgelements"]
# ///
"""Rendert die Figuren der Bots als 3D-Modelle mit Blender nach `public/figures/`.

Nur nötig, wenn sich Formen, Farben, Gesichter oder Licht ändern (in `apps/web`, etwa fünf Minuten):
`uv run scripts/render_figures.py`. Mit Namen dahinter, etwa `ball-2563eb face-happy`, nur diese.

Körper und Gesicht sind getrennte Bilder, die `components/Creature.tsx` übereinanderlegt. Sonst wäre
für jede Mischung aus Form, Farbe und Gesicht ein eigenes Bild nötig.
"""

import colorsys
import math
import sys
from collections.abc import Callable
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from svgelements import Path as SvgPath

SIZE = 320
SAMPLES = 64
GRID = 480
# Wie dick die Körper im Verhältnis zu einer Kugel sind.
DEPTH = 0.8
OUTPUT = Path(__file__).parent.parent / "public" / "figures"

# Dieselben Farben wie BOT_COLORS in `lib/creature.ts`, dazu Grau für alle übrigen.
COLORS = ["2563eb", "16a34a", "c026d3", "dc2626", "d97706", "0891b2", "7c3aed", "db2777", "525252"]

# Umrisse in einem Feld von 100 × 100, y zeigt nach unten. Die Namen stehen in `lib/creature.ts`.
SHAPES = {
    "ball": "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z",
    "cushion": "M50 8C85 8 92 15 92 50S85 92 50 92 8 85 8 50 15 8 50 8Z",
    "mountain": "M50 7C62 7 69 17 77 33C87 53 97 66 93 79C89 92 70 92 50 92S11 92 7 79C3 66 13 53 "
    "23 33C31 17 38 7 50 7Z",
    "egg": "M62 9C86 13 98 34 94 56C90 80 67 93 44 91C19 89 3 71 7 50C11 27 36 5 62 9Z",
    "clover": "M50 14.6A25 25 0 0 1 85.4 50A25 25 0 0 1 50 85.4A25 25 0 0 1 14.6 50"
    "A25 25 0 0 1 50 14.6Z",
    "bell": "M50 7C77 7 91 27 91 53V79C91 89 85 92 76 92H24C15 92 9 89 9 79V53C9 27 23 7 50 7Z",
}

# Gesichter aus dicken Strichen: Linie, Mittelpunkt und halbe Strichbreite. In Ruhe soll keines
# traurig wirken: Augen hängen nie schräg nach außen, neutrale bekommen einen lächelnden Mund.
Stroke = tuple[str, float, float, float]
OPEN, SMILING, RESTING, FLAT = "M0-5V5", "M-7 3Q0-7 7 3", "M-7-3Q0 6 7-3", "M-6 0H6"
SMILE: Stroke = ("M-8-2Q0 7 8-2", 50, 68, 3.2)


def eyes(left: str, right: str) -> list[Stroke]:
    """Return both eyes at their usual place."""
    return [(left, 33, 50, 4.2), (right, 67, 50, 4.2)]


# Das nachdenkliche Gesicht besteht aus zwei Bildern, damit sich nur die Augen bewegen.
FACES: dict[str, list[Stroke]] = {
    "calm": [*eyes(FLAT, FLAT), SMILE],
    "happy": eyes(SMILING, SMILING),
    "relaxed": [*eyes(RESTING, RESTING), SMILE],
    "friendly": [*eyes(OPEN, OPEN), SMILE],
    "wink": [*eyes(OPEN, SMILING), SMILE],
    "beaming": eyes(SMILING, SMILING),
    "thinking-eyes": [("M0-2.5V2.5", 33, 50, 6.5), ("M0-2.5V2.5", 67, 50, 6.5)],
    "thinking": [
        ("M-8 1Q0-3 8 1", 32, 32, 2.7),
        ("M-8 2Q1-6 9 0", 68, 26, 2.7),
        ("M-6 1L6-2", 48, 70, 2.7),
    ],
}
OPEN_MOUTH = "M41 65H59Q57 75 50 75T41 65Z"

Height = Callable[[float, float], float]


def place(x: float, y: float, z: float = 0) -> tuple[float, float, float]:
    """Turn a point of the 100 × 100 field into Blender coordinates."""
    return ((x - 50) / 50, (50 - y) / 50, z)


# --- Form -------------------------------------------------------------------------------------


def inflate(outline: np.ndarray) -> np.ndarray:
    """Blow an outline up like a balloon; a circle becomes exactly half a sphere."""
    image = Image.new("1", (GRID, GRID))
    ImageDraw.Draw(image).polygon([tuple(p) for p in outline * GRID / 100], fill=1)
    inside = np.asarray(image)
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
    height = np.zeros(inside.shape)
    solved = spsolve(coo_matrix((value, (row, column))).tocsc(), np.ones(own.size))
    height[inside] = 2 * np.sqrt(np.maximum(solved, 0))
    return gaussian_filter(height, 2) * DEPTH / GRID * 2


def add_body(shape: str) -> tuple[bpy.types.Object, Height]:
    """Build the body as rings around the centre and return it with its surface height."""
    path = SvgPath(SHAPES[shape])
    outline = np.array([(p.x, p.y) for p in (path.point(t) for t in np.linspace(0, 1, 3000))])
    heights = inflate(outline)

    def height(x: np.ndarray | float, y: np.ndarray | float) -> np.ndarray:
        at = [np.atleast_1d(y) * GRID / 100, np.atleast_1d(x) * GRID / 100]
        return map_coordinates(heights, at, order=1)

    # Abstand des Randes je Richtung; die feinsten Zacken fallen dabei weg.
    around, count = 360, 70
    offset = outline - 50
    angles = np.linspace(-math.pi, math.pi, around, endpoint=False)
    order = np.argsort(np.arctan2(offset[:, 1], offset[:, 0]))
    radius = np.interp(
        angles,
        np.arctan2(offset[:, 1], offset[:, 0])[order],
        np.hypot(offset[:, 0], offset[:, 1])[order],
        period=2 * math.pi,
    )
    waves = np.fft.rfft(radius)
    radius = np.fft.irfft(waves * np.exp(-((np.arange(waves.size) / 45) ** 2)), around)

    # Nahe am Rand ist das Raster zu grob. Dort übernimmt ein Viertelkreis die Rundung.
    share = np.sin(np.linspace(0, math.pi / 2, count + 1)[1:])
    switch = int(count * 0.62)
    rings = []
    for number, part in enumerate(share):
        inner = share[min(number, switch)]
        z = height(50 + np.cos(angles) * radius * inner, 50 + np.sin(angles) * radius * inner)
        z = z * math.sqrt(max(0, 1 - part**2) / (1 - inner**2)) if number > switch else z
        x, y, _ = place(50 + np.cos(angles) * radius * part, 50 + np.sin(angles) * radius * part)
        rings.append(np.c_[x, y, z])
    front = np.vstack([[0, 0, height(50, 50)[0]], *rings])
    back = front[: 1 + (count - 1) * around] * (1, 1, -1)

    def corner(ring: int, step: int, behind: bool) -> int:
        start = len(front) if behind and ring < count - 1 else 0
        return start + 1 + ring * around + step % around

    faces = []
    for behind in (False, True):
        for step in range(around):
            triangle = (len(front) * behind, corner(0, step, behind), corner(0, step + 1, behind))
            quads = [
                (
                    corner(ring, step, behind),
                    corner(ring + 1, step, behind),
                    corner(ring + 1, step + 1, behind),
                    corner(ring, step + 1, behind),
                )
                for ring in range(count - 1)
            ]
            faces += [item if behind else item[::-1] for item in (triangle, *quads)]

    mesh = bpy.data.meshes.new(shape)
    mesh.from_pydata(np.vstack([front, back]).tolist(), [], faces)
    mesh.shade_smooth()
    body = add(mesh)
    smooth = body.modifiers.new("smooth", "SMOOTH")
    smooth.factor, smooth.iterations = 0.5, 12
    return body, lambda x, y: float(height(x, y)[0])


def add(data: bpy.types.ID) -> bpy.types.Object:
    """Put a mesh, curve, lamp or camera into the scene."""
    item = bpy.data.objects.new(data.name, data)
    bpy.context.collection.objects.link(item)
    return item


def add_stroke(stroke: Stroke, height: Height, material: bpy.types.Material) -> None:
    """Lay a thick round line on the body, sunk in by a little."""
    line, centre_x, centre_y, width = stroke
    path = SvgPath(line)
    points = []
    for t in np.linspace(0, 1, 24):
        point = path.point(t)
        x, y = centre_x + point.x, centre_y + point.y
        points.append(place(x, y, height(x, y) - width / 50 * 0.45))
    curve = bpy.data.curves.new("stroke", "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", width / 50, 10
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for target, point in zip(spline.points, points, strict=True):
        target.co = (*point, 1)
    curve.materials.append(material)
    add(curve)
    for end in (points[0], points[-1]):
        bpy.ops.mesh.primitive_uv_sphere_add(
            radius=width / 50, segments=48, ring_count=24, location=end
        )
        bpy.ops.object.shade_smooth()
        bpy.context.object.data.materials.append(material)


def add_open_mouth(height: Height, material: bpy.types.Material) -> None:
    """Lay a filled, laughing mouth with rounded edges on the body."""
    path = SvgPath(OPEN_MOUTH)
    curve = bpy.data.curves.new("mouth", "CURVE")
    curve.dimensions, curve.fill_mode = "2D", "BOTH"
    curve.extrude, curve.bevel_depth, curve.bevel_resolution = 0.01, 0.03, 8
    spline = curve.splines.new("POLY")
    points = [path.point(t) for t in np.linspace(0, 1, 90, endpoint=False)]
    spline.points.add(len(points) - 1)
    for target, point in zip(spline.points, points, strict=True):
        target.co = (*place(point.x, point.y), 1)
    spline.use_cyclic_u = True
    curve.materials.append(material)
    add(curve).location.z = height(50, 69)


# --- Material und Licht -----------------------------------------------------------------------


def linear(red: float, green: float, blue: float) -> tuple[float, float, float, float]:
    """Convert a screen colour into the linear values Blender calculates with."""
    parts = [
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (red, green, blue)
    ]
    return (*parts, 1.0)


def make_material(name: str, **values: object) -> tuple[bpy.types.Material, bpy.types.Node]:
    """Create a material and set its surface values."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    surface = material.node_tree.nodes["Principled BSDF"]
    for key, value in values.items():
        surface.inputs[key.replace("_", " ")].default_value = value
    return material, surface


def body_material(color: str) -> bpy.types.Material:
    """Soft vinyl whose colour runs from a light tone at the top to a deep one at the bottom."""
    material, surface = make_material(
        "body",
        Roughness=0.36,
        Subsurface_Weight=0.25,
        Subsurface_Radius=(0.2, 0.2, 0.2),
        Subsurface_Scale=0.5,
        Coat_Weight=0.3,
        Coat_Roughness=0.22,
        Sheen_Weight=0.15,
    )
    red, green, blue = (int(color[at : at + 2], 16) / 255 for at in (0, 2, 4))
    hue, light, saturation = colorsys.rgb_to_hls(red, green, blue)
    # Der Farbton wandert mit: oben zum helleren, unten zum dunkleren Nachbarn im Farbkreis. Bei
    # Orange liegen die auf der anderen Seite, sonst würde es unten olivgrün.
    turn = -1 if 0.03 < hue < 0.17 else 1

    def tone(degrees: float, lightness: float) -> tuple[float, float, float, float]:
        shifted = (hue + turn * degrees / 360) % 1
        return linear(*colorsys.hls_to_rgb(shifted, min(lightness, 1), saturation))

    nodes, connect = material.node_tree.nodes, material.node_tree.links.new
    position = nodes.new("ShaderNodeNewGeometry")
    direction = nodes.new("ShaderNodeVectorMath")
    direction.operation = "DOT_PRODUCT"
    direction.inputs[1].default_value = (-0.25, 1, 0)
    stretch = nodes.new("ShaderNodeMapRange")
    stretch.inputs["From Min"].default_value, stretch.inputs["From Max"].default_value = -0.95, 0.95
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "EASE"
    ramp.color_ramp.elements[0].color = tone(16, light * 0.8)
    ramp.color_ramp.elements[1].color = tone(-14, light + (1 - light) * 0.34)
    ramp.color_ramp.elements.new(0.5).color = tone(0, light * 1.05)
    connect(position.outputs["Position"], direction.inputs[0])
    connect(direction.outputs["Value"], stretch.inputs["Value"])
    connect(stretch.outputs["Result"], ramp.inputs["Fac"])
    connect(ramp.outputs["Color"], surface.inputs["Base Color"])
    return material


def face_material() -> bpy.types.Material:
    """Cream plastic that glows a little, so the face stays readable at 20 pixels."""
    return make_material(
        "face",
        Base_Color=(0.96, 0.92, 0.84, 1),
        Roughness=0.25,
        Coat_Weight=0.6,
        Coat_Roughness=0.08,
        Emission_Color=(1, 0.95, 0.86, 1),
        Emission_Strength=0.22,
    )[0]


def add_lamp(
    position: tuple[float, float, float],
    size: float,
    power: float,
    color: tuple[float, float, float],
    mirrored: bool = True,
) -> None:
    """Point a round studio lamp at the figure."""
    lamp = bpy.data.lights.new("lamp", "AREA")
    lamp.shape, lamp.size, lamp.energy, lamp.color = "DISK", size, power, color
    item = add(lamp)
    item.location = position
    item.rotation_euler = (-Vector(position)).to_track_quat("-Z", "Y").to_euler()
    item.visible_glossy = mirrored


def new_scene() -> bpy.types.Scene:
    """Start an empty studio: transparent background, four lamps, camera straight ahead."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.view_settings.view_transform = "Khronos PBR Neutral"
    scene.world = bpy.data.worlds.new("world")
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes["Background"]
    sky.inputs["Color"].default_value = (0.8, 0.86, 1, 1)
    sky.inputs["Strength"].default_value = 0.3

    # Hauptlicht links oben, Aufhellung ohne Spiegelung, zwei schwache Lampen für die Kanten.
    add_lamp((-1.6, 3.0, 3.4), 3.2, 190, (1, 0.98, 0.95))
    add_lamp((3, -0.5, 2.5), 3, 30, (0.9, 0.93, 1), mirrored=False)
    add_lamp((2.6, 1.6, -2.2), 2.4, 38, (1, 0.97, 0.95))
    add_lamp((-2.8, -1.2, -1.6), 2, 20, (0.9, 0.95, 1))

    camera = bpy.data.cameras.new("camera")
    camera.type, camera.ortho_scale = "ORTHO", 2
    scene.camera = add(camera)
    scene.camera.location = (0, 0, 6)
    return scene


# --- Bilder -----------------------------------------------------------------------------------


def render(name: str) -> None:
    """Render one body (`ball-2563eb`) or one face (`face-happy`) and save it as WebP."""
    scene = new_scene()
    kind, _, detail = name.partition("-")
    if kind == "face":
        # Der Körper bleibt unsichtbar und fängt nur den Schatten des Gesichts auf.
        body, height = add_body("cushion")
        body.is_shadow_catcher = True
        material = face_material()
        for stroke in FACES[detail]:
            add_stroke(stroke, height, material)
        if detail == "beaming":
            add_open_mouth(height, material)
    else:
        body, _ = add_body(kind)
        body.data.materials.append(body_material(detail))
    picture = OUTPUT / f"{name}.png"
    scene.render.filepath = str(picture)
    bpy.ops.render.render(write_still=True)
    Image.open(picture).save(picture.with_suffix(".webp"), quality=92, method=6)
    picture.unlink()


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    bodies = [f"{shape}-{color}" for shape in SHAPES for color in COLORS]
    for wanted in sys.argv[1:] or [*bodies, *(f"face-{face}" for face in FACES)]:
        render(wanted)
