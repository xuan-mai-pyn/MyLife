import os
import socket
import unittest
from unittest.mock import patch

from backend.config import Config
from backend.network import LANServerManager, detect_lan_ipv4, is_lan_ipv4


class DummyApplication:
    def __call__(self, environ, start_response):
        return []

    def configure_network(self, status_provider, refresh_callback):
        self.status_provider = status_provider
        self.refresh_callback = refresh_callback


class NetworkAddressTests(unittest.TestCase):
    def test_only_rfc1918_ipv4_addresses_are_lan_addresses(self):
        for address in ("10.0.0.4", "172.16.0.3", "172.31.255.254", "192.168.1.10"):
            with self.subTest(address=address):
                self.assertTrue(is_lan_ipv4(address))
        for address in ("127.0.0.1", "169.254.1.2", "172.32.0.1", "192.0.2.10", "8.8.8.8", "::1"):
            with self.subTest(address=address):
                self.assertFalse(is_lan_ipv4(address))

    def test_address_detection_uses_route_source_and_ignores_public_addresses(self):
        probe = unittest.mock.Mock()
        probe.getsockname.return_value = ("192.168.1.20", 50000)
        with patch("backend.network.socket.socket", return_value=probe), patch(
            "backend.network.socket.getaddrinfo", return_value=[]
        ):
            self.assertEqual(detect_lan_ipv4(), "192.168.1.20")
        probe.connect.assert_called_once_with(("192.0.2.1", 9))
        probe.close.assert_called_once()

    def test_port_must_be_a_valid_tcp_port(self):
        with patch.dict(os.environ, {"PORT": "65536"}):
            with self.assertRaisesRegex(ValueError, "PORT"):
                Config.from_env()

    def test_listener_port_conflict_keeps_localhost_online(self):
        lan_ip = detect_lan_ipv4()
        if not lan_ip:
            self.skipTest("No LAN interface is available")
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            probe.bind((lan_ip, 0))
            probe.listen(1)
            port = probe.getsockname()[1]
            manager = LANServerManager(DummyApplication(), "auto", port)
            with patch("backend.network.detect_lan_ipv4", return_value=lan_ip):
                manager.start()
            state = manager.status()
            self.assertEqual(state["status"], "online")
            self.assertEqual(state["lan_status"], "offline")
            self.assertIn(str(port), state["error"])
            manager.local_server.server_close()
            manager.local_server = None

    def test_missing_lan_address_keeps_localhost_available(self):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        manager = LANServerManager(DummyApplication(), "auto", port)
        with patch("backend.network.detect_lan_ipv4", return_value=None):
            manager.start()
        state = manager.status()
        self.assertEqual(state["status"], "online")
        self.assertEqual(state["lan_status"], "offline")
        self.assertIsNone(state["lan_url"])
        self.assertEqual(state["error"], "")
        manager.local_server.server_close()
        manager.local_server = None

    def test_public_bind_address_is_rejected(self):
        manager = LANServerManager(DummyApplication(), "0.0.0.0", 4173)
        self.assertIsNone(manager._configured_lan_ip())


if __name__ == "__main__":
    unittest.main()
