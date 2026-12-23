#!/usr/bin/env python3
"""
livia-open.py — Launcher Linux per aprire file dal file manager ([apri] {}) in una nuova finestra LiViA.
- Codifica in sicurezza spazi, #, &, %, ? e caratteri speciali nell'URL (?file=...).
- Verifica che livia-bridge.py sia in ascolto su 127.0.0.1:41937 (avviandolo in background se necessario).
- Apre ogni file in una nuova finestra standalone LiViA senza sporcare il terminale.

Uso rapido:
  chmod +x scripts/livia-open.py
  cp scripts/livia-open.py ~/.local/bin/livia-open

Nota: puoi generare una versione preconfigurata per l'URL/porta corrente anche da LiViA -> POSIX / ID.
"""

import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.parse

BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = int(os.environ.get("LIVIA_BRIDGE_PORT", "41937"))
LIVIA_ORIGIN = os.environ.get(
    "LIVIA_ORIGIN",
    "https://ais-pre-cx2wjgtullqlljij7htqqx-90238823391.europe-west2.run.app",
).rstrip("/")
BRIDGE_SCRIPT = os.path.expanduser("~/.local/bin/livia-bridge.py")


def is_bridge_listening() -> bool:
    try:
        with socket.create_connection((BRIDGE_HOST, BRIDGE_PORT), timeout=0.15):
            return True
    except OSError:
        return False


def ensure_bridge_running() -> None:
    if is_bridge_listening():
        return
    if not os.path.isfile(BRIDGE_SCRIPT):
        return
    try:
        subprocess.Popen(
            [sys.executable, BRIDGE_SCRIPT],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        for _ in range(24):
            time.sleep(0.05)
            if is_bridge_listening():
                break
    except Exception:
        pass


def find_browser() -> str:
    env_browser = os.environ.get("LIVIA_BROWSER", "").strip()
    if env_browser:
        resolved = shutil.which(env_browser) or env_browser
        if os.path.exists(resolved):
            return resolved
    for candidate in (
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "brave-browser",
        "microsoft-edge",
    ):
        found = shutil.which(candidate)
        if found:
            return found
    return ""


def normalize_arg_path(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("file://"):
        cleaned = urllib.parse.unquote(cleaned[7:])
    return os.path.abspath(os.path.expanduser(cleaned))


def launch_url(browser: str, url: str) -> None:
    subprocess.Popen(
        [browser, "--new-window", f"--app={url}"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )


def main() -> int:
    browser = find_browser()
    if not browser:
        sys.stderr.write("livia-open: nessun browser Chromium/Chrome trovato (imposta LIVIA_BROWSER).\n")
        return 1

    ensure_bridge_running()

    args = [a for a in sys.argv[1:] if a.strip()]
    if not args:
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}"
        launch_url(browser, f"{LIVIA_ORIGIN}/?win={nonce}")
        return 0

    for idx, raw_arg in enumerate(args):
        abs_path = normalize_arg_path(raw_arg)
        encoded_path = urllib.parse.quote(abs_path, safe="/")
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}-{idx}"
        url = f"{LIVIA_ORIGIN}/?file={encoded_path}&win={nonce}"
        launch_url(browser, url)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
