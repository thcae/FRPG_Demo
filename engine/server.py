#!/usr/bin/env python3
"""Fantasy RPG engine — static file server.

Serves the engine client (HTML/JS/GLB) over HTTP and provides a minimal POST
endpoint for saving / updating map files under engine/maps/.
No dependencies beyond the standard library.
"""
import argparse, json, mimetypes, os, re, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MAPS_DIR = ROOT / 'maps'

MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
}

NAME_RE = re.compile(r'[a-z0-9_-]{1,64}')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _resolve(self, path):
        try:
            rel = path.split('?')[0].split('#')[0]
            rel = rel.lstrip('/')
            if rel == '':
                rel = 'index.html'
            if rel.endswith('/'):
                rel += 'index.html'
            target = (ROOT / rel).resolve()
            if not target.is_relative_to(ROOT):
                return None
            return target
        except Exception:
            return None

    def do_GET(self):
        target = self._resolve(self.path)
        if target is None or not target.exists() or not target.is_file():
            self.send_error(404, 'Not found')
            return
        data = target.read_bytes()
        ctype = MIME.get(target.suffix.lower(), mimetypes.guess_type(str(target))[0] or 'application/octet-stream')
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


    def _index_entry(self, name):
        index_path = MAPS_DIR / 'index.json'
        index = {'maps': []}
        if index_path.exists():
            try:
                existing = json.loads(index_path.read_text())
                if isinstance(existing, dict) and isinstance(existing.get('maps'), list):
                    index['maps'] = existing['maps']
            except Exception:
                pass
        return index

    def _write_index(self, index):
        index_path = MAPS_DIR / 'index.json'
        index_path.write_text(json.dumps(index, indent=2) + '\n')

    def _handle_rename(self, name):
        if not NAME_RE.fullmatch(name):
            self.send_error(400, 'Invalid map name')
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            self.send_error(400, 'Bad Content-Length')
            return
        if length <= 0 or length > 2 * 1024 * 1024:
            self.send_error(400, 'Body too large')
            return
        try:
            body = json.loads(self.rfile.read(length))
        except Exception:
            self.send_error(400, 'Invalid JSON')
            return
        if not isinstance(body, dict):
            self.send_error(400, 'Body must be a JSON object')
            return
        new_name = body.get('name') or body.get('new_name') or ''
        new_name = re.sub(r'[^a-z0-9_-]+', '_', str(new_name).strip().lower()).strip('_')
        if not new_name:
            self.send_error(400, 'Missing new name')
            return
        if not NAME_RE.fullmatch(new_name):
            self.send_error(400, 'Invalid new name')
            return
        target = MAPS_DIR / f'{name}.json'
        if not target.exists():
            self.send_error(404, 'Map not found')
            return
        if new_name == name:
            self.send_error(400, 'New name is identical')
            return
        if (MAPS_DIR / f'{new_name}.json').exists():
            self.send_error(409, 'New name already exists')
            return
        data = json.loads(target.read_text())
        data['name'] = new_name
        if 'title' in body and body.get('title'):
            data['title'] = body.get('title')
        if 'description' in body and body.get('description') is not None:
            data['description'] = body.get('description')
        if 'spawn' not in data:
            data['spawn'] = {'x': 0, 'z': 0}
        if 'placedBuildings' not in data or not isinstance(data.get('placedBuildings'), list):
            data['placedBuildings'] = []
        new_target = MAPS_DIR / f'{new_name}.json'
        new_target.write_text(json.dumps(data, indent=2) + '\n')
        target.unlink()

        index = self._index_entry(name)
        rest = [x for x in index['maps'] if x.get('name') != name]
        rest.append({'name': new_name, 'title': data.get('title') or new_name, 'description': data.get('description', '')})
        self._write_index({'maps': rest})

        out = new_target.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(out)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(out)

    def do_POST(self):
        rel = self.path.split('?')[0].split('#')[0].lstrip('/')
        m_rename = re.fullmatch(r'maps/([^/]+)/rename\.json', rel)
        if m_rename:
            return self._handle_rename(m_rename.group(1))
        m = re.fullmatch(r'maps/([^/]+)\.json', rel)
        if not m:
            self.send_error(404, 'Not found')
            return
        name = m.group(1)
        if not NAME_RE.fullmatch(name):
            self.send_error(400, 'Invalid map name')
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            self.send_error(400, 'Bad Content-Length')
            return
        if length <= 0 or length > 2 * 1024 * 1024:
            self.send_error(400, 'Body too large')
            return
        try:
            body = json.loads(self.rfile.read(length))
        except Exception:
            self.send_error(400, 'Invalid JSON')
            return
        if not isinstance(body, dict):
            self.send_error(400, 'Body must be a JSON object')
            return

        body['name'] = name
        body.setdefault('title', name)
        body.setdefault('description', '')
        if 'spawn' not in body:
            body['spawn'] = {'x': 0, 'z': 0}
        for key in ('placedBuildings',):
            if key not in body or not isinstance(body.get(key), list):
                body[key] = []

        target = MAPS_DIR / f'{name}.json'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(body, indent=2) + '\n')

        # update index.json so the map appears in the selector
        index_path = MAPS_DIR / 'index.json'
        index = {'maps': []}
        if index_path.exists():
            try:
                existing = json.loads(index_path.read_text())
                if isinstance(existing, dict) and isinstance(existing.get('maps'), list):
                    index['maps'] = existing['maps']
            except Exception:
                pass
        entry = {'name': name, 'title': body.get('title') or name, 'description': body.get('description', '')}
        rest = [m for m in index['maps'] if m.get('name') != name]
        index['maps'] = rest + [entry]
        index_path.write_text(json.dumps(index, indent=2) + '\n')

        data = target.read_bytes()
        self.send_response(201)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)



    def do_DELETE(self):
        rel = self.path.split('?')[0].split('#')[0].lstrip('/')
        m = re.fullmatch(r'maps/([^/]+)\.json', rel)
        if not m:
            self.send_error(404, 'Not found')
            return
        name = m.group(1)
        if not NAME_RE.fullmatch(name):
            self.send_error(400, 'Invalid map name')
            return
        target = MAPS_DIR / f'{name}.json'
        existed = target.exists()
        if existed:
            target.unlink()
        index = self._index_entry(name)
        index['maps'] = [x for x in index['maps'] if x.get('name') != name]
        self._write_index(index)
        data = json.dumps({'deleted': name}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

def main():
    ap = argparse.ArgumentParser(description='Fantasy RPG engine static server')
    ap.add_argument('--port', type=int, default=8090)
    ap.add_argument('--host', default='127.0.0.1')
    args = ap.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f'[engine] serving {ROOT} at http://{args.host}:{args.port}/')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('[engine] stopped')


if __name__ == '__main__':
    main()
