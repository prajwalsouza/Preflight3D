"""Local modal repeat of published printed PLA Test3-2 using the production CalculiX adapter."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import time

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / 'app'))
import calculix_engine as ccx
import formcheck_parts as parts

EXPERIMENT = np.array([15.25, 98.5, 140.5, 277., 543.5])


def run(size, case='app-pla-z'):
    started = time.perf_counter()
    folder = ROOT / 'data' / 'validation-calculix' / case / f'{size:g}mm'; folder.mkdir(parents=True, exist_ok=True)
    profile = dict(parts.MATERIALS['PLA'])
    if case == 'paper':
        profile.update(e_plane=2.1e9, e_build=2.1e9, g_plane=2.1e9/2.6, g_build=2.1e9/2.6, density=1185)
    source = HERE / 'source/cad/Test3 AR5.0.STEP'
    with parts.GMSH_LOCK:
        g = parts._gmsh()
        solid = g.model.occ.importShapes(str(source))
        clip = g.model.occ.addBox(19, -1, -1, 250, 52, 6)
        trimmed, _ = g.model.occ.intersect(solid, [(3, clip)])
        g.model.occ.translate(trimmed, -19, 0, 0)
        g.model.occ.dilate(trimmed, 0, 0, 0, 246.84/250, 49.64/50, 4.042/4)
        g.model.occ.synchronize()
        g.option.setNumber('Mesh.MeshSizeMax', size)
        g.option.setNumber('Mesh.MeshSizeMin', size/3)
        g.model.mesh.generate(3); g.model.mesh.setOrder(2)
        ccx.validate_mesh(g)
        mesh = ccx.extract_mesh(g)
        g.write(str(folder / 'mesh.msh'))
    fixed = np.flatnonzero(mesh['points'][:, 0] < 1e-8).tolist()
    deck = folder / 'test3.inp'
    ccx.write_deck(deck, mesh, profile, 'z', fixed, modes=10)
    timing = ccx.execute(deck)
    dat = deck.with_suffix('.dat').read_text().split('P A R T I C I P A T I O N')[0]
    frequencies = [float(m.group(1)) for m in re.finditer(r'^\s*\d+\s+\S+\s+\S+\s+(\S+)\s+\S+\s*$', dat, re.M)]
    # Check torsion using opposite displacements at paired points across width;
    # sample nearest nodes at 70% span, away from the cantilever tip zero crossings.
    from scipy.spatial import cKDTree
    tree = cKDTree(mesh['points'])
    targets = [[.24684*.7, y, .004042/2] for y in (0, .04964/2, .04964)]
    ids = tree.query(targets)[1]
    modes = [d for d in ccx.read_frd(deck.with_suffix('.frd'), len(mesh['points'])) if d['name'] == 'DISP']
    signatures = []
    for i, mode in enumerate(modes):
        u = mode['values'][:, :3]; z = u[ids, 2]
        typ = 'in-plane' if np.linalg.norm(u[:, 1]) > np.linalg.norm(u[:, 2]) else ('torsion' if z[0]*z[2] < 0 else 'bending')
        signatures.append({'mode': i+1, 'hz': frequencies[i], 'type': typ})
    bending = [s for s in signatures if s['type'] == 'bending']
    torsion = [s for s in signatures if s['type'] == 'torsion']
    matched = [bending[0], bending[1], torsion[0], bending[2], bending[3]]
    hz = np.array([s['hz'] for s in matched])
    result = {'engine': 'calculix', 'case': case, **timing, 'mesh_size_mm': size, 'nodes': len(mesh['points']),
              'tetrahedra': len(mesh['tets']), 'element_type': 'C3D10', 'dimensions_mm': [246.84,49.64,4.042],
              'material': profile, 'axis': 'z', 'source_step_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
              'modes': signatures, 'matched': matched, 'experimental_hz': EXPERIMENT.tolist(),
              'error_percent': ((hz/EXPERIMENT-1)*100).tolist(),
              'elapsed_s': time.perf_counter()-started, 'artifacts_dir': str(folder),
              'scope': 'Assumed effective clamp x=0 and build Z; no fitted parameters. Homogeneous solid approximation.'}
    out = HERE / 'calculix'; out.mkdir(exist_ok=True)
    (out / f'{case}-{size:g}mm.json').write_text(json.dumps(result, indent=2))
    print(json.dumps({k: result[k] for k in ('mesh_size_mm','nodes','tetrahedra','matched','error_percent','solver_time_s')}, indent=2), flush=True)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--sizes', type=float, nargs='+', default=[4., 3., 2.])
    parser.add_argument('--cases', nargs='+', default=['app-pla-z', 'paper'], choices=['app-pla-z','paper'])
    args = parser.parse_args()
    for case in args.cases:
        for h in args.sizes:
            run(h, case)
