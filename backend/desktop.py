from __future__ import annotations

import os
import socket
import sys
import threading
import time
from pathlib import Path

import uvicorn
import webview

if not getattr(sys, "frozen", False):
    BACKEND_DIR = Path(__file__).resolve().parent
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))

from api.index import app


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_for_server(port: int, timeout: float = 15.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def main() -> None:
    port = find_free_port()
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_config=None,
        access_log=False,
    )
    server = uvicorn.Server(config)

    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    if not wait_for_server(port):
        raise RuntimeError("RailDip backend failed to start.")

    storage_dir = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "RailDip" / "webview"
    storage_dir.mkdir(parents=True, exist_ok=True)

    window = webview.create_window(
        "RailDip",
        url=f"http://127.0.0.1:{port}/",
        width=430,
        height=820,
        min_size=(380, 640),
    )

    def on_closed() -> None:
        server.should_exit = True

    window.events.closed += on_closed
    webview.start(private_mode=False, storage_path=str(storage_dir))
    server.should_exit = True


if __name__ == "__main__":
    main()