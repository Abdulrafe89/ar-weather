#!/usr/bin/env python3
"""Local development server that refreshes open AR WEATHER tabs after file edits."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import hashlib
import json
import os

ROOT = Path(__file__).resolve().parent
IGNORED = {'.git', 'node_modules', '.gradle', 'build', '__pycache__', '.ar-music-staging'}
RELOAD_SCRIPT = r'''<script>
(() => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister()));
  if ('caches' in window) caches.keys().then(keys => keys.forEach(k => caches.delete(k)));
  let current = null;
  const check = async () => {
    try {
      const response = await fetch('/__live_reload_hash', { cache: 'no-store' });
      const next = await response.text();
      if (current !== null && current !== next) location.reload();
      current = next;
    } catch (_) {}
  };
  check();
  setInterval(check, 1000);
})();
</script>'''


def fingerprint():
    digest = hashlib.sha256()
    for path in sorted(ROOT.rglob('*')):
        if not path.is_file() or any(part in IGNORED for part in path.relative_to(ROOT).parts):
            continue
        try:
            stat = path.stat()
            digest.update(f'{path.relative_to(ROOT)}:{stat.st_mtime_ns}:{stat.st_size}\n'.encode())
        except OSError:
            continue
    return digest.hexdigest()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        route = self.path.split('?', 1)[0]
        if route == '/__live_reload_hash':
            body = fingerprint().encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if route == '/':
            content = (ROOT / 'index.html').read_bytes()
            content = content.replace(b'</body>', RELOAD_SCRIPT.encode() + b'\n</body>')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store, must-revalidate')
            self.send_header('Content-Length', str(len(content)))
            self.end_headers()
            self.wfile.write(content)
            return
        return super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--bind', default='0.0.0.0')
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.bind, args.port), Handler)
    print(f'AR WEATHER live reload server: http://localhost:{args.port}')
    print('Edit a project file and open tabs refresh automatically. Press Ctrl+C to stop.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nServer stopped.')
    finally:
        server.server_close()
