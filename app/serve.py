"""Loopback-only Preflight3D web server."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import argparse
import json
import formcheck

ROOT = Path(__file__).resolve().parent
FILES = {'/', '/index.html', '/printcheck.html', '/printcheck.css', '/printcheck.mjs', '/favicon.ico'}

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT),**kwargs)
    def json_response(self,data,status=200):
        body=json.dumps(data).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
    def send_head(self):
        path = urlsplit(self.path).path
        relative = Path(path.lstrip('/'))
        public_asset = (len(relative.parts) == 3 and relative.parts[0] == 'assets'
                        and relative.parts[1] in {'parts', 'runs'} and relative.suffix == '.json')
        if '%' in path or '\\' in path or '..' in relative.parts or (path not in FILES and not public_asset):
            self.send_error(404); return None
        return super().send_head()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in {'/', '/index.html'}:
            self.path = '/printcheck.html'
        if path.startswith('/api/fc/'):
            return self.formcheck_get(path, parse_qs(urlsplit(self.path).query))
        super().do_GET()

    def formcheck_get(self,path,q):
        one=lambda k,d=None:(q.get(k) or [d])[0]
        try:
            if path=='/api/fc/catalog':
                return self.json_response({**formcheck.parts.catalog(),'uploads':formcheck.list_uploads(),
                                           'engines':formcheck.engines(),'default_engine':formcheck.DEFAULT_ENGINE,
                                           'checks':{k:{'title':t,'why':w} for k,(t,w) in formcheck.checks.CHECKS.items()}})
            if path=='/api/fc/status':return self.json_response(formcheck.status())
            if path=='/api/fc/part':
                pid=one('id');values=json.loads(one('params','{}') or '{}')
                return self.json_response({'info':formcheck.part_info(pid),'mesh':formcheck.preview(pid,values or None),
                                           'ranked':formcheck.rank_parameters(pid)})
            if path=='/api/fc/result':
                r=formcheck.get_result(one('id'),sweep=one('sweep')=='1',engine=one('engine'))
                return self.json_response(r) if r else self.json_response({'error':'No result for this part yet'},404)
            if path=='/api/fc/fields':
                r=formcheck.get_fields(one('id'),engine=one('engine'))
                return self.json_response(r) if r else self.json_response({'error':'No solver fields for this part yet'},404)
        except KeyError as exc:return self.json_response({'error':str(exc).strip("'")},404)
        except Exception as exc:return self.json_response({'error':str(exc)[:300]},400)
        return self.json_response({'error':'Not found'},404)
    def formcheck_post(self,path):
        q=parse_qs(urlsplit(self.path).query)
        size=int(self.headers.get('Content-Length',0))
        try:
            if path=='/api/fc/upload':
                if not 0<size<=80*1024*1024:raise ValueError('Upload between 1 byte and 80 MB')
                return self.json_response(formcheck.save_upload((q.get('name') or ['part.stl'])[0],self.rfile.read(size)),201)
            if not 0<size<256*1024:raise ValueError('Invalid request size')
            body=json.loads(self.rfile.read(size))
            if not isinstance(body,dict):raise ValueError('Expected a JSON object')
            if path=='/api/fc/check':
                info=formcheck.part_info(body['part'])
                setup=formcheck.normalise_setup(body.get('setup',{}),info)
                _,res=formcheck.local_checks(body['part'],setup,body.get('checks'),body.get('params'))
                return self.json_response({'part':body['part'],'setup':setup,'checks':res})
            if path=='/api/fc/run':
                if formcheck.status().get('state')=='running':return self.json_response({'error':'A Preflight job is already running'},409)
                job=formcheck.start(body)
                if job is None:return self.json_response({'error':'A Preflight job is already running'},409)
                return self.json_response(job,202)
        except KeyError as exc:return self.json_response({'error':f'Missing or unknown {exc}'},400)
        except (ValueError,TypeError,RuntimeError) as exc:return self.json_response({'error':str(exc)[:400]},400)
        return self.json_response({'error':'Not found'},404)
    def do_POST(self):
        path = urlsplit(self.path).path
        if not path.startswith('/api/fc/'):
            return self.json_response({'error': 'Not found'}, 404)
        origin = self.headers.get('Origin')
        if origin and origin not in {f'http://localhost:{self.server.server_port}', f'http://127.0.0.1:{self.server.server_port}'}:
            return self.json_response({'error': 'Local origin required'}, 403)
        if self.headers.get('Host', '').split(':')[0] not in {'localhost', '127.0.0.1'}:
            return self.json_response({'error': 'Local host required'}, 403)
        return self.formcheck_post(path)

    def end_headers(self):
        self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');super().end_headers()
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript'}

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    print(f'Preflight3D: http://localhost:{args.port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()
