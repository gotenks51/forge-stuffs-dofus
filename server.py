"""Dofus Stuff : sert le site et le calcul exact sur ton PC.

Lancement :  python server.py      puis ouvre http://localhost:8000
Aucune dépendance en plus d'OR-Tools (voir requirements.txt).
"""
import json, os, sys, threading, webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ROOT, 'solver'))
try:  # le calcul exact a besoin d'OR-Tools ; sans lui, le site marche quand même (optimiseur rapide)
    from reqsolve import solve_request  # noqa: E402
    EXACT, WHY = True, ''
except Exception as e:  # ex. WinError 4551 : le contrôle intelligent des applications de Windows bloque OR-Tools
    solve_request, EXACT, WHY = None, False, f'{type(e).__name__}: {e}'

PORT = int(os.environ.get('PORT', 8000))
LOCK = threading.Lock()  # un calcul exact à la fois (le solveur utilise déjà 2 cœurs)


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        # le navigateur redemande toujours les fichiers : une mise à jour du site se voit tout de suite
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def __init__(self, *a, **k):
        super().__init__(*a, directory=os.path.join(ROOT, 'web'), **k)

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/api/health':
            return self._json(200, {'ok': True, 'exact': EXACT, 'why': WHY})
        return super().do_GET()

    def do_POST(self):
        if self.path != '/api/solve':
            return self._json(404, {'error': 'inconnu'})
        if not EXACT:
            return self._json(503, {'error': "le calcul exact n'est pas disponible sur ce PC (" + WHY + ')'})
        try:
            n = int(self.headers.get('Content-Length', 0))
            req = json.loads(self.rfile.read(n).decode('utf-8'))
        except Exception:
            return self._json(400, {'error': 'demande illisible'})
        with LOCK:
            try:
                res = solve_request(req, log=lambda s: print(s, flush=True))
            except Exception as e:  # le site affiche le message
                return self._json(500, {'error': str(e)})
        return self._json(200, res)

    def log_message(self, fmt, *args):
        if '/api/' in (args[0] if args else ''):
            super().log_message(fmt, *args)


if __name__ == '__main__':
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    url = f'http://localhost:{PORT}'
    print(f'Dofus Stuff est prêt : {url}  (Ctrl+C pour arrêter)')
    if not EXACT:
        print("\nLe calcul exact est désactivé : OR-Tools n'a pas pu se charger.")
        print('  ' + WHY)
        if '4551' in WHY:
            print("  Windows (« Contrôle intelligent des applications ») bloque les fichiers d'OR-Tools.")
            print('  Le site marche quand même, avec l\'optimiseur rapide (environ 99 % de l\'optimum).')
        print()
    try:
        webbrowser.open(url)
    except Exception:
        pass
    srv.serve_forever()
