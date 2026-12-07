import logging

from backend.app import create_app
from backend.config import Config
from backend.network import LANServerManager


def main():
    config = Config.from_env()
    application = create_app(config)
    manager = LANServerManager(application, config.server_host, config.server_port)
    try:
        local_server = manager.start()
    except OSError as error:
        logging.getLogger("mylife").error(
            "Không thể khởi động máy chủ tại cổng %s: %s", config.server_port, error
        )
        raise SystemExit(1) from error

    status = manager.status()
    print(f"MyLife is running at {status['local_url']}")
    if status["lan_url"]:
        print(f"MyLife LAN access: {status['lan_url']}")
    elif status["error"]:
        print(f"MyLife LAN access is unavailable: {status['error']}")
    else:
        print("Không tìm thấy IPv4 riêng; MyLife chỉ truy cập được trên máy chủ.")
    try:
        local_server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐang dừng MyLife...")
    finally:
        manager.stop()


if __name__ == "__main__":
    main()
