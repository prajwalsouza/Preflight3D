"""Local CalculiX adapter. SI units; quadratic solids; orthotropic print material.

Gmsh handles CAD/closed surface meshing. CalculiX handles the actual equilibrium
solve. Original decks, solver logs and result files stay in the local job folder.
"""
from __future__ import annotations

import base64
import os
from pathlib import Path
import re
import shutil
import subprocess
import time
import uuid

import numpy as np

from config import DATA, ROOT, settings
import formcheck_parts as parts

INSTALL = ROOT / 'data' / 'tools' / 'calculix' / 'package' / 'calculix_2.23_4win'
ASSUMPTIONS = [
    'Homogeneous orthotropic solid: weaker build-axis elasticity and layer strength.',
    'Material presets are screening assumptions, not calibrated filament certificates.',
    'Infill, walls and layer height affect print estimates; the FE solid does not resolve toolpaths or voids.',
    'Small-strain linear elasticity; no creep, delamination or deposition/cooling simulation.',
    'Heat case is uniform service-temperature expansion from 20 C, with the same supports.',
]


def binary():
    configured = settings().get('CALCULIX_PATH')
    if configured:
        p = Path(configured).expanduser()
        return str(p.resolve()) if p.is_file() else shutil.which(configured)
    return shutil.which('ccx') or (str(INSTALL / 'ccx_static.exe') if (INSTALL / 'ccx_static.exe').is_file() else None)


def availability():
    return {'id': 'calculix', 'name': 'CalculiX', 'location': 'local', 'available': bool(binary()),
            'default': True, 'analyses': ['load', 'layer', 'heat'],
            'message': 'Ready on this computer' if binary() else 'Run .venv/Scripts/python.exe scripts/install_calculix.py'}


def selected_faces(preview, mark):
    if mark.get('faces') is not None:
        ids = [int(i) for i in mark['faces']]
        if any(i < 0 or i >= len(preview['faces']) for i in ids):
            raise ValueError('A marked face is no longer in this geometry. Mark it again.')
        return ids
    b = np.array(mark['bbox'])
    return [i for i, f in enumerate(preview['faces'])
            if np.all(np.array(f['bbox'][:3]) >= b[:3] - .01)
            and np.all(np.array(f['bbox'][3:]) <= b[3:] + .01)]


def mesh_part(pid, info, values, preview, marks, folder, size_mm=None):
    """Preserve preview face identity when rebuilding CAD or importing a surface."""
    from formcheck import UPLOADS
    with parts.GMSH_LOCK:
        g = parts._gmsh()
        if pid in parts.PARTS:
            p = parts.PARTS[pid]
            if p.source == 'step':
                g.model.occ.importShapes(str(parts.finger_step()))
                g.model.occ.synchronize()
            else:
                parts._gmsh_build(g, p.build(parts.symbols(p, values)))
            face_tags = [f['tag'] for f in preview['faces']]
        elif info['format'] in ('step', 'stp'):
            g.model.occ.importShapes(str(next((UPLOADS / pid).glob('source.*'))))
            g.model.occ.synchronize()
            g.model.occ.translate(g.model.getEntities(3), *preview.get('shift', [0, 0, 0]))
            g.model.occ.synchronize()
            face_tags = [f['tag'] for f in preview['faces']]
        else:
            # Keep each preview patch as its own discrete surface. Mesh the enclosed
            # volume without re-tessellating the supplied surface or changing marks.
            tri = preview['triangles']; pts = preview['positions']
            edges = np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1)
            if not np.all(np.unique(edges, axis=0, return_counts=True)[1] == 2):
                raise ValueError('The local volume solver needs a closed manifold surface. Repair the mesh or upload STEP.')
            face_tags = [g.model.addDiscreteEntity(2) for _ in preview['faces']]
            g.model.mesh.addNodes(2, face_tags[0], np.arange(1, len(pts) + 1), pts.ravel())
            for i, tag in enumerate(face_tags):
                rows = tri[preview['face_of'] == i]
                g.model.mesh.addElementsByType(tag, 2, [], (rows + 1).ravel())
            loop = g.model.geo.addSurfaceLoop(face_tags)
            g.model.geo.addVolume([loop]); g.model.geo.synchronize()
        if len(g.model.getEntities(3)) != 1:
            raise ValueError('Select a single connected solid for a local solve. Separate assemblies need contact constraints.')
        bound = np.array(preview['bbox']); extent = bound[3:] - bound[:3]
        # Imported CAD can contain small radii absent from a bounding-box estimate.
        # The gripper convergence study supports a 2 mm cap for STEP solids.
        cap = 2 if info.get('format') in ('step', 'stp') else 4
        size = float(size_mm or min(max(float(np.linalg.norm(extent)) / 28, .5), cap))
        g.option.setNumber('Mesh.MeshSizeMax', size)
        g.option.setNumber('Mesh.MeshSizeMin', size / 5)
        g.option.setNumber('Mesh.MeshSizeFromCurvature', 18)
        g.option.setNumber('Mesh.Algorithm', 6)
        g.option.setNumber('Mesh.Algorithm3D', 1)
        g.option.setNumber('Mesh.ElementOrder', 1)
        g.model.mesh.generate(3)
        g.model.mesh.setOrder(2)
        validate_mesh(g)
        mesh = extract_mesh(g)
        mesh['size_mm'] = size
        mesh['mark_triangles'] = []
        for mark in marks:
            ids = selected_faces(preview, mark)
            rows = [mesh['surfaces'][face_tags[i]] for i in ids if face_tags[i] in mesh['surfaces']]
            if not rows or not sum(len(r) for r in rows):
                raise ValueError(f'Mark "{mark["label"]}" selects no solver faces. Mark the face again.')
            mesh['mark_triangles'].append(np.concatenate(rows))
        g.write(str(folder / 'mesh.msh'))
        return mesh


def validate_mesh(g):
    """Curved midside nodes can invert otherwise valid linear tetrahedra."""
    tags, _ = g.model.mesh.getElementsByType(11)
    quality = np.asarray(g.model.mesh.getElementQualities(tags, 'minDetJac'))
    if not len(quality):
        raise ValueError('Meshing produced no quadratic solid elements.')
    if np.any(quality <= 0):
        g.model.mesh.optimize('HighOrder')
        quality = np.asarray(g.model.mesh.getElementQualities(tags, 'minDetJac'))
    if not np.isfinite(quality).all() or np.any(quality <= 0):
        raise ValueError('The curved solid mesh contains inverted elements. Repair the geometry or change the mesh size.')


def extract_mesh(g):
    tags, coords, _ = g.model.mesh.getNodes()
    order = np.argsort(tags); tags = tags[order]; points = coords.reshape(-1, 3)[order] * .001
    def indices(a):
        return np.searchsorted(tags, a)
    types, _, groups = g.model.mesh.getElements(3)
    if any(t != 11 for t in types):
        raise ValueError('Expected quadratic tetrahedra (C3D10).')
    # Gmsh edges: 12,23,31,14,34,24. CalculiX: 12,23,31,14,24,34.
    tets = np.concatenate([indices(n).reshape(-1, 10)[:, [0, 1, 2, 3, 4, 5, 6, 7, 9, 8]] for n in groups])
    if len(points) > 180000:
        raise ValueError('This mesh exceeds the local demo limit of 180,000 nodes. Simplify the part or use a coarser mesh.')
    surfaces = {}
    for _, tag in g.model.getEntities(2):
        types, _, groups = g.model.mesh.getElements(2, tag)
        rows = [indices(n).reshape(-1, 6) for t, n in zip(types, groups) if t == 9]
        if rows:
            surfaces[tag] = np.concatenate(rows)
    skin = np.concatenate(list(surfaces.values()))
    return {'points': points, 'tets': tets, 'surfaces': surfaces, 'skin': skin}


def material_cards(profile, axis):
    a = 'xyz'.index(axis)
    e = np.array([profile['e_build'] if i == a else profile['e_plane'] for i in range(3)])
    nu = [.30 * np.sqrt(e[i] / e[j]) for i, j in ((0, 1), (0, 2), (1, 2))]
    shear = [profile['g_build'] if a in pair else profile['g_plane'] for pair in ((0, 1), (0, 2), (1, 2))]
    alpha = [profile['cte_build'] if i == a else profile['cte_plane'] for i in range(3)]
    line = lambda v: ','.join(f'{x:.12g}' for x in v)
    return ['*MATERIAL,NAME=PRINT', '*ELASTIC,TYPE=ENGINEERING CONSTANTS', line([*e, *nu, *shear[:2]]),
            line(shear[2:]), '*DENSITY', str(profile['density']), '*EXPANSION,TYPE=ORTHO,ZERO=20', line(alpha),
            '*SOLID SECTION,ELSET=SOLID,MATERIAL=PRINT']


def boundary_loads(mesh, marks):
    fixed = set(); forces = np.zeros_like(mesh['points'])
    for mark, tris in zip(marks, mesh['mark_triangles']):
        if mark['kind'] != 'load':
            fixed.update(tris.ravel().tolist()); continue
        p = mesh['points'][tris[:, :3]]
        area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2
        if area.sum() <= 0:
            raise ValueError('A load mark has zero area.')
        traction = np.array(mark['dir']) * mark['force_n'] / area.sum()
        # Consistent uniform traction on quadratic triangles: corner integrals
        # vanish; each midside shape function integrates to A/3.
        for j in (3, 4, 5):
            np.add.at(forces, tris[:, j], area[:, None] * traction / 3)
    if len(fixed) < 3 or np.linalg.matrix_rank(mesh['points'][list(fixed)] - mesh['points'][list(fixed)].mean(0), tol=1e-10) < 2:
        raise ValueError('Fix a face with at least three non-collinear nodes to remove rigid-body motion.')
    if np.any(np.linalg.norm(forces[list(fixed)], axis=1) > 1e-12):
        raise ValueError('A load overlaps a fixed face. Use separate support and load faces.')
    return sorted(fixed), forces


def write_deck(path, mesh, profile, axis, fixed, forces=None, temperature=None, modes=None):
    lines = ['*HEADING', 'Preflight / CalculiX / SI units', '*NODE,NSET=ALLN']
    lines += [f'{i+1},' + ','.join(f'{x:.12g}' for x in p) for i, p in enumerate(mesh['points'])]
    lines += ['*ELEMENT,TYPE=C3D10,ELSET=SOLID']
    lines += [f'{i+1},' + ','.join(str(int(n)+1) for n in tet) for i, tet in enumerate(mesh['tets'])]
    lines += material_cards(profile, axis) + ['*NSET,NSET=FIXED']
    lines += [','.join(str(i+1) for i in fixed[n:n+16]) for n in range(0, len(fixed), 16)]
    lines += ['*BOUNDARY', 'FIXED,1,3', '*INITIAL CONDITIONS,TYPE=TEMPERATURE', 'ALLN,20', '*STEP']
    if modes:
        lines += ['*FREQUENCY,SOLVER=SPOOLES', str(int(modes))]
    else:
        lines += ['*STATIC,SOLVER=SPOOLES']
        if temperature is not None:
            lines += ['*TEMPERATURE', f'ALLN,{temperature:.12g}']
        elif forces is not None:
            lines += ['*CLOAD']
            lines += [f'{i+1},{j+1},{forces[i,j]:.12g}' for i, j in zip(*np.nonzero(forces))]
    lines += ['*NODE FILE', 'U', '*EL FILE', 'S']
    if not modes:
        lines += ['*EL PRINT,ELSET=SOLID', 'S', '*NODE PRINT,NSET=FIXED,TOTALS=YES', 'RF']
    lines += ['*END STEP']
    path.write_text('\n'.join(lines) + '\n', encoding='ascii')


def execute(deck, timeout=240):
    exe = binary()
    if not exe:
        raise RuntimeError(availability()['message'])
    threads = max(1, min(8, int(settings().get('CALCULIX_THREADS', '2'))))
    env = {**os.environ, 'OMP_NUM_THREADS': str(threads), 'CCX_NPROC_RESULTS': str(threads),
           'CCX_NPROC_EQUATION_SOLVER': str(threads)}
    start = time.perf_counter()
    try:
        proc = subprocess.run([exe, '-i', deck.stem], cwd=deck.parent, env=env,
                              capture_output=True, text=True, errors='replace', timeout=timeout,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f'CalculiX exceeded {timeout} seconds. Simplify the part or use a coarser mesh.') from exc
    elapsed = time.perf_counter() - start
    log = proc.stdout + '\n' + proc.stderr
    deck.with_suffix('.log').write_text(log, encoding='utf-8')
    if proc.returncode or '*ERROR' in log.upper() or not deck.with_suffix('.frd').exists() or 'Job finished' not in log:
        errors = re.findall(r'\*ERROR[^\n]*(?:\n[^\n]*)?', log, re.I)
        raise RuntimeError('CalculiX failed: ' + ('; '.join(errors) or log[-500:]).strip())
    version = re.search(r'Version\s+([\d.]+)', log)
    return {'solver_time_s': elapsed, 'timing_scope': 'local solver process including file I/O',
            'version': version.group(1) if version else 'unknown', 'threads': threads}


def read_frd(path, n):
    """Read ASCII FRD field records by labels, not guessed stress component order."""
    datasets = []; current = None; labels = []
    for line in path.read_text().splitlines():
        if line.startswith(' -4'):
            current = {'name': line.split()[1], 'values': np.full((n, 6), np.nan)}
            labels = []
        elif current is not None and line.startswith(' -5'):
            labels.append(line.split()[1])
        elif current is not None and line.startswith(' -1'):
            node = int(line[3:13]) - 1
            values = [float(line[i:i+12]) for i in range(13, len(line.rstrip()), 12)]
            current['values'][node, :len(values)] = values
        elif current is not None and line.startswith(' -3'):
            current['labels'] = labels
            datasets.append(current); current = None
    return datasets


def stress_values(dataset):
    names = dataset['labels']; values = dataset['values']
    return values[:, [names.index(k) for k in ('SXX', 'SYY', 'SZZ', 'SXY', 'SYZ', 'SZX')]]


def von_mises(s):
    return np.sqrt(((s[:, 0]-s[:, 1])**2 + (s[:, 1]-s[:, 2])**2 + (s[:, 2]-s[:, 0])**2) / 2
                   + 3 * np.sum(s[:, 3:]**2, axis=1))


def integration_stress(path):
    rows = []; reading = False
    for line in path.read_text().splitlines():
        if line.strip().startswith('stresses (elem, integ.pnt.'):
            reading = True; continue
        if reading:
            chunks = line.split()
            if len(chunks) == 8 and chunks[0].isdigit() and chunks[1].isdigit():
                rows.append([float(v) for v in chunks[2:]])
            elif rows:
                break
    if not rows:
        raise RuntimeError('CalculiX did not return integration-point stresses.')
    out = np.array(rows)
    if not np.isfinite(out).all():
        raise RuntimeError('CalculiX returned non-finite stresses.')
    return out


def field_asset(mesh, fields):
    skin = mesh['skin']; used, inverse = np.unique(skin, return_inverse=True)
    t = inverse.reshape(-1, 6)
    triangles = np.concatenate([t[:, [0, 3, 5]], t[:, [3, 1, 4]], t[:, [5, 4, 2]], t[:, [3, 4, 5]]])
    enc = lambda a, dtype: base64.b64encode(np.ascontiguousarray(a, dtype=dtype).tobytes()).decode()
    payload = {}
    for name, raw in fields.items():
        vector = raw.ndim == 2
        a = raw[used] * (1000 if vector else 1e-6)
        if not np.isfinite(a).all():
            raise RuntimeError(f'Incomplete {name} field from CalculiX.')
        values = np.linalg.norm(a, axis=1) if vector else a
        payload[name] = {'kind': 'vector' if vector else 'scalar', 'unit': 'mm' if vector else 'MPa',
                         'data': enc(a, '<f4'), 'max': float(values.max()), 'min': float(values.min()),
                         'p99': float(np.percentile(np.abs(values), 99))}
    return {'engine': 'calculix', 'vertex_count': len(used), 'triangle_count': len(triangles),
            'positions': enc(mesh['points'][used] * 1000, '<f4'),
            'triangles': enc(triangles, '<u2' if len(used) < 65536 else '<u4'),
            'index_type': 'uint16' if len(used) < 65536 else 'uint32', 'fields': payload}


def run(pid, info, setup, marks, analyses, values, preview, rep, export=True):
    from formcheck import result_path
    from storage import atomic_json
    started = time.perf_counter(); run_id = uuid.uuid4().hex[:12]
    folder = DATA / 'formcheck' / 'calculix' / run_id; folder.mkdir(parents=True)
    rep.stage('cad'); rep.stage('cad', 'done', 'Geometry prepared locally')
    rep.stage('mesh')
    mesh = mesh_part(pid, info, values, preview, marks, folder)
    fixed, forces = boundary_loads(mesh, marks)
    rep.stage('mesh', 'done', f'{len(mesh["tets"]):,} quadratic tetrahedra')
    profile = parts.MATERIALS[setup['material']]
    out = {'engine': 'calculix', 'engine_name': 'CalculiX', 'location': 'local', 'run_id': run_id,
           'mesh_id': run_id, 'element_type': 'C3D10', 'nodes': len(mesh['points']),
           'tetrahedra': len(mesh['tets']), 'mesh_size_mm': mesh['size_mm'], 'assumptions': ASSUMPTIONS,
           'artifacts_dir': str(folder), 'stress_sampling': 'integration points; surface fields averaged at nodes'}
    atomic_json(folder / 'request.json', {'part': pid, 'setup': setup, 'marks': marks, 'analyses': analyses, 'params': values})
    fields = {}
    kinds = (['load'] if 'load' in analyses or 'layer' in analyses else []) + (['heat'] if 'heat' in analyses else [])
    for kind in kinds:
        rep.stage(kind)
        deck = folder / f'{kind}.inp'
        write_deck(deck, mesh, profile, setup['axis'], fixed, forces if kind == 'load' else None,
                   temperature=setup['temperature_c'] if kind == 'heat' else None)
        timing = execute(deck); out['version'] = timing['version']
        data = read_frd(deck.with_suffix('.frd'), len(mesh['points']))
        disp = next(d['values'][:, :3] for d in data if d['name'] == 'DISP')
        if not np.isfinite(disp).all():
            raise RuntimeError('Incomplete displacement field from CalculiX.')
        fields[kind] = disp
        stats = {'simulation_id': run_id + '-' + kind, 'max_displacement_m': float(np.linalg.norm(disp, axis=1).max()),
                 'tetrahedra': len(mesh['tets']), 'dofs': 3 * (len(mesh['points']) - len(fixed)), **timing}
        if kind == 'load':
            stress = stress_values(next(d for d in data if d['name'] == 'STRESS'))
            ips = integration_stress(deck.with_suffix('.dat'))
            force = sum(m['force_n'] for m in marks if m['kind'] == 'load')
            stats.update(max_von_mises_pa=float(von_mises(ips).max()), applied_force_n=force,
                         stiffness_n_per_mm=force / (stats['max_displacement_m'] * 1000) if stats['max_displacement_m'] else None)
            fields['stress'] = von_mises(stress)
            if 'layer' in analyses:
                rep.stage('layer')
                axis = 'xyz'.index(setup['axis']); tension = max(0., float(ips[:, axis].max()))
                out['layer'] = {'simulation_id': stats['simulation_id'], 'max_tension_pa': tension,
                                'interlayer_strength_pa': profile['strength_build'],
                                'safety_factor': profile['strength_build'] / tension if tension > 0 else None}
                fields['layer'] = stress[:, axis]
                rep.stage('layer', 'done', f'Layer tension {tension / 1e6:.3f} MPa')
        else:
            stats['temperature_c'] = setup['temperature_c']
        out[kind] = stats
        rep.stage(kind, 'done', f'{kind.title()} motion {stats["max_displacement_m"] * 1000:.3f} mm')
    if export:
        rep.stage('fields')
        asset = field_asset(mesh, fields)
        path = result_path(pid).with_name(f'{pid}-fields.json')
        path.parent.mkdir(parents=True, exist_ok=True); atomic_json(path, asset)
        atomic_json(folder / 'fields.json', asset)
        out['fields'] = path.name
        rep.stage('fields', 'done')
    out['elapsed_s'] = time.perf_counter() - started
    atomic_json(folder / 'result.json', out)
    return out
