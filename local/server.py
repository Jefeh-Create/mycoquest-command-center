"""Local MycoHub entry point. Run with python local/server.py."""
import argparse
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import secrets
import sqlite3
from urllib.parse import urlsplit
from mimetypes import guess_type

from store import Conflict, Store

ROOT = Path(__file__).resolve().parents[1]
ROUTE = re.compile(r"/api/workspaces/([a-z0-9-]+)(?:/tasks/([a-z0-9-]+)/records)?")
CORRESPONDENCE = re.compile(r"/api/workspaces/([a-z0-9-]+)/correspondence")
CANDIDATES = re.compile(r"/api/workspaces/([a-z0-9-]+)/candidates")
DIRECTIVE_ACTION = re.compile(
    r"/api/workspaces/([a-z0-9-]+)/directives/(\d+)/(revisions|approve|dispatch)")
ASSET = re.compile(r"/(?:js|styles|data)/[a-zA-Z0-9_/-]+\.(?:js|css|json)")


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def json(self, status, obj):
        self.respond(status, json.dumps(obj).encode(), "application/json; charset=utf-8")

    def host_ok(self):
        return self.headers.get("Host") == self.server.host

    def do_GET(self):
        if not self.host_ok():
            return self.json(403, {"error": "Use the local MycoHub address"})
        path = urlsplit(self.path).path
        if path == "/api/session":
            return self.json(200, {"token": self.server.token})
        match = ROUTE.fullmatch(path)
        if match and match[2] is None:
            try:
                return self.json(200, self.server.store.workspace(match[1]))
            except KeyError:
                return self.json(404, {"error": "Workspace not found"})
        if path == "/local/workspace.html":
            self.send_response(302)
            self.send_header("Location", "/")
            self.end_headers()
            return
        if path == "/":
            path = "/index.html"
        if path != "/index.html" and not ASSET.fullmatch(path):
            return self.json(404, {"error": "Page not found"})
        file = ROOT / path.lstrip("/")
        if file.resolve() != file or not file.is_file():
            return self.json(404, {"error": "Page not found"})
        body = file.read_bytes()
        if path == "/index.html":
            body = body.replace(b"</head>", b'<meta name="mycohub-local" content="1">\n'
                b'<link rel="stylesheet" href="/styles/workspace.css"></head>', 1)
        self.respond(200, body, guess_type(file.name)[0] or "application/octet-stream")

    def do_POST(self):
        if (not self.host_ok() or self.headers.get("Origin") != f"http://{self.server.host}"
                or self.headers.get("X-MycoHub-Session") != self.server.token):
            return self.json(403, {"error": "Local session required"})
        path = urlsplit(self.path).path
        match = ROUTE.fullmatch(path)
        correspondence = CORRESPONDENCE.fullmatch(path)
        candidates = CANDIDATES.fullmatch(path)
        directive_action = DIRECTIVE_ACTION.fullmatch(path)
        if not correspondence and not candidates and not directive_action and (not match or not match[2]):
            return self.json(404, {"error": "Route not found"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 160000 or self.headers.get_content_type() != "application/json":
                raise ValueError("Expected a bounded JSON request")
            request = json.loads(self.rfile.read(size))
            if correspondence:
                result = self.server.store.correspond(correspondence[1], request)
            elif candidates:
                result = self.server.store.register_candidate(candidates[1], request)
            elif directive_action:
                workspace, directive_id, action = directive_action.groups()
                directive_id = int(directive_id)
                if action == "revisions":
                    result = self.server.store.edit_directive(workspace, directive_id, request)
                elif action == "approve":
                    result = self.server.store.approve_directive(workspace, directive_id, request)
                else:
                    result = self.server.store.record_manual_dispatch(workspace, directive_id, request)
            else:
                result = self.server.store.record(match[1], match[2], request)
        except Conflict as exc:
            return self.json(409, {"error": str(exc)})
        except (json.JSONDecodeError, UnicodeError):
            return self.json(400, {"error": "Invalid JSON"})
        except ValueError as exc:
            return self.json(400, {"error": str(exc)})
        except KeyError as exc:
            return self.json(404, {"error": str(exc).strip("'") or "Record not found"})
        except sqlite3.Error:
            return self.json(503, {"error": "Database write failed. The record was not saved."})
        return self.json(201, {"saved": True, "result": result})


def make_server(port, store):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.host = f"127.0.0.1:{server.server_port}"
    server.token = secrets.token_urlsafe(32)
    server.store = store
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8792)
    parser.add_argument("--backup", type=Path)
    args = parser.parse_args()
    private = Path(os.environ.get("LOCALAPPDATA", Path.home() / ".local" / "share")) / "CreatEXP" / "MycoHub"
    private.mkdir(parents=True, exist_ok=True, mode=0o700)
    configs = [json.loads(path.read_text(encoding="utf-8"))
               for path in sorted((ROOT / "local/workspaces").glob("*.json"))]
    store = Store(private / "phase1.sqlite3", configs)
    if args.backup:
        with args.backup.open("xb"):
            pass
        store.backup(args.backup)
        return
    with make_server(args.port, store) as server:
        print(f"MycoHub: http://{server.host}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
