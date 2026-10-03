"""Preflight MCP server (stdio). Lets Claude, Codex or any MCP client run
3D-printing checks through the local Preflight API.

Start the web server first (./start.ps1). Then register this file as a stdio
MCP server, e.g. `.mcp.json` in this repo for Claude Code, or for Codex:

    [mcp_servers.preflight]
    command = "P:/Github/Preflight3D/.venv/Scripts/python.exe"
    args = ["P:/Github/Preflight3D/app/formcheck_mcp.py"]

Set FORMCHECK_URL if the server is not on http://127.0.0.1:8765.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE = os.environ.get('FORMCHECK_URL', 'http://127.0.0.1:8765').rstrip('/')
PROTOCOL = '2025-06-18'
HEAVY = {'edges', 'field', 'triangles', 'positions', 'data', 'face_of'}


def api(method, path, body=None, raw=None, query=None):
    url = BASE + path + ('?' + urllib.parse.urlencode(query) if query else '')
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    headers = {'Content-Type': 'application/octet-stream' if raw is not None else 'application/json'}
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read()).get('error')
        except Exception:
            msg = str(e)
        raise RuntimeError(msg or f'HTTP {e.code}')
    except urllib.error.URLError:
        raise RuntimeError(f'Preflight server is not running at {BASE}. Start it with ./start.ps1.')


def slim(obj):
    """Drop base64 visual payloads; agents need numbers and verdicts."""
    if isinstance(obj, dict):
        return {k: slim(v) for k, v in obj.items() if k not in HEAVY}
    if isinstance(obj, list):
        return [slim(v) for v in obj]
    return obj


def setup_of(a):
    keys = ('material', 'axis', 'temperature_c', 'printer', 'bed', 'nozzle_mm', 'layer_mm', 'walls', 'infill_pct', 'overhang_deg')
    return {k: a[k] for k in keys if k in a}


SETUP_PROPS = {
    'material': {'type': 'string', 'enum': ['PLA', 'PETG', 'ABS', 'ASA', 'PC']},
    'axis': {'type': 'string', 'enum': ['z', 'y', 'x'], 'description': 'Build direction (layers stack along this axis).'},
    'temperature_c': {'type': 'number', 'minimum': 15, 'maximum': 130, 'description': 'Service temperature in °C.'},
    'printer': {'type': 'string', 'description': 'Printer id from preflight_list_parts (e.g. bambu-x1, prusa-mk4, ender3, custom).'},
    'bed': {'type': 'array', 'items': {'type': 'number'}, 'minItems': 3, 'maxItems': 3, 'description': 'Custom bed X, Y, Z in mm (printer = custom).'},
    'nozzle_mm': {'type': 'number', 'description': 'Nozzle diameter, default 0.4.'},
    'layer_mm': {'type': 'number', 'description': 'Layer height, default 0.2.'},
    'walls': {'type': 'integer', 'description': 'Perimeters, default 3.'},
    'infill_pct': {'type': 'number', 'description': 'Infill percent, default 20.'},
    'overhang_deg': {'type': 'number', 'description': 'Steepest unsupported overhang from vertical, default 45.'},
}
CHECK_IDS = ['watertight', 'walls', 'leak', 'overhang', 'bedfit', 'adhesion', 'softening', 'cost']
ENGINE = {'type': 'string', 'enum': ['calculix'], 'default': 'calculix',
          'description': 'CalculiX runs locally on this computer.'}
ANALYSES = {'type': 'array', 'items': {'type': 'string', 'enum': ['load', 'layer', 'heat']},
            'description': 'Optional FE analyses run by the selected engine. Heat is uniform thermal expansion.'}
MARK = {'type': 'object', 'properties': {
    'kind': {'type': 'string', 'enum': ['fixed', 'bolt', 'load']}, 'label': {'type': 'string'},
    'bbox': {'type': 'array', 'items': {'type': 'number'}, 'minItems': 6, 'maxItems': 6,
             'description': 'Faces fully inside [xmin,ymin,zmin,xmax,ymax,zmax] in part millimetres are selected.'},
    'force_n': {'type': 'number'}, 'dir': {'type': 'array', 'items': {'type': 'number'}}}, 'required': ['kind', 'bbox']}

TOOLS = [
    {'name': 'preflight_list_parts',
     'description': 'List built-in parts, uploaded parts, materials, printers and available checks.',
     'inputSchema': {'type': 'object', 'properties': {}}},
    {'name': 'preflight_upload_part',
     'description': 'Upload a local STEP, STL, OBJ, 3MF, GLB/glTF or OpenSCAD file. Returns its part id, size and default marks.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string', 'description': 'Absolute path to the file.'}}, 'required': ['path']}},
    {'name': 'preflight_check_part',
     'description': 'Run fast local 3D-printing checks (watertight, walls, leak, overhang, bed fit, adhesion, heat softening, cost) and return verdicts.',
     'inputSchema': {'type': 'object', 'properties': {'part': {'type': 'string'}, **SETUP_PROPS,
                     'checks': {'type': 'array', 'items': {'type': 'string', 'enum': CHECK_IDS}},
                     'params': {'type': 'object', 'description': 'Parameter values for parametric parts, e.g. {"wall": 1.4}.'}},
                     'required': ['part']}},
    {'name': 'preflight_compare_materials',
     'description': 'Compare every material for a part: grams, cost, print time and heat-softening margin.',
     'inputSchema': {'type': 'object', 'properties': {'part': {'type': 'string'}, 'temperature_c': SETUP_PROPS['temperature_c'],
                     'axis': SETUP_PROPS['axis']}, 'required': ['part']}},
    {'name': 'preflight_run',
     'description': 'Start print checks plus optional local CalculiX simulations. '
                    'Poll preflight_status, then read preflight_get_result.',
     'inputSchema': {'type': 'object', 'properties': {'part': {'type': 'string'}, **SETUP_PROPS,
                     'checks': {'type': 'array', 'items': {'type': 'string', 'enum': CHECK_IDS}},
                     'engine': ENGINE, 'analyses': ANALYSES,
                     'marks': {'type': 'array', 'items': MARK, 'description': 'Fixed faces, bolt holes and loads. Defaults to the part’s own marks.'},
                     'params': {'type': 'object'}}, 'required': ['part']}},
    {'name': 'preflight_status', 'description': 'Current job status with per-stage progress.',
     'inputSchema': {'type': 'object', 'properties': {'wait_seconds': {'type': 'number', 'description': 'Wait up to this long for the job to finish.'}}}},
    {'name': 'preflight_get_result', 'description': 'Latest result for a part (checks, solver numbers), or its parameter sweep.',
     'inputSchema': {'type': 'object', 'properties': {'part': {'type': 'string'}, 'engine': ENGINE, 'sweep': {'type': 'boolean'}}, 'required': ['part']}},
    {'name': 'preflight_rank_parameters',
     'description': 'Rank a part’s design parameters by expected effect on stiffness per gram (beam-theory heuristic).',
     'inputSchema': {'type': 'object', 'properties': {'part': {'type': 'string'}}, 'required': ['part']}},
    {'name': 'preflight_sweep',
     'description': 'Sweep one parameter over up to five values: print checks plus solver stress/flex if analyses is set. CalculiX is the default engine. '
                    'Returns a recommendation: the lightest value with safety factor ≥ 2.',
     'inputSchema': {'type': 'object', 'properties': {'part': {'type': 'string'}, 'param': {'type': 'string'},
                     'values': {'type': 'array', 'items': {'type': 'number'}, 'maxItems': 5}, **SETUP_PROPS,
                     'engine': ENGINE, 'analyses': ANALYSES},
                     'required': ['part', 'param', 'values']}},
]


def call(name, a):
    if name == 'preflight_list_parts':
        c = api('GET', '/api/fc/catalog')
        return {'parts': [{k: p[k] for k in ('id', 'name', 'blurb', 'defaults')} | {'params': [q['key'] for q in p['params']]} for p in c['parts']],
                'uploads': [{k: u.get(k) for k in ('id', 'name', 'format')} for u in c['uploads']],
                'materials': {k: {'hdt_c': m['hdt_c'], 'price_kg': m['price_kg'], 'note': m['note']} for k, m in c['materials'].items()},
                'printers': {k: f"{p['name']} ({' × '.join(str(v) for v in p['bed'])} mm)" for k, p in c['printers'].items()},
                'slicer_defaults': c['slicer_defaults'], 'checks': c['checks'], 'engines': c['engines'], 'default_engine': c['default_engine']}
    if name == 'preflight_upload_part':
        path = Path(a['path'])
        if not path.is_file():
            raise RuntimeError(f'No file at {path}')
        r = api('POST', '/api/fc/upload', raw=path.read_bytes(), query={'name': path.name})
        mesh = r.pop('preview')
        return slim({**r, 'triangles': mesh['triangle_count'], 'bbox_mm': mesh['bbox'], 'volume_mm3': mesh['volume_mm3']})
    if name == 'preflight_check_part':
        return slim(api('POST', '/api/fc/check', {'part': a['part'], 'setup': setup_of(a), 'checks': a.get('checks'), 'params': a.get('params')}))
    if name == 'preflight_compare_materials':
        r = api('POST', '/api/fc/check', {'part': a['part'], 'setup': setup_of(a), 'checks': ['cost']})
        T = r['setup']['temperature_c']; mats = api('GET', '/api/fc/catalog')['materials']
        return {'part': a['part'], 'temperature_c': T, 'materials': {
            k: {**{x: round(v, 2) for x, v in est.items()}, 'softening_margin_c': mats[k]['hdt_c'] - T}
            for k, est in r['checks']['cost']['table'].items()}}
    if name == 'preflight_run':
        body = {'part': a['part'], 'setup': setup_of(a), 'engine': a.get('engine', 'calculix'),
                'analyses': a.get('analyses', []), 'params': a.get('params')}
        if 'checks' in a:
            body['checks'] = a['checks']
        if 'marks' in a:
            body['marks'] = a['marks']
        return slim(api('POST', '/api/fc/run', body))
    if name == 'preflight_status':
        deadline = time.time() + min(float(a.get('wait_seconds', 0)), 600)
        while True:
            s = api('GET', '/api/fc/status')
            if s.get('state') != 'running' or time.time() >= deadline:
                return s
            time.sleep(2)
    if name == 'preflight_get_result':
        return slim(api('GET', '/api/fc/result', query={'id': a['part'], 'sweep': '1' if a.get('sweep') else '0',
                                                      **({'engine': a['engine']} if a.get('engine') else {})}))
    if name == 'preflight_rank_parameters':
        return api('GET', '/api/fc/part', query={'id': a['part']})['ranked']
    if name == 'preflight_sweep':
        return slim(api('POST', '/api/fc/run', {'part': a['part'], 'setup': setup_of(a), 'engine': a.get('engine', 'calculix'),
                                                 'analyses': a.get('analyses', []),
                                                 'sweep': {'param': a['param'], 'values': a['values']}}))
    raise RuntimeError(f'Unknown tool {name}')


def reply(mid, result=None, error=None):
    msg = {'jsonrpc': '2.0', 'id': mid}
    msg.update({'error': error} if error else {'result': result})
    sys.stdout.write(json.dumps(msg) + '\n'); sys.stdout.flush()


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            reply(None, error={'code': -32700, 'message': 'Parse error'}); continue
        mid, method, params = msg.get('id'), msg.get('method'), msg.get('params') or {}
        if mid is None:
            continue  # notifications (initialized, cancelled) need no answer
        if method == 'initialize':
            reply(mid, {'protocolVersion': params.get('protocolVersion', PROTOCOL),
                        'capabilities': {'tools': {'listChanged': False}},
                        'serverInfo': {'name': 'preflight3d', 'version': '1.0.0'},
                        'instructions': 'Preflight runs print checks and real local CalculiX simulations. '
                                        'Start with preflight_list_parts; preflight_check_part is instant; preflight_run with analyses '
                                        'is asynchronous, so poll preflight_status (wait_seconds) and then preflight_get_result.'})
        elif method == 'ping':
            reply(mid, {})
        elif method == 'tools/list':
            reply(mid, {'tools': TOOLS})
        elif method == 'tools/call':
            try:
                out = call(params.get('name'), params.get('arguments') or {})
                reply(mid, {'content': [{'type': 'text', 'text': json.dumps(out, indent=1, ensure_ascii=False)}],
                            'structuredContent': out if isinstance(out, dict) else {'items': out}})
            except Exception as exc:
                reply(mid, {'content': [{'type': 'text', 'text': f'Error: {exc}'}], 'isError': True})
        else:
            reply(mid, error={'code': -32601, 'message': f'Method not found: {method}'})


if __name__ == '__main__':
    main()
