"""Readers for uploaded part files.

Mesh formats (STL, OBJ, 3MF, GLB/glTF) return triangles in millimetres.
OpenSCAD is the parametric format: its customizer variables become sweepable
parameters, and the OpenSCAD CLI renders each variant to STL.
STEP is handled by gmsh in formcheck_parts.
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import shutil
import struct
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as ET

import numpy as np

MESH_FORMATS = {'.stl', '.obj', '.3mf', '.glb', '.gltf'}
CAD_FORMATS = {'.step', '.stp'}
PARAMETRIC_FORMATS = {'.scad'}
ALL_FORMATS = MESH_FORMATS | CAD_FORMATS | PARAMETRIC_FORMATS


def _weld(tri_pts):
    flat = np.asarray(tri_pts, float).reshape(-1, 3)
    if not len(flat):
        raise ValueError('The file contains no triangles')
    scale = max(float(np.ptp(flat, axis=0).max()), 1e-9)
    keys = np.round(flat / scale * 2e6).astype(np.int64)
    _, first, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    tris = inv.reshape(-1, 3)
    keep = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])
    return flat[first], tris[keep]


def read_stl(data):
    if len(data) >= 84 and len(data) == 84 + struct.unpack('<I', data[80:84])[0] * 50:
        n = struct.unpack('<I', data[80:84])[0]
        rec = np.frombuffer(data, dtype=np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]), count=n, offset=84)
        return _weld(rec['v'])
    text = data.decode('utf-8', 'ignore')
    nums = [list(map(float, line.split()[1:4])) for line in text.splitlines() if line.strip().startswith('vertex')]
    return _weld(np.array(nums, float).reshape(-1, 3, 3))


def read_obj(data):
    verts, tris = [], []
    for line in data.decode('utf-8', 'ignore').splitlines():
        parts = line.split()
        if not parts:
            continue
        if parts[0] == 'v':
            verts.append([float(v) for v in parts[1:4]])
        elif parts[0] == 'f':
            idx = [int(p.split('/')[0]) for p in parts[1:]]
            idx = [i - 1 if i > 0 else len(verts) + i for i in idx]
            tris += [[idx[0], idx[k], idx[k + 1]] for k in range(1, len(idx) - 1)]
    v = np.array(verts, float)
    return _weld(v[np.array(tris, int)])


_3MF_UNITS = {'micron': .001, 'millimeter': 1, 'centimeter': 10, 'inch': 25.4, 'foot': 304.8, 'meter': 1000}


def _3mf_matrix(text):
    if not text:
        return np.eye(4)
    m = [float(v) for v in text.split()]
    out = np.eye(4)
    out[:3, :3] = np.array(m[:9]).reshape(3, 3).T
    out[:3, 3] = m[9:12]
    return out


def read_3mf(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    name = next((n for n in z.namelist() if n.lower().endswith('.model') and '3d/' in n.lower()), None)
    if not name:
        raise ValueError('This 3MF has no 3D model part')
    root = ET.fromstring(z.read(name))
    ns = {'m': root.tag.split('}')[0].strip('{')}
    unit = _3MF_UNITS.get(root.get('unit', 'millimeter'), 1)
    objects = {}
    for obj in root.iterfind('.//m:resources/m:object', ns):
        mesh = obj.find('m:mesh', ns)
        if mesh is not None:
            v = np.array([[float(x.get(k)) for k in 'xyz'] for x in mesh.iterfind('m:vertices/m:vertex', ns)])
            t = np.array([[int(x.get(k)) for k in ('v1', 'v2', 'v3')] for x in mesh.iterfind('m:triangles/m:triangle', ns)])
            objects[obj.get('id')] = ('mesh', v, t)
        else:
            comps = [(c.get('objectid'), _3mf_matrix(c.get('transform'))) for c in obj.iterfind('m:components/m:component', ns)]
            objects[obj.get('id')] = ('comp', comps)

    def emit(oid, M, out):
        o = objects[oid]
        if o[0] == 'mesh':
            v = (np.c_[o[1], np.ones(len(o[1]))] @ M.T)[:, :3]
            out.append(v[o[2]])
        else:
            for cid, cm in o[1]:
                emit(cid, M @ cm, out)

    out = []
    items = list(root.iterfind('.//m:build/m:item', ns)) or [None]
    for item in items:
        if item is None:
            for oid in objects:
                emit(oid, np.eye(4), out)
        else:
            emit(item.get('objectid'), _3mf_matrix(item.get('transform')), out)
    return _weld(np.concatenate(out) * unit)


def _gltf_load(doc, bin_chunk):
    buffers = []
    for b in doc.get('buffers', []):
        uri = b.get('uri')
        if uri is None:
            buffers.append(bin_chunk)
        elif uri.startswith('data:'):
            buffers.append(base64.b64decode(uri.split(',', 1)[1]))
        else:
            raise ValueError('This glTF points to a separate .bin file; upload the .glb version instead')
    comp = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

    def accessor(i):
        a = doc['accessors'][i]; view = doc['bufferViews'][a['bufferView']]
        dt = np.dtype(comp[a['componentType']]); n = width[a['type']]
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = view.get('byteStride') or dt.itemsize * n
        raw = buffers[view['buffer']]
        if stride == dt.itemsize * n:
            arr = np.frombuffer(raw, dt, a['count'] * n, start).reshape(a['count'], n)
        else:
            arr = np.stack([np.frombuffer(raw, dt, n, start + k * stride) for k in range(a['count'])])
        return arr.astype(float)

    def local(node):
        if 'matrix' in node:
            return np.array(node['matrix'], float).reshape(4, 4).T
        M = np.eye(4)
        if 'scale' in node:
            M = np.diag([*node['scale'], 1]) @ M
        if 'rotation' in node:
            x, y, z, w = node['rotation']
            R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
            Rm = np.eye(4); Rm[:3, :3] = R; M = Rm @ M
        if 'translation' in node:
            T = np.eye(4); T[:3, 3] = node['translation']; M = T @ M
        return M

    out = []

    def walk(i, parent):
        node = doc['nodes'][i]; M = parent @ local(node)
        if 'mesh' in node:
            for prim in doc['meshes'][node['mesh']]['primitives']:
                if prim.get('mode', 4) != 4:
                    continue
                v = accessor(prim['attributes']['POSITION'])
                idx = accessor(prim['indices']).astype(int).reshape(-1, 3) if 'indices' in prim else np.arange(len(v)).reshape(-1, 3)
                v = (np.c_[v, np.ones(len(v))] @ M.T)[:, :3]
                out.append(v[idx])
        for c in node.get('children', []):
            walk(c, M)

    scene = doc.get('scenes', [{}])[doc.get('scene', 0)] if doc.get('scenes') else {'nodes': list(range(len(doc.get('nodes', []))))}
    # glTF is Y-up in metres; printing is Z-up in millimetres.
    up = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)
    for i in scene.get('nodes', []):
        walk(i, up)
    if not out:
        raise ValueError('This glTF has no triangle meshes')
    return _weld(np.concatenate(out) * 1000)


def read_glb(data):
    if data[:4] == b'glTF':
        length = struct.unpack('<I', data[8:12])[0]; off = 12; doc = None; bin_chunk = b''
        while off < length:
            clen, ctype = struct.unpack('<II', data[off:off + 8]); chunk = data[off + 8:off + 8 + clen]
            if ctype == 0x4E4F534A: doc = json.loads(chunk)
            elif ctype == 0x004E4942: bin_chunk = chunk
            off += 8 + clen
        return _gltf_load(doc, bin_chunk)
    return _gltf_load(json.loads(data), b'')


def read_mesh(name, data):
    ext = os.path.splitext(name.lower())[1]
    reader = {'.stl': read_stl, '.obj': read_obj, '.3mf': read_3mf, '.glb': read_glb, '.gltf': read_glb}.get(ext)
    if not reader:
        raise ValueError(f'Unsupported mesh format {ext}')
    return reader(data)


# ── OpenSCAD ─────────────────────────────────────────────────────────────
SCAD_PARAM = re.compile(r'^\s*([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)\s*;\s*(?://\s*(?:\[([^\]]*)\])?\s*(.*))?$')


def scad_params(text):
    """Customizer-style top-level numeric variables, stopping at the first module."""
    params = []
    for line in text.splitlines():
        if re.match(r'^\s*(module|function)\b', line) or line.strip().startswith('/* [Hidden] */'):
            break
        m = SCAD_PARAM.match(line)
        if not m:
            continue
        key, val, rng, note = m.group(1), float(m.group(2)), m.group(3), (m.group(4) or '').strip()
        lo, hi = val * .5, val * 1.5
        if rng and ':' in rng:
            nums = [float(v) for v in rng.split(':') if re.match(r'^-?\d+(\.\d+)?$', v.strip())]
            if len(nums) >= 2:
                lo, hi = nums[0], nums[-1]
        params.append({'key': key, 'label': note or key.replace('_', ' '), 'default': val, 'lo': lo, 'hi': hi,
                       'role': 'OpenSCAD customizer variable', 'exponent': 0, 'unit': 'mm'})
    return params


def openscad_binary():
    from config import settings
    for cand in (settings().get('OPENSCAD_PATH'), shutil.which('openscad'),
                 r'C:\Program Files\OpenSCAD\openscad.exe', r'C:\Program Files (x86)\OpenSCAD\openscad.exe'):
        if cand and os.path.exists(cand):
            return cand
    return None


def render_scad(text, values=None, timeout=240):
    exe = openscad_binary()
    if not exe:
        raise RuntimeError('OpenSCAD is not installed. Install it or set OPENSCAD_PATH in .env to render .scad parts.')
    with tempfile.TemporaryDirectory(prefix='formcheck-scad-') as tmp:
        src, out = os.path.join(tmp, 'part.scad'), os.path.join(tmp, 'part.stl')
        open(src, 'w', encoding='utf-8').write(text)
        args = [exe, '-o', out, '--export-format', 'binstl']
        for k, v in (values or {}).items():
            args += ['-D', f'{k}={float(v)}']
        subprocess.run(args + [src], check=True, capture_output=True, timeout=timeout)
        return read_stl(open(out, 'rb').read())
