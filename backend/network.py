import ipaddress
import logging
import socket
import threading
from socketserver import ThreadingMixIn
from wsgiref.simple_server import WSGIServer, WSGIRequestHandler, make_server


logger = logging.getLogger("mylife")
RFC1918_NETWORKS = tuple(
    ipaddress.ip_network(network)
    for network in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
)


class ThreadedWSGIServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True
    allow_reuse_address = True


class QuietRequestHandler(WSGIRequestHandler):
    def log_message(self, format_string, *args):
        return


def is_lan_ipv4(address):
    try:
        candidate = ipaddress.ip_address(address)
    except ValueError:
        return False
    return candidate.version == 4 and any(candidate in network for network in RFC1918_NETWORKS)


def detect_lan_ipv4():
    candidates = []
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("192.0.2.1", 9))
        candidates.append(probe.getsockname()[0])
    except OSError:
        pass
    finally:
        probe.close()

    try:
        candidates.extend(
            result[4][0]
            for result in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET, socket.SOCK_STREAM)
        )
    except OSError:
        pass

    return next((address for address in dict.fromkeys(candidates) if is_lan_ipv4(address)), None)


class LANServerManager:
    def __init__(self, application, host, port):
        self.application = application
        self.host = host
        self.port = port
        self.local_server = None
        self.lan_server = None
        self.lan_thread = None
        self.lan_ip = None
        self.error = ""
        self.lock = threading.RLock()

    def start(self):
        self.local_server = self._make_server("127.0.0.1")
        self.application.configure_network(self.status, self.refresh)
        self.refresh()
        return self.local_server

    def _configured_lan_ip(self):
        if self.host.lower() == "auto":
            return detect_lan_ipv4()
        try:
            addresses = socket.getaddrinfo(self.host, None, socket.AF_INET, socket.SOCK_STREAM)
        except OSError:
            return None
        for result in addresses:
            address = result[4][0]
            if address == "127.0.0.1":
                return None
            if is_lan_ipv4(address):
                return address
        return None

    def _make_server(self, address):
        return make_server(
            address,
            self.port,
            self.application,
            server_class=ThreadedWSGIServer,
            handler_class=QuietRequestHandler,
        )

    def _stop_lan_server(self):
        server = self.lan_server
        self.lan_server = None
        self.lan_ip = None
        if server:
            server.shutdown()
            server.server_close()

    def refresh(self):
        with self.lock:
            try:
                address = self._configured_lan_ip()
            except OSError as error:
                address = None
                self.error = f"Không thể xác định địa chỉ mạng nội bộ: {error}"
            else:
                self.error = ""

            if not address:
                self._stop_lan_server()
                if not self.error and self.host.lower() != "auto" and self.host != "127.0.0.1":
                    self.error = "MYLIFE_HOST phải là địa chỉ IPv4 riêng trong mạng LAN."
                return self.status()

            if self.lan_server and self.lan_ip == address:
                return self.status()

            try:
                new_server = self._make_server(address)
            except OSError as error:
                self._stop_lan_server()
                self.error = f"Không thể mở cổng {self.port} trên {address}: {error}"
                logger.warning("%s", self.error)
                return self.status()

            previous_server = self.lan_server
            self.lan_server = new_server
            self.lan_ip = address
            self.lan_thread = threading.Thread(
                target=new_server.serve_forever,
                name="mylife-lan-server",
                daemon=True,
            )
            self.lan_thread.start()
            if previous_server:
                previous_server.shutdown()
                previous_server.server_close()
            return self.status()

    def status(self):
        with self.lock:
            return {
                "status": "online" if self.local_server else "offline",
                "local_url": f"http://127.0.0.1:{self.port}" if self.local_server else None,
                "lan_ip": self.lan_ip,
                "port": self.port,
                "lan_url": f"http://{self.lan_ip}:{self.port}" if self.lan_ip else None,
                "lan_status": "online" if self.lan_server else "offline",
                "error": self.error,
            }

    def stop(self):
        with self.lock:
            self._stop_lan_server()
            if self.local_server:
                self.local_server.shutdown()
                self.local_server.server_close()
                self.local_server = None
