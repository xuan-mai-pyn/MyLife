import os
from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIServer, WSGIRequestHandler, make_server

from backend.app import create_app
from backend.config import Config


class ThreadedWSGIServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True
    allow_reuse_address = True


class QuietRequestHandler(WSGIRequestHandler):
    def log_message(self, format_string, *args):
        return


def main():
    config = Config.from_env()
    host = os.environ.get("MYLIFE_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "4173"))
    application = create_app(config)
    with make_server(host, port, application, server_class=ThreadedWSGIServer, handler_class=QuietRequestHandler) as server:
        print(f"MyLife is running at http://{host}:{port}")
        server.serve_forever()


if __name__ == "__main__":
    main()
