"""Preflight3D materials and parametric geometry in millimetres.
Gmsh provides the preview and quadratic solid mesh."""
from __future__ import annotations

import hashlib
import json
import math
import threading
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
PART_ASSETS = ROOT / 'assets' / 'parts'
GMSH_LOCK = threading.Lock()
DSL_VERSION = 2   # bump when a built-in part's geometry changes (invalidates mesh caches)

# Illustrative FDM properties, not coupon data. HDT is the 0.45 MPa heat
# deflection temperature commonly quoted for printed parts.
MATERIALS = {
    'PLA':  {'name': 'PLA', 'density': 1240, 'e_plane': 2.4e9, 'e_build': 1.2e9, 'g_plane': .82e9, 'g_build': .45e9,
             'cte_plane': 68e-6, 'cte_build': 78e-6, 'strength_plane': 45e6, 'strength_build': 22e6,
             'hdt_c': 55, 'price_kg': 20, 'color': '#dc835d', 'note': 'Stiff and easy; softens near 55 °C.'},
    'PETG': {'name': 'PETG', 'density': 1270, 'e_plane': 1.7e9, 'e_build': .9e9, 'g_plane': .59e9, 'g_build': .33e9,
             'cte_plane': 70e-6, 'cte_build': 80e-6, 'strength_plane': 35e6, 'strength_build': 22e6,
             'hdt_c': 70, 'price_kg': 22, 'color': '#5e9fa1', 'note': 'Tougher, good layer bonding, to about 70 °C.'},
    'ABS':  {'name': 'ABS', 'density': 1040, 'e_plane': 1.9e9, 'e_build': 1.1e9, 'g_plane': .68e9, 'g_build': .40e9,
             'cte_plane': 90e-6, 'cte_build': 100e-6, 'strength_plane': 33e6, 'strength_build': 18e6,
             'hdt_c': 95, 'price_kg': 22, 'color': '#d9c56a', 'note': 'Heat tolerant; warps on large flat bases.'},
    'ASA':  {'name': 'ASA', 'density': 1070, 'e_plane': 1.8e9, 'e_build': 1.0e9, 'g_plane': .65e9, 'g_build': .37e9,
             'cte_plane': 95e-6, 'cte_build': 105e-6, 'strength_plane': 35e6, 'strength_build': 19e6,
             'hdt_c': 95, 'price_kg': 28, 'color': '#b7b2a6', 'note': 'ABS-like and UV stable; good for cars and outdoors.'},
    'PC':   {'name': 'PC', 'density': 1200, 'e_plane': 2.2e9, 'e_build': 1.4e9, 'g_plane': .79e9, 'g_build': .50e9,
             'cte_plane': 68e-6, 'cte_build': 75e-6, 'strength_plane': 55e6, 'strength_build': 30e6,
             'hdt_c': 120, 'price_kg': 40, 'color': '#9fb7d6', 'note': 'Strong and hot-rated; needs an enclosure.'},
}
# Build volumes (X × Y × Z mm) from maker specs. `speed` is a rough throughput
# class relative to a 2020-era bed-slinger, used only for the print-time estimate.
PRINTERS = {
    'bambu-x1':   {'name': 'Bambu Lab X1 Carbon', 'brand': 'Bambu Lab', 'bed': [256, 256, 256], 'speed': 1.6},
    'bambu-p1s':  {'name': 'Bambu Lab P1S / P1P', 'brand': 'Bambu Lab', 'bed': [256, 256, 256], 'speed': 1.6},
    'bambu-a1':   {'name': 'Bambu Lab A1', 'brand': 'Bambu Lab', 'bed': [256, 256, 256], 'speed': 1.4},
    'bambu-a1m':  {'name': 'Bambu Lab A1 mini', 'brand': 'Bambu Lab', 'bed': [180, 180, 180], 'speed': 1.4},
    'bambu-h2d':  {'name': 'Bambu Lab H2D', 'brand': 'Bambu Lab', 'bed': [350, 320, 325], 'speed': 1.7},
    'prusa-mk4':  {'name': 'Prusa MK4S / MK4', 'brand': 'Prusa', 'bed': [250, 210, 220], 'speed': 1.2},
    'prusa-core': {'name': 'Prusa CORE One', 'brand': 'Prusa', 'bed': [250, 220, 270], 'speed': 1.5},
    'prusa-mini': {'name': 'Prusa MINI+', 'brand': 'Prusa', 'bed': [180, 180, 180], 'speed': 1.0},
    'prusa-xl':   {'name': 'Prusa XL', 'brand': 'Prusa', 'bed': [360, 360, 360], 'speed': 1.3},
    'ender3v3':   {'name': 'Creality Ender-3 V3', 'brand': 'Creality', 'bed': [220, 220, 250], 'speed': 1.3},
    'ender3':     {'name': 'Creality Ender-3 / V2', 'brand': 'Creality', 'bed': [220, 220, 250], 'speed': .7},
    'k1':         {'name': 'Creality K1 / K1C', 'brand': 'Creality', 'bed': [220, 220, 250], 'speed': 1.5},
    'k1max':      {'name': 'Creality K1 Max', 'brand': 'Creality', 'bed': [300, 300, 300], 'speed': 1.5},
    'neptune4':   {'name': 'Elegoo Neptune 4 Pro', 'brand': 'Elegoo', 'bed': [225, 225, 265], 'speed': 1.2},
    'kobra3':     {'name': 'Anycubic Kobra 3', 'brand': 'Anycubic', 'bed': [250, 250, 260], 'speed': 1.2},
    'voron24':    {'name': 'Voron 2.4 (350)', 'brand': 'Voron', 'bed': [350, 350, 340], 'speed': 1.5},
    'ultimaker':  {'name': 'UltiMaker S5', 'brand': 'UltiMaker', 'bed': [330, 240, 300], 'speed': .9},
    'raise3d':    {'name': 'Raise3D Pro3', 'brand': 'Raise3D', 'bed': [300, 300, 300], 'speed': 1.0},
    'custom':     {'name': 'Custom printer', 'brand': 'Custom', 'bed': [220, 220, 250], 'speed': 1.0},
}
DEFAULT_PRINTER = 'bambu-x1'
SLICER_DEFAULTS = {'nozzle_mm': .4, 'layer_mm': .2, 'walls': 3, 'infill_pct': 20, 'overhang_deg': 45}





@dataclass
class Param:
    key: str
    label: str
    default: float
    lo: float
    hi: float
    role: str            # what it does mechanically, shown in the explorer
    exponent: float = 0  # beam-theory sensitivity of stiffness to this size
    unit: str = 'mm'


@dataclass
class Part:
    id: str
    name: str
    blurb: str
    story: str
    params: list = field(default_factory=list)
    build: object = None                # P -> list of ops (mm)
    marks: object = None                # P -> default marks (bbox in mm)
    dims: object = None                 # P -> {param: (from, to)} dimension lines in mm
    defaults: dict = field(default_factory=dict)
    source: str = 'dsl'                 # dsl | step | upload


def box(i, p, s): return ('box', i, p, s)
def cyl(i, p, a, r): return ('cyl', i, p, a, r)
def torus_y(i, c, r1, r2): return ('torus_y', i, c, r1, r2)
def union(i, *ids): return ('union', i, list(ids))
def diff(i, a, *tools): return ('diff', i, a, list(tools))


def bb(x0, y0, z0, x1, y1, z1, pad=.35):
    return [float(x0) - pad, float(y0) - pad, float(z0) - pad, float(x1) + pad, float(y1) + pad, float(z1) + pad]


# ── built-in parts ────────────────────────────────────────────────────────
def cup_ops(P):
    R, H, w, b = P['radius'], P['height'], P['wall'], P['bottom']
    return [cyl('outer', (0, 0, 0), (0, 0, H), R),
            torus_y('handle', (R + 11, 0, H * .5), 15, P['grip']),
            union('body', 'outer', 'handle'),
            cyl('cavity', (0, 0, b), (0, 0, H), R - w),
            diff('cup', 'body', 'cavity')]


def cup_marks(P):
    R, H, w, b, g = P['radius'], P['height'], P['wall'], P['bottom'], P['grip']
    return [
        # OCC reports a loose box for the trimmed torus face, so this one is generous.
        {'kind': 'fixed', 'label': 'Hand on the handle', 'bbox': bb(R - 12, -g, H * .5 - 15 - g - 3, R + 26 + g + 3, g, H * .5 + 15 + g + 3)},
        {'kind': 'load', 'label': '350 ml of water', 'force_n': 3.43, 'dir': [0, 0, -1],
         'bbox': bb(-(R - w), -(R - w), b, R - w, R - w, b)},
    ]


def dash_ops(P):
    t, s, L = P['plate'], P['stem'], P['ledge']
    return [box('pad', (-30, -25, 0), (60, 50, 4)),
            box('stem', (-s * .5, -3, 2), (s, 7, 50)),
            box('plate', (-40, 3, 30), (80, t, 60)),
            box('ledge', (-40, 3, 30), (80, t + 12, L)),
            box('lip', (-40, t + 12, 30), (80, 3, L + 6)),
            union('mount', 'pad', 'stem', 'plate', 'ledge', 'lip')]


def dash_marks(P):
    t, L = P['plate'], P['ledge']
    return [
        {'kind': 'fixed', 'label': 'Adhesive pad on the dash', 'bbox': bb(-30, -25, 0, 30, 25, 0)},
        {'kind': 'load', 'label': '200 g phone, 3 g road bumps', 'force_n': 6.0, 'dir': [0, 0, -1],
         'bbox': bb(-40, 3 + t, 30 + L, 40, t + 12, 30 + L)},
    ]


def hook_ops(P):
    t, a, w = P['plate'], P['arm'], P['width']
    return [box('plate', (-15, 0, 0), (30, t, 60)),
            box('arm', (-w * .5, 0, 0), (w, 40, a)),
            box('tip', (-w * .5, 34, 0), (w, 6, 22)),
            union('body', 'plate', 'arm', 'tip'),
            cyl('hole_low', (0, -1, 15), (0, t + 2, 0), 2.25),
            cyl('hole_high', (0, -1, 45), (0, t + 2, 0), 2.25),
            diff('hook', 'body', 'hole_low', 'hole_high')]


def hook_marks(P):
    t, a, w = P['plate'], P['arm'], P['width']
    return [
        {'kind': 'bolt', 'label': 'Lower screw', 'bbox': bb(-2.25, 0, 12.75, 2.25, t, 17.25)},
        {'kind': 'bolt', 'label': 'Upper screw', 'bbox': bb(-2.25, 0, 42.75, 2.25, t, 47.25)},
        {'kind': 'load', 'label': '3 kg bag', 'force_n': 29.4, 'dir': [0, 0, -1],
         'bbox': bb(-w * .5, t, a, w * .5, 34, a)},
    ]


def cup_dims(P):
    R, H, w, b, g = P['radius'], P['height'], P['wall'], P['bottom'], P['grip']
    return {'wall': ((R - w, 0, H + 7), (R, 0, H + 7)), 'bottom': ((-R - 9, 0, 0), (-R - 9, 0, b)),
            'grip': ((R + 26 - g, 0, H * .5 + 22), (R + 26 + g, 0, H * .5 + 22)),
            'radius': ((0, 0, H + 16), (R, 0, H + 16)), 'height': ((-R - 18, 0, 0), (-R - 18, 0, H))}


def dash_dims(P):
    t, s, L = P['plate'], P['stem'], P['ledge']
    return {'stem': ((-s * .5, -12, 18), (s * .5, -12, 18)), 'plate': ((-46, 3, 88), (-46, 3 + t, 88)),
            'ledge': ((46, 3 + t + 6, 30), (46, 3 + t + 6, 30 + L))}


def hook_dims(P):
    t, a, w = P['plate'], P['arm'], P['width']
    return {'arm': ((w * .5 + 9, 20, 0), (w * .5 + 9, 20, a)), 'width': ((-w * .5, 20, a + 9), (w * .5, 20, a + 9)),
            'plate': ((-22, 0, 58), (-22, t, 58))}


FINGER_MARKS = [
    {'kind': 'fixed', 'label': 'Mounting base', 'bbox': [float(v) for v in (-22, -24, -3, 18, 24, 8)]},
    {'kind': 'load', 'label': 'Gripping contact', 'force_n': 5.06, 'dir': [1, 0, 0],
     'bbox': [float(v) for v in (-15, -15, 55, 15, 15, 68)]},
]

PARTS = {
    'finger': Part('finger', 'Robot gripper finger', 'reBot arm · Seeed Studio STEP',
                   'A real open-source robot part. The grip pushes the tip sideways while the base is bolted down.',
                   source='step', marks=lambda P: FINGER_MARKS,
                   defaults={'material': 'PLA', 'axis': 'z', 'temperature_c': 40}),
    'cup': Part('cup', 'Water cup', 'Hot drinks · watertight walls',
                'Held by the handle with 350 ml inside. Will a hot coffee soften it, and will thin walls leak?',
                params=[
                    Param('wall', 'Wall thickness', 1.0, .8, 3.2, 'Leak path and hoop stiffness', 1),
                    Param('bottom', 'Floor thickness', 2.4, 1.2, 4, 'Carries the water weight', 0),
                    Param('grip', 'Handle radius', 4.5, 3, 7, 'Handle bending, the main load path', 4),
                    Param('radius', 'Cup radius', 36, 28, 44, 'Volume and lever arm', 0),
                    Param('height', 'Cup height', 90, 70, 110, 'Volume and lever arm', 0)],
                build=cup_ops, marks=cup_marks, dims=cup_dims,
                defaults={'material': 'PLA', 'axis': 'z', 'temperature_c': 85}),
    'dash': Part('dash', 'Dashboard phone mount', 'Car interior · 80 °C summer heat',
                 'Stuck to a dashboard that reaches 80 °C in the sun, carrying a phone over bumpy roads.',
                 params=[
                     Param('stem', 'Stem width', 12, 6, 24, 'Bending of the upright stem', 1),
                     Param('plate', 'Back plate thickness', 4, 2, 8, 'Phone back support', 3),
                     Param('ledge', 'Ledge thickness', 4, 2, 8, 'Ledge bending under the phone', 3)],
                 build=dash_ops, marks=dash_marks, dims=dash_dims,
                 defaults={'material': 'PLA', 'axis': 'z', 'temperature_c': 80, 'yaw': .75}),
    'hook': Part('hook', 'Wall hook', 'Screwed to a wall · carries a bag',
                 'Two screws hold it to the wall; a 3 kg bag hangs on the arm. Layer direction decides if it snaps.',
                 params=[
                     Param('arm', 'Arm thickness', 8, 4, 14, 'Arm bending: stiffness grows with thickness³', 3),
                     Param('width', 'Arm width', 16, 10, 26, 'Arm bending, linear in width', 1),
                     Param('plate', 'Plate thickness', 5, 3, 9, 'Screw pull-through and plate bending', 2)],
                 build=hook_ops, marks=hook_marks, dims=hook_dims,
                 defaults={'material': 'PLA', 'axis': 'z', 'temperature_c': 30, 'yaw': .55}),
}


def symbols(part, values=None):
    values = values or {}
    return {p.key: float(values.get(p.key, p.default)) for p in part.params}


def resolve_dims(part, values=None):
    if not part.dims:
        return {}
    return {k: [[float(v) for v in a], [float(v) for v in b]] for k, (a, b) in part.dims(symbols(part, values)).items()}


def resolve_marks(part, values=None):
    marks = part.marks(symbols(part, values)) if part.marks else []
    return [{**m, 'bbox': [float(v) for v in m['bbox']]} for m in marks]


# ── gmsh: build, import, tessellate ──────────────────────────────────────
def _gmsh():
    import gmsh
    if not gmsh.isInitialized():
        gmsh.initialize(interruptible=False)
    gmsh.option.setNumber('General.Terminal', 0)
    gmsh.clear()
    return gmsh


def _gmsh_build(gmsh, ops):
    occ, tags = gmsh.model.occ, {}
    for op in ops:
        kind, name = op[0], op[1]
        if kind == 'box':
            p, s = [float(v) for v in op[2]], [float(v) for v in op[3]]
            tags[name] = [(3, occ.addBox(*p, *s))]
        elif kind == 'cyl':
            p, a = [float(v) for v in op[2]], [float(v) for v in op[3]]
            tags[name] = [(3, occ.addCylinder(*p, *a, float(op[4])))]
        elif kind == 'torus_y':
            c = [float(v) for v in op[2]]
            tags[name] = [(3, occ.addTorus(*c, float(op[3]), float(op[4]), zAxis=[0, 1, 0]))]
        elif kind == 'union':
            first, *rest = [t for i in op[2] for t in tags[i]]
            tags[name], _ = occ.fuse([first], rest)
        elif kind == 'diff':
            tags[name], _ = occ.cut(tags[op[2]], [t for i in op[3] for t in tags[i]])
    occ.synchronize()
    return tags[ops[-1][1]]


def _tessellate(gmsh, size_hint=None):
    """Surface-mesh every CAD face and return a merged, outward-oriented mesh."""
    lo = np.array(gmsh.model.getBoundingBox(-1, -1)[:3]); hi = np.array(gmsh.model.getBoundingBox(-1, -1)[3:])
    diag = float(np.linalg.norm(hi - lo))
    gmsh.option.setNumber('Mesh.MeshSizeMax', size_hint or diag / 45)
    gmsh.option.setNumber('Mesh.MeshSizeMin', diag / 600)
    gmsh.option.setNumber('Mesh.MeshSizeFromCurvature', 18)
    gmsh.option.setNumber('Mesh.Algorithm', 6)
    gmsh.model.mesh.generate(2)
    node_tags, coords, _ = gmsh.model.mesh.getNodes()
    index = {int(t): i for i, t in enumerate(node_tags)}
    pts = coords.reshape(-1, 3)
    tris, face_of, faces = [], [], []
    for _, tag in gmsh.model.getEntities(2):
        types, _, nodes = gmsh.model.mesh.getElements(2, tag)
        for t, n in zip(types, nodes):
            if t != 2:
                continue
            tri = np.array([index[int(v)] for v in n]).reshape(-1, 3)
            tris.append(tri); face_of += [len(faces)] * len(tri)
        faces.append({'tag': int(tag), 'bbox': [round(v, 4) for v in gmsh.model.getBoundingBox(2, tag)]})
    tris = np.concatenate(tris)
    used = np.unique(tris)
    remap = -np.ones(len(pts), int); remap[used] = np.arange(len(used))
    volumes = gmsh.model.getEntities(3)
    volume = sum(gmsh.model.occ.getMass(3, t) for _, t in volumes) if volumes else None
    return pts[used], remap[tris], np.array(face_of), faces, volume


def orient_outward(pts, tris):
    """Make triangle winding consistent across shared edges, then outward."""
    tris = tris.copy()
    edges = {}
    for t, (a, b, c) in enumerate(tris):
        for u, v in ((a, b), (b, c), (c, a)):
            edges.setdefault((min(u, v), max(u, v)), []).append(t)
    seen = np.zeros(len(tris), bool)
    for start in range(len(tris)):
        if seen[start]:
            continue
        seen[start] = True; stack = [start]; comp = [start]
        while stack:
            t = stack.pop(); a, b, c = tris[t]
            for u, v in ((a, b), (b, c), (c, a)):
                for n in edges[(min(u, v), max(u, v))]:
                    if n == t or seen[n]:
                        continue
                    na, nb, nc = tris[n]
                    same = any((x, y) == (u, v) for x, y in ((na, nb), (nb, nc), (nc, na)))
                    if same:  # neighbour runs the shared edge the same way: flip it
                        tris[n] = tris[n][[0, 2, 1]]
                    seen[n] = True; stack.append(n); comp.append(n)
        comp = np.array(comp)
        p = pts[tris[comp]]
        vol = np.einsum('ij,ij->i', p[:, 0], np.cross(p[:, 1], p[:, 2])).sum() / 6
        if vol < 0:
            tris[comp] = tris[comp][:, [0, 2, 1]]
    return tris


def part_mesh_from_dsl(part, values=None):
    with GMSH_LOCK:
        gmsh = _gmsh()
        _gmsh_build(gmsh, part.build(symbols(part, values)))
        pts, tris, face_of, faces, volume = _tessellate(gmsh)
    return pack(part.id, pts, orient_outward(pts, tris), face_of, faces, volume, 'step')


def part_mesh_from_step(step_path, part_id, offset=(0, 0, 0)):
    with GMSH_LOCK:
        gmsh = _gmsh()
        gmsh.model.occ.importShapes(str(step_path)); gmsh.model.occ.synchronize()
        if any(offset):
            gmsh.model.occ.translate(gmsh.model.getEntities(3) or gmsh.model.getEntities(2), *offset)
            gmsh.model.occ.synchronize()
        pts, tris, face_of, faces, volume = _tessellate(gmsh)
        solids = len(gmsh.model.getEntities(3))
    mesh = pack(part_id, pts, orient_outward(pts, tris), face_of, faces, volume, 'step')
    mesh['solids'] = solids
    return mesh








# ── triangle meshes (STL, OBJ, 3MF, GLB, rendered OpenSCAD) ──────────────
def patches(pts, tris, angle=22):
    """Group triangles into smooth patches: the STL stand-in for CAD faces."""
    n = np.cross(pts[tris[:, 1]] - pts[tris[:, 0]], pts[tris[:, 2]] - pts[tris[:, 0]])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-30
    edges = {}
    for t, (a, b, c) in enumerate(tris):
        for u, v in ((a, b), (b, c), (c, a)):
            edges.setdefault((min(u, v), max(u, v)), []).append(t)
    cos = math.cos(math.radians(angle))
    face_of = -np.ones(len(tris), int); count = 0
    for s in range(len(tris)):
        if face_of[s] >= 0:
            continue
        face_of[s] = count; stack = [s]
        while stack:
            t = stack.pop(); a, b, c = tris[t]
            for u, v in ((a, b), (b, c), (c, a)):
                for m in edges[(min(u, v), max(u, v))]:
                    if face_of[m] < 0 and n[m] @ n[s] > cos and n[m] @ n[t] > cos:
                        face_of[m] = count; stack.append(m)
        count += 1
    faces = []
    for f in range(count):
        p = pts[tris[face_of == f]].reshape(-1, 3)
        faces.append({'tag': f + 1, 'bbox': [round(float(v), 4) for v in (*p.min(0), *p.max(0))]})
    return face_of, faces


def part_mesh_from_triangles(pts, tris, part_id, kind='mesh'):
    lo, hi = pts.min(0), pts.max(0)
    pts = pts - np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    oriented = orient_outward(pts, tris)
    face_of, faces = patches(pts, oriented)
    p = pts[oriented]
    volume = float(np.einsum('ij,ij->i', p[:, 0], np.cross(p[:, 1], p[:, 2])).sum() / 6)
    return pack(part_id, pts, oriented, face_of, faces, volume, kind, raw_tris=tris)





def pack(part_id, pts, tris, face_of, faces, volume, kind, raw_tris=None):
    tri_pts = pts[tris]
    areas = np.linalg.norm(np.cross(tri_pts[:, 1] - tri_pts[:, 0], tri_pts[:, 2] - tri_pts[:, 0]), axis=1) / 2
    for i, f in enumerate(faces):
        f['area'] = round(float(areas[face_of == i].sum()), 4)
    return {'id': part_id, 'kind': kind, 'positions': pts.astype(float), 'triangles': tris.astype(np.int64),
            'raw_triangles': raw_tris, 'face_of': face_of.astype(np.int64), 'faces': faces,
            'volume_mm3': None if volume is None else abs(float(volume)),
            'bbox': [float(v) for v in (*pts.min(0), *pts.max(0))]}


def mesh_json(mesh):
    import base64
    b = lambda a, t: base64.b64encode(np.ascontiguousarray(a, dtype=t).tobytes()).decode()
    n = len(mesh['positions'])
    return {'id': mesh['id'], 'kind': mesh['kind'], 'vertex_count': n, 'triangle_count': int(len(mesh['triangles'])),
            'positions': b(mesh['positions'], '<f4'),
            'triangles': b(mesh['triangles'], '<u2' if n < 65536 else '<u4'),
            'index_type': 'uint16' if n < 65536 else 'uint32',
            'face_of': b(mesh['face_of'], '<u2' if len(mesh['faces']) < 65536 else '<u4'),
            'face_index_type': 'uint16' if len(mesh['faces']) < 65536 else 'uint32',
            'faces': mesh['faces'], 'bbox': mesh['bbox'], 'volume_mm3': mesh['volume_mm3'],
            'solids': mesh.get('solids')}


def finger_step():
    import zlib
    from config import DATA
    path = DATA / 'printcheck' / 'rebot-finger.step'
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(zlib.decompress((ROOT / 'models' / 'rebot-finger.step.z').read_bytes()))
    return path


def builtin_mesh(part_id, values=None, cache=True):
    """Preview mesh of a built-in part; default parameters are cached in assets."""
    part = PARTS[part_id]
    key = hashlib.sha1(json.dumps(values or {}, sort_keys=True).encode()).hexdigest()[:10]
    path = PART_ASSETS / f'{part_id}.json' if not values else None
    if cache and path and path.exists():
        return json.loads(path.read_text())
    if part.source == 'step':
        mesh = part_mesh_from_step(finger_step(), part_id)
    else:
        mesh = part_mesh_from_dsl(part, values)
    out = mesh_json(mesh); out['param_key'] = key
    if path:
        PART_ASSETS.mkdir(parents=True, exist_ok=True); path.write_text(json.dumps(out))
    return out


def catalog():
    parts = []
    for p in PARTS.values():
        parts.append({'id': p.id, 'name': p.name, 'blurb': p.blurb, 'story': p.story, 'defaults': p.defaults,
                      'source': p.source, 'marks': resolve_marks(p), 'dims': resolve_dims(p),
                      'params': [vars(q) for q in p.params]})
    return {'parts': parts, 'materials': MATERIALS, 'printers': PRINTERS, 'default_printer': DEFAULT_PRINTER,
            'slicer_defaults': SLICER_DEFAULTS}
