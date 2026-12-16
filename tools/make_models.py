"""Builds placeholder café dish models (.glb) at real-world scale (metres).

These are stand-ins for the photogrammetry scans. Replace any file in
assets/models/ with a real scan of the same name and the app picks it up.
"""
import math
import sys
import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial
from trimesh.transformations import rotation_matrix, translation_matrix
from shapely.geometry import Polygon

OUT = sys.argv[1]
TAU = 2 * math.pi


def mat(hex_color, rough=0.6, metal=0.0, alpha=1.0):
    h = hex_color.lstrip('#')
    rgb = [int(h[i:i + 2], 16) for i in (0, 2, 4)]
    m = PBRMaterial(baseColorFactor=rgb + [int(alpha * 255)],
                    metallicFactor=metal, roughnessFactor=rough,
                    doubleSided=alpha < 1)
    if alpha < 1:
        m.alphaMode = 'BLEND'
    return m


class Dish:
    def __init__(self):
        self.parts = []

    def add(self, mesh, material, name):
        mesh = mesh.copy()
        mesh.visual = trimesh.visual.TextureVisuals(material=material)
        self.parts.append((name, mesh))
        return mesh

    def export(self, filename):
        scene = trimesh.Scene()
        # Built Z-up; glTF is Y-up.
        to_y_up = rotation_matrix(-math.pi / 2, [1, 0, 0])
        for name, mesh in self.parts:
            m = mesh.copy()
            m.apply_transform(to_y_up)
            scene.add_geometry(m, node_name=name, geom_name=name)
        scene.export(f'{OUT}/{filename}')
        ext = scene.extents
        print(f'{filename}: {len(self.parts)} parts, size(m) '
              f'{ext[0]:.3f} x {ext[1]:.3f} x {ext[2]:.3f}')


def at(mesh, x=0, y=0, z=0):
    m = mesh.copy()
    m.apply_transform(translation_matrix([x, y, z]))
    return m


def rot(mesh, angle, axis):
    m = mesh.copy()
    m.apply_transform(rotation_matrix(angle, axis))
    return m


def revolve(profile, sections=96):
    return trimesh.creation.revolve(np.array(profile), sections=sections)


def ellipsoid(rx, ry, rz, sub=3):
    s = trimesh.creation.icosphere(subdivisions=sub, radius=1.0)
    s.apply_scale([rx, ry, rz])
    return s


def disc(r, h, sections=96):
    return trimesh.creation.cylinder(radius=r, height=h, sections=sections)


def plate(radius=0.12, rim=0.018, height=0.016):
    r = radius
    return revolve([(0, 0), (r - rim, 0), (r, height), (r - 0.004, height),
                    (r - rim - 0.003, 0.004), (0, 0.004)])


CERAMIC = mat('#F4F1EC', rough=0.25)
CERAMIC_DARK = mat('#2E2B28', rough=0.35)
WOOD = mat('#9A6B43', rough=0.8)

# 1. Flat white ----------------------------------------------------------
d = Dish()
d.add(plate(0.075, 0.012, 0.012), CERAMIC, 'saucer')
cup = revolve([(0, 0.012), (0.026, 0.012), (0.030, 0.016), (0.044, 0.072),
               (0.0415, 0.072), (0.028, 0.019), (0, 0.019)])
d.add(cup, CERAMIC, 'cup')
handle = trimesh.creation.torus(major_radius=0.016, minor_radius=0.0045,
                                major_sections=48, minor_sections=16)
handle = rot(handle, math.pi / 2, [1, 0, 0])
d.add(at(handle, 0.047, 0, 0.046), CERAMIC, 'handle')
d.add(at(disc(0.0405, 0.002), z=0.066), mat('#8B5A36', rough=0.5), 'coffee')
d.add(at(ellipsoid(0.017, 0.014, 0.0012), 0.004, 0, 0.0672),
      mat('#E9D7BF', rough=0.45), 'latte-art')
d.add(at(ellipsoid(0.008, 0.007, 0.0011), -0.014, 0, 0.0671),
      mat('#E9D7BF', rough=0.45), 'latte-art-2')
d.export('flat-white.glb')

# 2. Iced gula melaka latte --------------------------------------------
d = Dish()
d.add(at(disc(0.052, 0.006), z=0.003), WOOD, 'coaster')
glass = revolve([(0, 0.006), (0.034, 0.006), (0.040, 0.150), (0.0375, 0.150),
                 (0.0315, 0.010), (0, 0.010)])
d.add(glass, mat('#DDE7EA', rough=0.05, alpha=0.28), 'glass')
d.add(at(trimesh.creation.cylinder(radius=0.031, height=0.030, sections=64,
                                   ), z=0.025), mat('#6B3A1E', rough=0.4), 'gula-melaka')
d.add(at(trimesh.creation.cone(radius=0.034, height=0.06, sections=64), z=0.040),
      mat('#EFE6D8', rough=0.5), 'milk-swirl')
d.add(at(trimesh.creation.cylinder(radius=0.0335, height=0.055, sections=64),
         z=0.0675), mat('#C79A6E', rough=0.45), 'milk')
d.add(at(trimesh.creation.cylinder(radius=0.0355, height=0.030, sections=64),
         z=0.110), mat('#7A4A2A', rough=0.4), 'espresso')
ice = mat('#F2F7F8', rough=0.05, alpha=0.45)
for i, (x, y, z, a) in enumerate([(0.012, 0.008, 0.120, 0.3), (-0.012, -0.006, 0.128, 0.9),
                                  (0.004, -0.014, 0.136, 1.4)]):
    cube = rot(trimesh.creation.box([0.018, 0.018, 0.018]), a, [0.3, 0.5, 1])
    d.add(at(cube, x, y, z), ice, f'ice-{i}')
straw = trimesh.creation.cylinder(radius=0.0035, height=0.19, sections=24)
straw = rot(straw, 0.18, [0, 1, 0])
d.add(at(straw, 0.012, 0, 0.115), mat('#2F4F3A', rough=0.5), 'straw')
d.export('iced-gula-melaka-latte.glb')

# 3. Butter croissant ----------------------------------------------------
d = Dish()
d.add(plate(0.11, 0.016, 0.014), CERAMIC, 'plate')
golden = mat('#C98A3E', rough=0.55)
golden_dark = mat('#A9692B', rough=0.6)
n = 9
for i in range(n):
    t = i / (n - 1)
    ang = math.radians(-70 + 140 * t)
    size = 1 - 0.62 * abs(t - 0.5) * 2
    seg = ellipsoid(0.024 * size + 0.006, 0.016 * size + 0.004, 0.02 * size + 0.006)
    seg = rot(seg, ang, [0, 0, 1])
    x = math.sin(ang) * 0.055
    y = -math.cos(ang) * 0.045 + 0.02
    d.add(at(seg, x, y, 0.014 + 0.018 * size + 0.004),
          golden if i % 2 == 0 else golden_dark, f'layer-{i}')
d.export('butter-croissant.glb')

# 4. Avocado sourdough with poached egg --------------------------------
d = Dish()
d.add(plate(0.13, 0.016, 0.014), CERAMIC_DARK, 'plate')
toast = trimesh.creation.box([0.15, 0.085, 0.022])
d.add(at(rot(toast, 0.12, [0, 0, 1]), z=0.026), mat('#C8955A', rough=0.85), 'sourdough')
crumb = trimesh.creation.box([0.138, 0.073, 0.004])
d.add(at(rot(crumb, 0.12, [0, 0, 1]), z=0.038), mat('#E8D2A8', rough=0.9), 'crumb')
avo = mat('#9DB548', rough=0.5)
avo_edge = mat('#3E5A23', rough=0.5)
for i in range(6):
    sl = ellipsoid(0.016, 0.034, 0.006)
    sl = rot(sl, 0.12 + (i - 2.5) * 0.12, [0, 0, 1])
    x = -0.045 + i * 0.016
    d.add(at(sl, x, 0.002, 0.043 + i * 0.0006), avo if i % 3 else avo_edge, f'avocado-{i}')
d.add(at(ellipsoid(0.034, 0.03, 0.012), 0.035, -0.004, 0.052),
      mat('#F7F3EA', rough=0.35), 'egg-white')
d.add(at(ellipsoid(0.014, 0.014, 0.010), 0.036, -0.004, 0.060),
      mat('#E9A321', rough=0.3), 'yolk')
chili = mat('#B5381F', rough=0.6)
for i, (x, y) in enumerate([(-0.03, 0.02), (-0.01, -0.025), (0.01, 0.022), (0.05, 0.03)]):
    d.add(at(ellipsoid(0.003, 0.002, 0.0012, sub=1), x, y, 0.05), chili, f'chili-{i}')
d.export('avocado-sourdough.glb')

# 5. Buttermilk pancake stack -------------------------------------------
d = Dish()
d.add(plate(0.12, 0.016, 0.014), CERAMIC, 'plate')
cake = mat('#D49A52', rough=0.7)
for i in range(4):
    pc = revolve([(0, 0), (0.068, 0), (0.072, 0.007), (0.068, 0.014), (0, 0.014)])
    d.add(at(pc, (i % 2) * 0.002, 0, 0.006 + i * 0.0135), cake, f'pancake-{i}')
d.add(at(ellipsoid(0.06, 0.06, 0.003), z=0.06), mat('#7A3E14', rough=0.15), 'syrup')
d.add(at(rot(trimesh.creation.box([0.02, 0.02, 0.012]), 0.4, [0, 0, 1]), z=0.068),
      mat('#F2D98B', rough=0.4), 'butter')
berry_b = mat('#3B3F73', rough=0.35)
berry_r = mat('#B8243A', rough=0.4)
for i in range(7):
    a = TAU * i / 7
    d.add(at(trimesh.creation.icosphere(2, 0.007), math.cos(a) * 0.04,
             math.sin(a) * 0.04, 0.066), berry_b if i % 2 else berry_r, f'berry-{i}')
d.export('pancake-stack.glb')

# 6. Pandan burnt basque cheesecake -------------------------------------
d = Dish()
d.add(plate(0.1, 0.014, 0.012), CERAMIC, 'plate')
wedge = Polygon([(0, 0), (0.085, -0.032), (0.085, 0.032)])
body = trimesh.creation.extrude_polygon(wedge, 0.05)
d.add(at(body, -0.04, 0, 0.004), mat('#CFD9A0', rough=0.8), 'pandan-filling')
top = trimesh.creation.extrude_polygon(wedge.buffer(0.0015), 0.008)
d.add(at(top, -0.04, 0, 0.052), mat('#3B2414', rough=0.7), 'burnt-top')
back = trimesh.creation.box([0.006, 0.068, 0.058])
d.add(at(back, 0.046, 0, 0.032), mat('#4A2C16', rough=0.7), 'burnt-crust')
d.add(at(ellipsoid(0.014, 0.014, 0.008), -0.055, 0.03, 0.016),
      mat('#F6F1E6', rough=0.4), 'cream')
d.export('pandan-basque-cheesecake.glb')

# 7. Dragon fruit smoothie bowl ----------------------------------------
d = Dish()
bowl = revolve([(0, 0), (0.035, 0), (0.07, 0.03), (0.08, 0.06), (0.076, 0.06),
                (0.066, 0.032), (0.032, 0.006), (0, 0.006)])
d.add(bowl, mat('#E7DED1', rough=0.6), 'bowl')
d.add(at(ellipsoid(0.074, 0.074, 0.01), z=0.052), mat('#C2185B', rough=0.55), 'dragon-fruit')
banana = mat('#F3E4A6', rough=0.6)
for i in range(5):
    d.add(at(disc(0.011, 0.004), -0.03 + i * 0.013, 0.025, 0.061), banana, f'banana-{i}')
granola = mat('#A8743A', rough=0.9)
rng = np.random.default_rng(7)
for i in range(18):
    b = rot(trimesh.creation.box([0.007, 0.005, 0.004]), rng.uniform(0, 3), [0.2, 0.4, 1])
    d.add(at(b, rng.uniform(-0.04, 0.04), rng.uniform(-0.035, -0.01), 0.06), granola, f'granola-{i}')
kiwi = mat('#7FA83A', rough=0.5)
for i in range(3):
    d.add(at(disc(0.013, 0.004), 0.035 + (i % 2) * 0.006, -0.03 + i * 0.022, 0.062), kiwi, f'kiwi-{i}')
coco = mat('#FBF8F2', rough=0.7)
for i in range(10):
    d.add(at(rot(trimesh.creation.box([0.008, 0.003, 0.001]), rng.uniform(0, 3), [0, 0, 1]),
             rng.uniform(-0.03, 0.03), rng.uniform(-0.01, 0.01), 0.0625), coco, f'coconut-{i}')
d.export('dragon-fruit-bowl.glb')

# 8. Pesto chicken panini ----------------------------------------------
d = Dish()
board = trimesh.creation.box([0.26, 0.15, 0.014])
d.add(at(board, z=0.007), WOOD, 'board')
bread = mat('#D7A660', rough=0.8)
grill = mat('#6E4320', rough=0.8)
fill = mat('#5E8C3A', rough=0.6)
chicken = mat('#EFE2C8', rough=0.7)
for side, dx, ang in [(0, -0.045, 0.15), (1, 0.05, -0.1)]:
    grp = []
    base = trimesh.creation.box([0.085, 0.11, 0.012])
    grp.append((at(base, z=0.02), bread))
    grp.append((at(trimesh.creation.box([0.08, 0.105, 0.005]), z=0.0285), chicken))
    grp.append((at(trimesh.creation.box([0.082, 0.107, 0.003]), z=0.0325), fill))
    grp.append((at(trimesh.creation.box([0.085, 0.11, 0.012]), z=0.04), bread))
    for k in range(5):
        grp.append((at(trimesh.creation.box([0.086, 0.004, 0.0015]), 0, -0.04 + k * 0.02, 0.0465), grill))
    for k, (mesh, m) in enumerate(grp):
        mesh = rot(mesh, ang, [0, 0, 1])
        d.add(at(mesh, dx, 0), m, f'half{side}-{k}')
d.add(at(ellipsoid(0.02, 0.02, 0.009), 0.0, 0.058, 0.02), mat('#4F7A2E', rough=0.6), 'leaves')
d.export('pesto-chicken-panini.glb')
