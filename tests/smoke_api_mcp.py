"""Explicit end-to-end smoke test; start the web server first.

Uses real stdio MCP messages and the server's real local solver. FORMCHECK_URL
selects the server, default http://127.0.0.1:8765. This writes a hook result.
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    proc = subprocess.Popen([sys.executable, str(ROOT / 'app/formcheck_mcp.py')],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8')
    counter = 0

    def request(method, params=None):
        nonlocal counter
        counter += 1
        proc.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': counter, 'method': method, 'params': params or {}}) + '\n')
        proc.stdin.flush()
        response = json.loads(proc.stdout.readline())
        assert response.get('id') == counter and 'error' not in response, response
        result = response['result']
        assert not result.get('isError'), result
        return result

    def tool(name, arguments=None):
        return request('tools/call', {'name': name, 'arguments': arguments or {}})['structuredContent']

    try:
        request('initialize', {'protocolVersion': '2025-06-18'})
        listed = request('tools/list')['tools']
        assert len(listed) == 9
        parts = tool('preflight_list_parts')
        assert [e['id'] for e in parts['engines']] == ['calculix']
        assert tool('preflight_status')['state'] != 'running', 'Wait for the existing job first.'
        job = tool('preflight_run', {'part': 'hook', 'material': 'PETG', 'axis': 'y',
                                     'temperature_c': 40, 'analyses': ['load', 'layer', 'heat']})
        assert job['engine'] == 'calculix'
        for _ in range(8):
            status = tool('preflight_status', {'wait_seconds': 30})
            if status['state'] != 'running':
                break
        assert status['state'] == 'complete', status
        result = tool('preflight_get_result', {'part': 'hook'})
        assert result['engine'] == 'calculix' and len(result['checks']) == 8
        solver = result['solver']
        assert set(solver) >= {'load', 'layer', 'heat', 'fields'}
        assert 0 < solver['load']['max_displacement_m'] < .01
        assert solver['load']['applied_force_n'] == 29.4
        print(json.dumps({'mcp': 'passed', 'engine': result['engine'], 'checks': len(result['checks']),
                          'flex_mm': solver['load']['max_displacement_m']*1000,
                          'expansion_mm': solver['heat']['max_displacement_m']*1000}, indent=2))
    finally:
        proc.stdin.close()
        proc.wait(timeout=10)


if __name__ == '__main__':
    main()
