"""Preflight3D jobs: print checks, local CalculiX simulations and parameter sweeps."""
from __future__ import annotations

import hashlib
import json
import math
import re
import shutil
import threading
import time
from pathlib import Path

import numpy as np

import formcheck_checks as checks
import formcheck_formats as formats
import formcheck_parts as parts
from config import DATA, ROOT
from storage import atomic_json

FC = DATA / 'formcheck'
UPLOADS = FC / 'uploads'
RUNS_BUILTIN = ROOT / 'app' / 'assets' / 'runs'
RUNS_UPLOAD = FC / 'runs'
STATUS = FC / 'status.json'
GATE = threading.Lock()
LIVE = {'job': None}            # the running job lives in memory; disk is a best-effort copy
DEFAULT_ENGINE = 'calculix'


def engines():
    from calculix_engine import availability
    return [availability()]

STAGE_LABELS = {
    'read': 'Reading the geometry', 'watertight': 'Checking the surface is closed', 'walls': 'Measuring wall thickness',
    'leak': 'Looking for leak paths', 'overhang': 'Finding overhangs', 'bedfit': 'Fitting it on the bed',
    'adhesion': 'Checking the first layer', 'softening': 'Comparing heat limits', 'cost': 'Estimating filament and time',
    'cad': 'Preparing the local geometry', 'mesh': 'Meshing on this computer', 'load': 'Solving the load case',
    'layer': 'Solving tension across layers', 'heat': 'Solving the heat case', 'fields': 'Preparing solver fields',
}


def utc():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


# ── part storage ─────────────────────────────────────────────────────────
def part_info(pid):
    if pid in parts.PARTS:
        p = parts.PARTS[pid]
        return {'id': pid, 'name': p.name, 'blurb': p.blurb, 'story': p.story, 'source': p.source, 'builtin': True,
                'params': [vars(q) for q in p.params], 'marks': parts.resolve_marks(p), 'dims': parts.resolve_dims(p),
                'defaults': p.defaults, 'format': 'step' if p.source == 'step' else 'parametric CAD'}
    meta = UPLOADS / pid / 'meta.json'
    if not meta.exists():
        raise KeyError(f'Unknown part {pid}')
    return json.loads(meta.read_text())


def save_upload(name, data):
    ext = Path(name).suffix.lower()
    if ext not in formats.ALL_FORMATS:
        raise ValueError(f'Upload a STEP, STL, OBJ, 3MF, GLB/glTF or OpenSCAD file (got {ext or "no extension"})')
    pid = 'u-' + hashlib.sha1(data).hexdigest()[:10]
    folder = UPLOADS / pid; folder.mkdir(parents=True, exist_ok=True)
    (folder / f'source{ext}').write_bytes(data)
    params = formats.scad_params(data.decode('utf-8', 'ignore')) if ext == '.scad' else []
    stem = re.sub(r'[_-]+', ' ', Path(name).stem).strip() or 'Uploaded part'
    meta = {'id': pid, 'name': stem[:60], 'file': Path(name).name[:120], 'format': ext.lstrip('.'),
            'source': 'upload', 'builtin': False, 'params': params, 'uploaded_utc': utc(),
            'marks': [], 'defaults': {'material': 'PETG', 'axis': 'z', 'temperature_c': 30}}
    atomic_json(folder / 'meta.json', meta)
    mesh = load_mesh(pid)          # validates the file now, not at run time
    meta['marks'] = default_upload_marks(mesh)
    atomic_json(folder / 'meta.json', meta)
    return {**meta, 'preview': preview(pid)}


def default_upload_marks(mesh):
    """Fixed bottom faces and a sideways push on the top faces: a sensible start."""
    lo, hi = mesh['bbox'][:3], mesh['bbox'][3:]
    pad = .35
    top_z = hi[2]
    return [
        {'kind': 'fixed', 'label': 'Bed-side face held', 'bbox': [lo[0] - pad, lo[1] - pad, -pad, hi[0] + pad, hi[1] + pad, pad]},
        {'kind': 'load', 'label': 'Side push on the top', 'force_n': 10.0, 'dir': [1, 0, 0],
         'bbox': [lo[0] - pad, lo[1] - pad, top_z - .35, hi[0] + pad, hi[1] + pad, top_z + pad]},
    ]


def _upload_arrays(pid, values=None):
    folder = UPLOADS / pid; meta = json.loads((folder / 'meta.json').read_text())
    src = next(folder.glob('source.*')); ext = src.suffix.lower()
    if ext in formats.CAD_FORMATS:
        mesh = parts.part_mesh_from_step(src, pid)
        lo = mesh['positions'].min(0); hi = mesh['positions'].max(0)
        shift = -np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
        mesh['positions'] = mesh['positions'] + shift
        for f in mesh['faces']:
            f['bbox'] = [round(v + shift[i % 3], 4) for i, v in enumerate(f['bbox'])]
        mesh['bbox'] = [float(v) for v in (*mesh['positions'].min(0), *mesh['positions'].max(0))]
        mesh['shift'] = shift.tolist()
        if not mesh.get('solids'):
            mesh['raw_triangles'] = None
        return mesh
    if ext == '.scad':
        pts, tris = formats.render_scad(src.read_text(encoding='utf-8'), values)
    else:
        pts, tris = formats.read_mesh(src.name, src.read_bytes())
    return parts.part_mesh_from_triangles(pts, tris, pid, kind=meta['format'])


def load_mesh(pid, values=None):
    """Arrays for checks and volume meshing (positions in local millimetres)."""
    key = hashlib.sha1(json.dumps([parts.DSL_VERSION, values or {}], sort_keys=True).encode()).hexdigest()[:10]
    cache = FC / 'meshes' / f'{pid}-{key}.npz'
    if cache.exists():
        z = np.load(cache, allow_pickle=True)
        return z['mesh'].item()
    if pid in parts.PARTS:
        p = parts.PARTS[pid]
        mesh = (parts.part_mesh_from_step(parts.finger_step(), pid)
                if p.source == 'step' else parts.part_mesh_from_dsl(p, values))
    else:
        mesh = _upload_arrays(pid, values)
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cache, mesh=np.array(mesh, dtype=object))
    return mesh


def preview(pid, values=None):
    """Browser mesh. Same arrays the checks use, so highlights line up exactly."""
    out = parts.mesh_json(load_mesh(pid, values))
    if pid in parts.PARTS and values:
        out['dims'] = parts.resolve_dims(parts.PARTS[pid], values)
        out['marks'] = parts.resolve_marks(parts.PARTS[pid], values)
    return out


def list_uploads():
    if not UPLOADS.exists():
        return []
    metas = [json.loads(m.read_text()) for m in UPLOADS.glob('*/meta.json')]
    return sorted(metas, key=lambda m: m.get('uploaded_utc', ''), reverse=True)


# ── status ───────────────────────────────────────────────────────────────
def save_status(job):
    """Persist for restarts. Windows refuses the rename while a reader has the file open, so retry, then give up."""
    for attempt in range(5):
        try:
            atomic_json(STATUS, job); return
        except OSError:
            time.sleep(.05 * (attempt + 1))


def status():
    if LIVE['job'] is not None:
        value = json.loads(json.dumps(LIVE['job']))
    else:
        try:
            value = json.loads(STATUS.read_text()) if STATUS.exists() else {'state': 'idle', 'message': 'Pick a part to begin.'}
        except (OSError, ValueError):
            value = {'state': 'idle', 'message': 'Pick a part to begin.'}
        if value.get('state') == 'running':   # left over from a server that stopped mid-job
            value.update(state='error', message='The server restarted during this job. Run it again.')
    value['openscad'] = bool(formats.openscad_binary())
    value['engines'] = engines()
    value['default_engine'] = DEFAULT_ENGINE
    return value


class Reporter:
    def __init__(self, job):
        self.job = job

    def stage(self, sid, state='running', message=None):
        for s in self.job['stages']:
            if s['id'] == sid:
                s['state'] = state
                if message:
                    s['message'] = message[:200]
        self.job['current'] = sid if state == 'running' else self.job.get('current')
        if message:
            self.job['message'] = message[:300]
        self.job['updated_utc'] = utc()
        save_status(self.job)

    def log(self, message):
        self.job['message'] = message[:300]; self.job['updated_utc'] = utc()
        print('Preflight:', message, flush=True)
        save_status(self.job)


def result_path(pid, sweep=False, engine=None):
    if engine:
        if engine not in ('calculix',):
            raise ValueError('Engine must be calculix')
        part_info(pid)
        return FC / 'results' / engine / f'{pid}{"-sweep" if sweep else ""}.json'
    folder = RUNS_BUILTIN if pid in parts.PARTS else RUNS_UPLOAD
    return folder / f'{pid}{"-sweep" if sweep else ""}.json'


def get_result(pid, sweep=False, engine=None):
    path = result_path(pid, sweep, engine)
    if engine and not path.exists():
        latest = get_result(pid, sweep)
        if latest and latest.get('engine') == engine:
            return latest
    return json.loads(path.read_text()) if path.exists() else None


# ── local checks (fast; also used directly by the API and MCP) ───────────
def local_checks(pid, setup, wanted=None, values=None, report=None):
    if report:
        report.stage('read')
    mesh = load_mesh(pid, values)
    if report:
        report.stage('read', 'done')
    out = {}
    for cid in [c for c in checks.CHECKS if wanted is None or c in wanted]:
        if report:
            report.stage(cid)
        out.update(checks.run_checks(mesh, setup, [cid]))
        if report:
            report.stage(cid, 'done', f'{out[cid]["title"]}: {out[cid]["status"]}')
    return mesh, out


# ── jobs ─────────────────────────────────────────────────────────────────
def normalise_setup(setup, info):
    d = info.get('defaults', {})
    sd = parts.SLICER_DEFAULTS
    printer = setup.get('printer', parts.DEFAULT_PRINTER)
    printer = {'bambu': 'bambu-x1', 'prusa': 'prusa-mk4', 'ender': 'ender3', 'voron': 'voron24'}.get(printer, printer)
    s = {'material': setup.get('material', d.get('material', 'PLA')), 'axis': setup.get('axis', d.get('axis', 'z')),
         'temperature_c': float(setup.get('temperature_c', d.get('temperature_c', 30))), 'printer': printer,
         **{k: float(setup.get(k, v)) for k, v in sd.items()}}
    s['walls'] = int(round(s['walls']))
    bed = setup.get('bed') or parts.PRINTERS.get(printer, {}).get('bed')
    if s['material'] not in parts.MATERIALS:
        raise ValueError(f'Material must be one of {", ".join(parts.MATERIALS)}')
    if s['axis'] not in checks.AXES:
        raise ValueError('Build axis must be x, y or z')
    if not 15 <= s['temperature_c'] <= 130:
        raise ValueError('Service temperature must be 15–130 °C')
    if s['printer'] not in parts.PRINTERS:
        raise ValueError('Unknown printer')
    if s['printer'] == 'custom':
        s['bed'] = [float(v) for v in bed]
        if len(s['bed']) != 3 or not all(30 <= v <= 3000 for v in s['bed']):
            raise ValueError('A custom bed needs X, Y and Z between 30 and 3000 mm')
    if not .1 <= s['nozzle_mm'] <= 1.5:
        raise ValueError('Nozzle must be 0.1–1.5 mm')
    if not .04 <= s['layer_mm'] <= .8 * s['nozzle_mm'] + 1e-9:
        raise ValueError('Layer height must be 0.04 mm up to 80% of the nozzle')
    if not 1 <= s['walls'] <= 10:
        raise ValueError('Walls must be 1–10')
    if not 0 <= s['infill_pct'] <= 100:
        raise ValueError('Infill must be 0–100%')
    if not 20 <= s['overhang_deg'] <= 80:
        raise ValueError('Overhang angle must be 20–80°')
    return s


def validate_marks(marks):
    out = []
    for m in marks or []:
        kind = m.get('kind')
        if kind not in ('fixed', 'bolt', 'load'):
            raise ValueError('Each mark is fixed, bolt or load')
        bbox = [float(v) for v in m['bbox']]
        if len(bbox) != 6 or any(not math.isfinite(v) for v in bbox):
            raise ValueError('Each mark needs a 6-number bounding box in mm')
        mark = {'kind': kind, 'label': str(m.get('label', kind))[:60], 'bbox': bbox, 'faces': m.get('faces')}
        if kind == 'load':
            d = np.array(m.get('dir', [0, 0, -1]), float)
            if d.shape != (3,) or not np.isfinite(d).all() or np.linalg.norm(d) < 1e-9:
                raise ValueError('A load needs a direction')
            mark['dir'] = (d / np.linalg.norm(d)).tolist()
            mark['force_n'] = float(m.get('force_n', 10))
            if not 0 < mark['force_n'] <= 5000:
                raise ValueError('Load force must be between 0 and 5000 N')
        out.append(mark)
    return out


def start(request):
    """Run requested physics with the chosen engine; default is always local."""
    pid = request['part']; info = part_info(pid)
    engine = request.get('engine', DEFAULT_ENGINE)
    if engine not in ('calculix',):
        raise ValueError('Engine must be calculix')
    setup = normalise_setup(request.get('setup', {}), info)
    marks = validate_marks(request.get('marks', info.get('marks', [])))
    wanted = [c for c in request.get('checks', list(checks.CHECKS)) if c in checks.CHECKS]
    analyses = request.get('analyses', [])
    if not isinstance(analyses, list) or any(c not in ('load', 'layer', 'heat') for c in analyses):
        raise ValueError('Analyses must be a list of load, layer or heat')
    analyses = list(dict.fromkeys(analyses))
    if analyses and not next(e for e in engines() if e['id'] == engine)['available']:
        raise ValueError(next(e for e in engines() if e['id'] == engine)['message'])
    sweep = request.get('sweep')
    values = {k: float(v) for k, v in (request.get('params') or {}).items()}
    if analyses and not any(m['kind'] in ('fixed', 'bolt') for m in marks):
        raise ValueError('Mark at least one fixed face or bolt hole before solving')
    if ('load' in analyses or 'layer' in analyses) and not any(m['kind'] == 'load' for m in marks):
        raise ValueError('Mark at least one load face for the load case')
    if not GATE.acquire(blocking=False):
        return None
    stages = ['read', *wanted]
    if analyses:
        stages += ['cad', 'mesh', *(['load'] if 'layer' in analyses and 'load' not in analyses else []), *analyses, 'fields']
    labels = {**STAGE_LABELS}
    if engine == 'calculix':
        labels.update(cad='Preparing the local geometry', mesh='Meshing on this computer', fields='Preparing solver fields')
    job = {'state': 'running', 'part': pid, 'name': info['name'], 'started_utc': utc(), 'setup': setup,
           'engine': engine, 'analyses': analyses,
           'stages': [{'id': s, 'label': labels[s], 'state': 'waiting'} for s in stages],
           'message': 'Starting', 'sweep': bool(sweep)}
    LIVE['job'] = job
    save_status(job)
    args = (pid, info, setup, marks, wanted, analyses, values, sweep, job)
    threading.Thread(target=_worker, args=args, daemon=True).start()
    return job


def _worker(pid, info, setup, marks, wanted, analyses, values, sweep, job):
    rep = Reporter(job)
    try:
        # Retain the previous result and its matching fields before replacement.
        previous = get_result(pid, sweep=bool(sweep))
        if previous:
            previous_engine = previous.get('engine')
            if previous_engine:
                archived = result_path(pid, sweep=bool(sweep), engine=previous_engine)
                archived.parent.mkdir(parents=True, exist_ok=True); atomic_json(archived, previous)
                old_fields = result_path(pid).with_name(f'{pid}-fields.json')
                if not sweep and (previous.get('solver') or {}).get('fields') and old_fields.exists():
                    shutil.copyfile(old_fields, archived.with_name(f'{pid}-fields.json'))
        if sweep:
            result = run_sweep(pid, info, setup, marks, analyses, sweep, rep, engine=job['engine'])
            atomic_json(result_path(pid, sweep=True), result)
        else:
            mesh, local = local_checks(pid, setup, wanted, values, rep)
            result = {'part': pid, 'name': info['name'], 'completed_utc': None, 'setup': setup, 'marks': marks,
                      'params': values, 'checks': local, 'engine': job['engine'], 'solver': None}
            if analyses:
                result['solver'] = run_solver(job['engine'], pid, info, setup, marks, analyses, values, mesh, rep)
                fields = result_path(pid).with_name(f'{pid}-fields.json')
                if result['solver'].get('fields') and fields.exists():
                    archive = result_path(pid, engine=job['engine']).with_name(f'{pid}-fields.json')
                    archive.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(fields, archive)
            result['completed_utc'] = utc()
            result_path(pid).parent.mkdir(parents=True, exist_ok=True)
            atomic_json(result_path(pid), result)
        archived = result_path(pid, sweep=bool(sweep), engine=job['engine'])
        archived.parent.mkdir(parents=True, exist_ok=True); atomic_json(archived, result)
        job.update(state='complete', message='All checks complete.', updated_utc=utc())
    except Exception as exc:
        print('Preflight failed:', repr(exc), flush=True)
        for s in job['stages']:
            if s['state'] == 'running':
                s['state'] = 'error'
        msg = str(exc)
        job.update(state='error', message=msg[:400], updated_utc=utc())
    finally:
        try:
            save_status(job)
        finally:
            GATE.release()


def run_solver(engine, *args, **kwargs):
    if engine != DEFAULT_ENGINE:
        raise ValueError('Engine must be calculix')
    from calculix_engine import run
    return run(*args, **kwargs)


def get_fields(pid, engine=None):
    path = result_path(pid, engine=engine).with_name(f'{pid}-fields.json')
    if engine and not path.exists():
        latest = get_result(pid)
        if latest and latest.get('engine') == engine:
            path = result_path(pid).with_name(f'{pid}-fields.json')
    return json.loads(path.read_text()) if path.exists() else None


# ── parameter sweeps ─────────────────────────────────────────────────────
def rank_parameters(pid):
    """Heuristic importance: how strongly each dimension should move stiffness per gram.

    For bending members stiffness grows with thickness³ while mass grows with
    thickness, so thickness-like parameters on the load path rank first.
    """
    info = part_info(pid)
    ranked = []
    for q in info.get('params', []):
        exp = q.get('exponent', 0)
        span = (q['hi'] - q['lo']) / max(q['default'], 1e-9)
        ranked.append({**q, 'score': round(exp * span, 3),
                       'why': q.get('role', '') + (f' · stiffness ∝ size^{exp:g}' if exp else '')})
    return sorted(ranked, key=lambda r: -r['score'])


def run_sweep(pid, info, setup, marks, analyses, sweep, rep, engine=DEFAULT_ENGINE):
    param = sweep['param']; values = [float(v) for v in sweep['values']][:5]
    q = next((p for p in info['params'] if p['key'] == param), None)
    if not q:
        raise ValueError(f'{param} is not a parameter of {info["name"]}')
    rep.job['stages'] = [{'id': f'v{i}', 'label': f'{q["label"]} = {v:g} {q.get("unit", "mm")}', 'state': 'waiting'}
                         for i, v in enumerate(values)]
    rows = []
    for i, v in enumerate(values):
        rep.stage(f'v{i}')
        vals = {param: v}
        mesh, local = local_checks(pid, setup, ['walls', 'leak', 'overhang', 'cost', 'softening'], vals)
        variant_marks = parts.resolve_marks(parts.PARTS[pid], vals) if pid in parts.PARTS else marks
        exp = q.get('exponent') or 0
        row = {'value': v, 'est_stiffness_rel': (v / q['default']) ** exp if exp else None, 'grams': local['cost']['value'], 'cost': local['cost']['table'][setup['material']]['cost'],
               'hours': local['cost']['table'][setup['material']]['hours'], 'min_wall_mm': local['walls']['value'],
               'leak': local['leak']['status'], 'overhang_mm2': local['overhang']['value']}
        if analyses:
            res = run_solver(engine, pid, info, setup, variant_marks, analyses, vals, mesh, rep, export=False)
            ld = res.get('load') or {}; ht = res.get('heat') or {}
            row.update(peak_stress_mpa=(ld.get('max_von_mises_pa') or 0) / 1e6, flex_mm=(ld.get('max_displacement_m') or 0) * 1000,
                       stiffness_n_per_mm=ld.get('stiffness_n_per_mm'), heat_mm=(ht.get('max_displacement_m') or 0) * 1000)
            strength = parts.MATERIALS[setup['material']]['strength_build']
            row['safety_factor'] = strength / (row['peak_stress_mpa'] * 1e6) if row.get('peak_stress_mpa') else None
        rows.append(row)
        rep.stage(f'v{i}', 'done', f'{v:g}: {row["grams"]:.1f} g' + (f', {row["peak_stress_mpa"]:.2f} MPa' if analyses else ''))
    sound = [r for r in rows if r['leak'] != 'fail' and (r['min_wall_mm'] or 0) >= .8]
    if analyses:
        ok = [r for r in sound if (r.get('safety_factor') or 0) >= 2]
        why = 'Lightest option ({g:.1f} g) with an estimated solver safety factor of at least 2 and no leak failure.'
    elif q.get('exponent'):
        ok = [r for r in sound if r['est_stiffness_rel'] >= .999]
        why = ('Lightest option ({g:.1f} g) that keeps beam-theory stiffness at or above the current design. '
               'Add a load simulation to screen strength.')
    else:
        ok = sound
        why = 'Lightest option ({g:.1f} g) with printable walls and no leak failure. This dimension does not drive bending.'
    best = min(ok, key=lambda r: r['grams']) if ok else None
    return {'part': pid, 'param': q, 'setup': setup, 'rows': rows, 'analyses': bool(analyses), 'engine': engine, 'completed_utc': utc(),
            'recommendation': best and {'value': best['value'], 'why': why.format(g=best['grams'])}}
