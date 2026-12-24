#!/usr/bin/env python3
"""
livia-open.py (v1.1) — Launcher Linux per aprire file da terminale o file manager ([apri] {}) in una nuova finestra LiViA.
- Codifica in sicurezza spazi, #, &, %, ? e caratteri speciali nell'URL (?file=...).
- Verifica che livia-bridge.py sia in ascolto su 127.0.0.1:41937 (avviandolo come utente normale se necessario).
- Modalità SUDO automatica in stile sudoedit (live-sync ad ogni :w):
  • Da terminale: 'sudo livia-open /etc/fstab' oppure 'livia-open --sudo /etc/fstab'
  • Da file manager avviato con sudo: eredita automaticamente i privilegi root (euid=0 + SUDO_USER)
  • Chrome/Chromium e livia-bridge.py girano SEMPRE come utente desktop normale (mai come root!).
  • Ogni :w in LiViA viene sincronizzato in tempo reale sul file originale preservando proprietario e permessi.

Installazione manuale rapida:
  mkdir -p ~/.local/bin
  cp scripts/livia-open.py ~/.local/bin/livia-open
  chmod 700 ~/.local/bin/livia-open
  # Per renderlo visibile anche a 'sudo livia-open' (secure_path):
  sudo ln -sf "$HOME/.local/bin/livia-open" /usr/local/bin/livia-open
"""

import glob
import hashlib
import json
import os
import pwd
import secrets
import shutil
import signal
import socket
import stat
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
SUDO_IDLE_TIMEOUT = int(os.environ.get("LIVIA_SUDO_TIMEOUT", "14400"))  # 4 ore di inattività


def is_bridge_listening() -> bool:
    try:
        with socket.create_connection((BRIDGE_HOST, BRIDGE_PORT), timeout=0.15):
            return True
    except OSError:
        return False


def resolve_desktop_user():
    """Individua l'utente desktop reale quando livia-open gira con privilegi root (sudo / pkexec / file manager con sudo)."""
    sudo_user = os.environ.get("SUDO_USER", "").strip()
    if sudo_user and sudo_user != "root":
        try:
            return pwd.getpwnam(sudo_user)
        except KeyError:
            pass

    for env_uid in ("SUDO_UID", "PKEXEC_UID"):
        val = os.environ.get(env_uid, "").strip()
        if val.isdigit() and int(val) > 0:
            try:
                return pwd.getpwuid(int(val))
            except KeyError:
                pass

    xauth = os.environ.get("XAUTHORITY", "").strip()
    if xauth and os.path.exists(xauth):
        try:
            st = os.stat(xauth)
            if st.st_uid > 0:
                return pwd.getpwuid(st.st_uid)
        except Exception:
            pass

    for pattern in ("/tmp/.X11-unix/X*", "/run/user/*"):
        for entry in sorted(glob.glob(pattern)):
            try:
                st = os.stat(entry)
                if st.st_uid >= 1000:
                    return pwd.getpwuid(st.st_uid)
            except Exception:
                continue

    return None


def build_user_env(pw) -> dict:
    """Costruisce un ambiente pulito per eseguire Bridge e Chrome come utente desktop reale."""
    env = dict(os.environ)
    for k in ("SUDO_USER", "SUDO_UID", "SUDO_GID", "SUDO_COMMAND", "PKEXEC_UID"):
        env.pop(k, None)

    env["HOME"] = pw.pw_dir
    env["USER"] = pw.pw_name
    env["LOGNAME"] = pw.pw_name

    runtime_dir = f"/run/user/{pw.pw_uid}"
    if os.path.isdir(runtime_dir):
        env.setdefault("XDG_RUNTIME_DIR", runtime_dir)
        dbus_sock = os.path.join(runtime_dir, "bus")
        if os.path.exists(dbus_sock):
            env.setdefault("DBUS_SESSION_BUS_ADDRESS", f"unix:path={dbus_sock}")

    if not env.get("DISPLAY") and not env.get("WAYLAND_DISPLAY"):
        x_socks = sorted(glob.glob("/tmp/.X11-unix/X*"))
        if x_socks:
            disp_num = os.path.basename(x_socks[0])[1:]
            if disp_num.isdigit():
                env["DISPLAY"] = f":{disp_num}"
        if os.path.isdir(runtime_dir):
            w_socks = sorted(glob.glob(os.path.join(runtime_dir, "wayland-*")))
            w_socks = [w for w in w_socks if not w.endswith(".lock")]
            if w_socks:
                env.setdefault("WAYLAND_DISPLAY", os.path.basename(w_socks[0]))

    if not env.get("XAUTHORITY"):
        cand = os.path.join(pw.pw_dir, ".Xauthority")
        if os.path.exists(cand):
            env["XAUTHORITY"] = cand

    return env


def make_drop_privs_fn(pw):
    def _drop():
        try:
            os.initgroups(pw.pw_name, pw.pw_gid)
        except Exception:
            pass
        os.setgid(pw.pw_gid)
        os.setuid(pw.pw_uid)
    return _drop


def ensure_bridge_running(user_pw=None) -> None:
    if is_bridge_listening():
        return
    home_dir = user_pw.pw_dir if user_pw else os.path.expanduser("~")
    bridge_script = os.path.join(home_dir, ".local", "bin", "livia-bridge.py")
    if not os.path.isfile(bridge_script):
        return
    try:
        kwargs = {
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "start_new_session": True,
        }
        if user_pw and os.geteuid() == 0:
            kwargs["env"] = build_user_env(user_pw)
            kwargs["preexec_fn"] = make_drop_privs_fn(user_pw)
        subprocess.Popen([sys.executable, bridge_script], **kwargs)
        for _ in range(28):
            time.sleep(0.05)
            if is_bridge_listening():
                break
    except Exception:
        pass


def find_browser(user_env=None) -> str:
    env_browser = (user_env or os.environ).get("LIVIA_BROWSER", "").strip()
    search_path = (user_env or os.environ).get("PATH", "") + ":/usr/local/bin:/usr/bin:/bin:/snap/bin"
    if env_browser:
        resolved = shutil.which(env_browser, path=search_path) or env_browser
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
        found = shutil.which(candidate, path=search_path)
        if found:
            return found
    return ""


def normalize_arg_path(raw: str, user_home: str = "") -> str:
    cleaned = raw.strip()
    if cleaned.startswith("file://"):
        cleaned = urllib.parse.unquote(cleaned[7:])
    if user_home and (cleaned == "~" or cleaned.startswith("~/")):
        cleaned = os.path.join(user_home, cleaned[2:])
    else:
        cleaned = os.path.expanduser(cleaned)
    return os.path.abspath(cleaned)


def launch_url(browser: str, url: str, user_pw=None) -> None:
    kwargs = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "start_new_session": True,
    }
    if user_pw and os.geteuid() == 0:
        kwargs["env"] = build_user_env(user_pw)
        kwargs["preexec_fn"] = make_drop_privs_fn(user_pw)
    subprocess.Popen([browser, "--new-window", f"--app={url}"], **kwargs)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_regular_file_nofollow(path: str) -> bytes:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(path, flags)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise RuntimeError("Staging non è un file regolare.")
        chunks = []
        while True:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            chunks.append(chunk)
        return b"".join(chunks)
    finally:
        os.close(fd)


def sync_bytes_to_target(target_path: str, data: bytes, orig_uid: int, orig_gid: int, orig_mode: int) -> None:
    parent = os.path.dirname(target_path)
    if parent and not os.path.exists(parent):
        os.makedirs(parent, exist_ok=True)
    fd = os.open(target_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, orig_mode)
    try:
        view = memoryview(data)
        total = 0
        while total < len(view):
            written = os.write(fd, view[total:])
            if written <= 0:
                break
            total += written
        os.fsync(fd)
        try:
            os.fchown(fd, orig_uid, orig_gid)
        except OSError:
            pass
        try:
            os.fchmod(fd, orig_mode)
        except OSError:
            pass
    finally:
        os.close(fd)


def stop_previous_watcher_for_target(target_real: str, uid: int) -> None:
    for meta_path in glob.glob(f"/tmp/livia-sudo-{uid}-*/.meta.json"):
        try:
            with open(meta_path, "r", encoding="utf-8") as fh:
                meta = json.load(fh)
            if meta.get("target_real") == target_real:
                old_pid = int(meta.get("watcher_pid") or 0)
                if old_pid > 1 and old_pid != os.getpid():
                    try:
                        os.kill(old_pid, signal.SIGTERM)
                    except OSError:
                        pass
                staging_dir = os.path.dirname(meta_path)
                shutil.rmtree(staging_dir, ignore_errors=True)
        except Exception:
            continue


def run_sudo_watcher(meta_path: str) -> int:
    try:
        with open(meta_path, "r", encoding="utf-8") as fh:
            meta = json.load(fh)
    except Exception:
        return 1

    target_path = meta["target_path"]
    staging_path = meta["staging_path"]
    staging_dir = meta["staging_dir"]
    closed_marker = os.path.join(staging_dir, ".closed")
    orig_uid = int(meta["orig_uid"])
    orig_gid = int(meta["orig_gid"])
    orig_mode = int(meta["orig_mode"])
    last_hash = meta.get("last_hash", "")

    try:
        meta["watcher_pid"] = os.getpid()
        with open(meta_path, "w", encoding="utf-8") as fh:
            json.dump(meta, fh)
        os.chmod(meta_path, 0o600)
    except Exception:
        pass

    last_mtime_ns = 0
    last_size = -1
    last_activity = time.monotonic()

    def try_sync_once() -> bool:
        nonlocal last_mtime_ns, last_size, last_hash, last_activity
        if not os.path.exists(staging_path) or os.path.islink(staging_path):
            return False
        st = os.lstat(staging_path)
        if not stat.S_ISREG(st.st_mode):
            return False
        if st.st_mtime_ns == last_mtime_ns and st.st_size == last_size:
            return True
        data = read_regular_file_nofollow(staging_path)
        digest = sha256_bytes(data)
        last_mtime_ns = st.st_mtime_ns
        last_size = st.st_size
        if digest != last_hash:
            sync_bytes_to_target(target_path, data, orig_uid, orig_gid, orig_mode)
            last_hash = digest
            last_activity = time.monotonic()
        return True

    try:
        if os.path.exists(staging_path):
            st0 = os.lstat(staging_path)
            last_mtime_ns = st0.st_mtime_ns
            last_size = st0.st_size
        while True:
            time.sleep(0.25)
            if os.path.exists(closed_marker):
                try:
                    try_sync_once()
                except Exception:
                    pass
                break
            try:
                ok = try_sync_once()
                if not ok:
                    break
            except Exception:
                pass
            if time.monotonic() - last_activity > SUDO_IDLE_TIMEOUT:
                break
    except KeyboardInterrupt:
        pass
    finally:
        try:
            shutil.rmtree(staging_dir, ignore_errors=True)
        except Exception:
            pass
    return 0


def prepare_sudo_staging(abs_target: str, user_pw) -> tuple[str, str]:
    target_real = os.path.realpath(abs_target) if os.path.exists(abs_target) else abs_target
    stop_previous_watcher_for_target(target_real, user_pw.pw_uid)

    if os.path.isdir(abs_target):
        raise IsADirectoryError(f"'{abs_target}' è una cartella, specifica un file.")

    if os.path.exists(abs_target):
        st = os.stat(abs_target)
        orig_uid, orig_gid = st.st_uid, st.st_gid
        orig_mode = stat.S_IMODE(st.st_mode)
        with open(abs_target, "rb") as fh:
            initial_bytes = fh.read()
    else:
        orig_uid, orig_gid = 0, 0
        orig_mode = 0o644
        initial_bytes = b""

    token = secrets.token_hex(8)
    staging_dir = f"/tmp/livia-sudo-{user_pw.pw_uid}-{token}"
    os.makedirs(staging_dir, mode=0o700, exist_ok=False)
    os.chown(staging_dir, user_pw.pw_uid, user_pw.pw_gid)

    basename = os.path.basename(abs_target) or "document.txt"
    staging_path = os.path.join(staging_dir, basename)
    fd = os.open(staging_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(fd, initial_bytes)
        os.fchown(fd, user_pw.pw_uid, user_pw.pw_gid)
        os.fchmod(fd, 0o600)
    finally:
        os.close(fd)

    meta_path = os.path.join(staging_dir, ".meta.json")
    meta = {
        "target_path": abs_target,
        "target_real": target_real,
        "staging_path": staging_path,
        "staging_dir": staging_dir,
        "orig_uid": orig_uid,
        "orig_gid": orig_gid,
        "orig_mode": orig_mode,
        "last_hash": sha256_bytes(initial_bytes),
        "watcher_pid": 0,
    }
    mfd = os.open(meta_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(mfd, json.dumps(meta).encode("utf-8"))
        os.fchown(mfd, 0, 0)
        os.fchmod(mfd, 0o600)
    finally:
        os.close(mfd)

    subprocess.Popen(
        [sys.executable, os.path.abspath(__file__), "--_watch-sudo", meta_path],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    return staging_path, abs_target


def main() -> int:
    if len(sys.argv) >= 3 and sys.argv[1] == "--_watch-sudo":
        return run_sudo_watcher(sys.argv[2])

    raw_args = list(sys.argv[1:])
    want_sudo = False
    file_args = []
    for a in raw_args:
        if a in ("--sudo", "-s"):
            want_sudo = True
        elif a.strip():
            file_args.append(a)

    if want_sudo and os.geteuid() != 0:
        sudo_bin = shutil.which("sudo")
        if not sudo_bin:
            sys.stderr.write("livia-open: comando 'sudo' non trovato.\n")
            return 1
        os.execvp(sudo_bin, [sudo_bin, "-E", sys.executable, os.path.abspath(__file__), *file_args])
        return 0

    is_root = os.geteuid() == 0
    user_pw = resolve_desktop_user() if is_root else None
    if is_root and user_pw is None:
        sys.stderr.write(
            "livia-open: impossibile individuare l'utente desktop non privilegiato (SUDO_USER non trovato).\n"
        )
        return 1

    user_env = build_user_env(user_pw) if user_pw else None
    browser = find_browser(user_env)
    if not browser:
        sys.stderr.write("livia-open: nessun browser Chromium/Chrome trovato (imposta LIVIA_BROWSER).\n")
        return 1

    ensure_bridge_running(user_pw)

    if not file_args:
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}"
        launch_url(browser, f"{LIVIA_ORIGIN}/?win={nonce}", user_pw)
        return 0

    user_home = user_pw.pw_dir if user_pw else ""
    for idx, raw_arg in enumerate(file_args):
        abs_path = normalize_arg_path(raw_arg, user_home)
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}-{idx}"
        if is_root:
            try:
                staging_path, real_target = prepare_sudo_staging(abs_path, user_pw)
            except Exception as exc:
                sys.stderr.write(f"livia-open (sudo): impossibile preparare '{abs_path}': {exc}\n")
                continue
            enc_staging = urllib.parse.quote(staging_path, safe="/")
            enc_target = urllib.parse.quote(real_target, safe="/")
            url = f"{LIVIA_ORIGIN}/?file={enc_staging}&sudoTarget={enc_target}&win={nonce}"
            launch_url(browser, url, user_pw)
        else:
            encoded_path = urllib.parse.quote(abs_path, safe="/")
            url = f"{LIVIA_ORIGIN}/?file={encoded_path}&win={nonce}"
            launch_url(browser, url, None)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
