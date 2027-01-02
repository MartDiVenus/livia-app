#!/usr/bin/env python3
"""
livia-open.py (v1.3) — Launcher Linux per aprire file locali o Google Drive da terminale o file manager ([apri] {} / [x] {id}) in una nuova finestra LiViA.
- Modalità di default (staccata): 'livia-open file.txt' o 'livia-open <drive_id>' apre la finestra sul profilo Chrome principale e libera subito il terminale.
- Modalità Google Drive: 'livia-open -d <id>' (alias: --drive) forza l'apertura su Google Drive tramite ?drive=<id>.
  Senza -d, riconosce automaticamente URL drive.google.com / docs.google.com, prefissi gdrive:/drive:/gdoc: e ID Google Drive puri
  (se esiste un file locale con lo stesso nome nella directory corrente, il file locale ha sempre la precedenza).
- Modalità foreground (bloccante): 'livia-open -f file.txt' (alias: --foreground, --wait) avvia un profilo Chrome temporaneo
  isolato (/tmp/livia-fg-...), collega automaticamente il POSIX Bridge locale e attende la chiusura di tutte le finestre aperte.
  Ideale per script, 'EDITOR="livia-open -f"' e 'sudo livia-open -f /etc/fstab'.
  Premendo Ctrl+C il terminale si libera subito (codice 130) lasciando aperta LiViA; un reaper in background pulisce /tmp alla chiusura.
- Codifica in sicurezza spazi, #, &, %, ? e caratteri speciali nell'URL (?file=... / ?drive=...).
- Verifica che livia-bridge.py sia in ascolto su 127.0.0.1:41937 solo quando si aprono file locali (avviandolo come utente normale se necessario).
- Modalità SUDO automatica in stile sudoedit (live-sync ad ogni :w):
  • Da terminale: 'sudo livia-open /etc/fstab', 'sudo livia-open -f /etc/fstab' oppure 'livia-open -f --sudo /etc/fstab'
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
import re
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
PROFILE_REAPER_MAX_AGE = 7 * 24 * 3600  # 7 giorni max di sicurezza


def is_bridge_listening(port: int = BRIDGE_PORT) -> bool:
    try:
        with socket.create_connection((BRIDGE_HOST, port), timeout=0.15):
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


def read_bridge_credentials(user_home: str = "") -> dict:
    """Legge porta, token e flag Full-FS dallo script locale ~/.local/bin/livia-bridge.py (solo locale)."""
    home_dir = user_home or os.path.expanduser("~")
    bridge_script = os.path.join(home_dir, ".local", "bin", "livia-bridge.py")

    port = BRIDGE_PORT
    token = os.environ.get("LIVIA_BRIDGE_TOKEN", "").strip()
    env_full_fs = os.environ.get("LIVIA_ALLOW_FULL_FS")
    allow_full_fs = True if env_full_fs is None else env_full_fs.strip().lower() in ("1", "true", "yes", "on")

    if os.path.isfile(bridge_script):
        try:
            with open(bridge_script, "r", encoding="utf-8", errors="ignore") as fh:
                src = fh.read(32768)
            if not os.environ.get("LIVIA_BRIDGE_PORT"):
                m_port = re.search(r'PORT\s*=\s*int\(os\.environ\.get\("LIVIA_BRIDGE_PORT",\s*"(\d+)"\)\)', src)
                if m_port:
                    parsed_port = int(m_port.group(1))
                    if 1024 <= parsed_port <= 65535:
                        port = parsed_port
            if not token:
                m_tok = re.search(r'TOKEN\s*=\s*os\.environ\.get\("LIVIA_BRIDGE_TOKEN",\s*"([^"]+)"\)', src)
                if m_tok:
                    token = m_tok.group(1).strip()
            if env_full_fs is None:
                m_fs = re.search(r'ALLOW_FULL_FS\s*=\s*os\.environ\.get\("LIVIA_ALLOW_FULL_FS",\s*"([^"]+)"\)', src)
                if m_fs:
                    allow_full_fs = m_fs.group(1).strip().lower() in ("1", "true", "yes", "on")
        except Exception:
            pass

    return {"port": port, "token": token, "allow_full_fs": allow_full_fs}


def build_bridge_hash(creds: dict) -> str:
    """Costruisce il frammento hash client-side (#...) per autoconfigurare il Bridge nei profili Chrome temporanei."""
    token = (creds.get("token") or "").strip()
    if len(token) < 16:
        return ""
    port = int(creds.get("port") or BRIDGE_PORT)
    full_fs = "1" if creds.get("allow_full_fs", True) else "0"
    enc_token = urllib.parse.quote(token, safe="")
    return f"#bridgePort={port}&bridgeToken={enc_token}&bridgeFullFs={full_fs}"


def ensure_bridge_running(user_pw=None, port: int = BRIDGE_PORT) -> None:
    if is_bridge_listening(port):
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
            if is_bridge_listening(port):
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


def create_temp_profile_dir(user_pw=None) -> str:
    uid = user_pw.pw_uid if user_pw else os.getuid()
    profile_dir = f"/tmp/livia-fg-{uid}-{secrets.token_hex(6)}"
    os.makedirs(profile_dir, mode=0o700, exist_ok=False)
    if user_pw and os.geteuid() == 0:
        os.chown(profile_dir, user_pw.pw_uid, user_pw.pw_gid)
    return profile_dir


def launch_url(browser: str, url: str, user_pw=None, profile_dir: str = "") -> subprocess.Popen:
    kwargs = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "start_new_session": True,
    }
    if user_pw and os.geteuid() == 0:
        kwargs["env"] = build_user_env(user_pw)
        kwargs["preexec_fn"] = make_drop_privs_fn(user_pw)
    cmd = [browser]
    if profile_dir:
        cmd.extend([
            f"--user-data-dir={profile_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-default-apps",
            "--no-service-autorun",
            "--disable-background-mode",
        ])
    cmd.extend(["--new-window", f"--app={url}"])
    return subprocess.Popen(cmd, **kwargs)


def is_pid_running(pid: int) -> bool:
    if pid <= 1:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    proc_stat = f"/proc/{pid}/stat"
    if os.path.exists(proc_stat):
        try:
            with open(proc_stat, "r", encoding="utf-8", errors="ignore") as fh:
                data = fh.read()
            rparen = data.rfind(")")
            if rparen != -1 and len(data) > rparen + 2:
                state = data[rparen + 2]
                if state in ("Z", "X"):
                    return False
        except Exception:
            pass
    return True


def is_safe_temp_profile_path(path: str) -> bool:
    norm = os.path.normpath(path)
    return os.path.dirname(norm) == "/tmp" and os.path.basename(norm).startswith("livia-fg-")


def run_profile_reaper(entries: list) -> int:
    """Attende in background la chiusura dei processi Chrome rimasti aperti dopo Ctrl+C e pulisce /tmp/livia-fg-*."""
    targets = []
    for entry in entries:
        if ":" not in entry:
            continue
        pid_str, prof_dir = entry.split(":", 1)
        if not pid_str.isdigit():
            continue
        pid = int(pid_str)
        if pid > 1 and is_safe_temp_profile_path(prof_dir):
            targets.append((pid, os.path.normpath(prof_dir)))

    if not targets:
        return 0

    started = time.monotonic()
    try:
        while targets and (time.monotonic() - started) < PROFILE_REAPER_MAX_AGE:
            remaining = []
            for pid, prof_dir in targets:
                if is_pid_running(pid):
                    remaining.append((pid, prof_dir))
                else:
                    shutil.rmtree(prof_dir, ignore_errors=True)
            targets = remaining
            if targets:
                time.sleep(1.0)
    except KeyboardInterrupt:
        pass
    return 0


def spawn_profile_reaper(entries: list, user_pw=None) -> None:
    if not entries:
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
        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__), "--_reap-profile", *entries],
            **kwargs,
        )
    except Exception:
        pass


def finalize_sudo_staging(staging_dir: str) -> None:
    """Garantisce che il watcher root completi l'ultimo sync e rimuova lo staging prima che livia-open -f esca."""
    if not staging_dir or not os.path.isdir(staging_dir):
        return
    closed_marker = os.path.join(staging_dir, ".closed")
    if not os.path.exists(closed_marker):
        try:
            with open(closed_marker, "w", encoding="utf-8") as fh:
                fh.write("1")
        except Exception:
            pass
    for _ in range(50):
        if not os.path.exists(staging_dir):
            break
        time.sleep(0.05)


def wait_foreground_sessions(sessions: list, user_pw=None) -> int:
    try:
        while True:
            still_alive = False
            for sess in sessions:
                proc = sess["proc"]
                if proc.poll() is None:
                    still_alive = True
                elif not sess["cleaned"]:
                    finalize_sudo_staging(sess["sudo_staging_dir"])
                    shutil.rmtree(sess["profile_dir"], ignore_errors=True)
                    sess["cleaned"] = True
            if not still_alive:
                break
            time.sleep(0.15)
        return 0
    except KeyboardInterrupt:
        reaper_items = []
        for sess in sessions:
            if sess["cleaned"]:
                continue
            proc = sess["proc"]
            if proc.poll() is not None:
                finalize_sudo_staging(sess["sudo_staging_dir"])
                shutil.rmtree(sess["profile_dir"], ignore_errors=True)
                sess["cleaned"] = True
            else:
                reaper_items.append(f"{proc.pid}:{sess['profile_dir']}")
        if reaper_items:
            spawn_profile_reaper(reaper_items, user_pw)
        sys.stderr.write(
            "\nlivia-open: terminale liberato (LiViA resta aperta; pulizia profilo automatica alla chiusura).\n"
        )
        sys.stderr.flush()
        return 130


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


DRIVE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,120}$")
DRIVE_AUTO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,65}$")
DRIVE_URL_PATH_PATTERNS = (
    re.compile(r"/(?:file|document|spreadsheets|presentation|forms|drawings)/d/([A-Za-z0-9_-]{10,120})(?:[/?#]|$)"),
    re.compile(r"/drive/(?:u/\d+/)?folders/([A-Za-z0-9_-]{10,120})(?:[/?#]|$)"),
    re.compile(r"/d/([A-Za-z0-9_-]{10,120})(?:[/?#]|$)"),
)


def _extract_drive_id_from_url(raw_url: str) -> str | None:
    try:
        parsed = urllib.parse.urlparse(raw_url)
    except Exception:
        return None
    host = (parsed.hostname or "").lower()
    if host not in ("drive.google.com", "docs.google.com") and not (
        host.endswith(".google.com") and ("drive" in host or "docs" in host)
    ):
        return None
    for pat in DRIVE_URL_PATH_PATTERNS:
        m = pat.search(parsed.path or "")
        if m:
            return m.group(1)
    qs = urllib.parse.parse_qs(parsed.query or "")
    for key in ("id", "drive", "gdrive"):
        vals = qs.get(key)
        if vals:
            cand = vals[0].strip()
            if DRIVE_ID_RE.fullmatch(cand):
                return cand
    return None


def _looks_like_bare_drive_id(token: str) -> bool:
    if not DRIVE_AUTO_ID_RE.fullmatch(token):
        return False
    has_digit = any(c.isdigit() for c in token)
    has_upper = any(c.isupper() for c in token)
    has_lower = any(c.islower() for c in token)
    has_sep = ("-" in token) or ("_" in token)
    if has_digit and (has_upper or has_lower):
        return True
    if has_upper and has_lower and (has_sep or len(token) >= 25):
        return True
    return False


def extract_drive_file_id(raw_arg: str, force_drive: bool = False) -> str | None:
    """Estrae l'ID file Google Drive da un argomento CLI (URL, gdrive:<id>, ID puro o forzato con -d/--drive)."""
    cleaned = (raw_arg or "").strip()
    if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ("'", '"'):
        cleaned = cleaned[1:-1].strip()
    if not cleaned:
        return None

    low = cleaned.lower()
    for prefix in ("gdrive:", "drive:", "gdoc:"):
        if low.startswith(prefix):
            rest = cleaned[len(prefix):].strip().lstrip("/")
            if rest.lower().startswith(("http://", "https://")):
                return _extract_drive_id_from_url(rest)
            return rest if DRIVE_ID_RE.fullmatch(rest) else None

    if low.startswith(("http://", "https://")):
        return _extract_drive_id_from_url(cleaned)

    if force_drive:
        return cleaned if DRIVE_ID_RE.fullmatch(cleaned) else None

    # Se l'argomento ha forma di percorso locale o esiste già su disco, il file locale ha sempre precedenza.
    if (
        cleaned.startswith(("/", "./", "../", "~", "file://"))
        or "/" in cleaned
        or "\\" in cleaned
        or "." in cleaned
        or os.path.lexists(cleaned)
    ):
        return None

    if _looks_like_bare_drive_id(cleaned):
        return cleaned
    return None


def parse_cli_args(raw_args: list) -> tuple[bool, bool, bool, bool, list]:
    foreground = False
    want_sudo = False
    force_drive = False
    show_help = False
    file_args = []
    stop_flags = False

    for a in raw_args:
        if stop_flags:
            if a.strip():
                file_args.append(a)
            continue
        if a == "--":
            stop_flags = True
        elif a in ("-f", "--foreground", "--wait"):
            foreground = True
        elif a in ("-s", "--sudo"):
            want_sudo = True
        elif a in ("-d", "--drive"):
            force_drive = True
        elif a in ("-h", "--help"):
            show_help = True
        elif a.startswith("-") and not a.startswith("--") and len(a) > 2 and set(a[1:]).issubset({"f", "s", "d", "h"}):
            if "f" in a[1:]:
                foreground = True
            if "s" in a[1:]:
                want_sudo = True
            if "d" in a[1:]:
                force_drive = True
            if "h" in a[1:]:
                show_help = True
        elif a.strip():
            file_args.append(a)

    return foreground, want_sudo, force_drive, show_help, file_args


def print_usage() -> None:
    sys.stdout.write(
        "Uso: livia-open [opzioni] [--] [file | drive_id | drive_url ...]\n"
        "\n"
        "Opzioni:\n"
        "  -d, --drive               Forza l'apertura come file Google Drive (ID o URL)\n"
        "  -f, --foreground, --wait  Attende la chiusura di tutte le finestre LiViA (profilo Chrome isolato)\n"
        "  -s, --sudo                Apre file locali protetti come root in modalità sudoedit live-sync\n"
        "  -h, --help                Mostra questo messaggio di aiuto\n"
        "\n"
        "Esempi:\n"
        "  livia-open appunti.md                  Apre un file locale (staccato dal terminale)\n"
        "  livia-open -f appunti.md               Attende la chiusura (:q / :wq / Alt+F4)\n"
        "  livia-open 1BxiMVs0XRA5nFMdKvBdBZjgm   Apre un file Google Drive (rilevamento automatico ID/URL)\n"
        "  livia-open -d {id}                     Consigliato nei file manager Google Drive (es. tasto [x])\n"
        "  livia-open -f -d {id}                  Apre file Google Drive in modalità foreground bloccante\n"
        "  sudo livia-open -f /etc/fstab          Modifica privilegiata bloccante\n"
        "  EDITOR=\"livia-open -f\" crontab -e      Usa LiViA come editor di terminale\n"
    )


def main() -> int:
    if len(sys.argv) >= 3 and sys.argv[1] == "--_watch-sudo":
        return run_sudo_watcher(sys.argv[2])
    if len(sys.argv) >= 3 and sys.argv[1] == "--_reap-profile":
        return run_profile_reaper(sys.argv[2:])

    foreground, want_sudo, force_drive, show_help, file_args = parse_cli_args(list(sys.argv[1:]))
    if show_help:
        print_usage()
        return 0

    if force_drive and not file_args:
        sys.stderr.write("livia-open: specifica almeno un ID o URL Google Drive dopo -d/--drive.\n")
        return 1

    # Classifica gli argomenti in Google Drive vs Locali prima di avviare bridge o sudo
    classified_targets: list[tuple[str, str]] = []
    invalid_count = 0
    for raw_arg in file_args:
        drive_id = extract_drive_file_id(raw_arg, force_drive=force_drive)
        if drive_id:
            classified_targets.append(("drive", drive_id))
        elif force_drive:
            sys.stderr.write(f"livia-open (-d): ID o URL Google Drive non valido: '{raw_arg}'\n")
            invalid_count += 1
        else:
            classified_targets.append(("local", raw_arg))

    if file_args and not classified_targets:
        return 1

    has_local_targets = any(kind == "local" for kind, _ in classified_targets)

    if want_sudo and os.geteuid() != 0:
        if not has_local_targets and classified_targets:
            sys.stderr.write("livia-open: i file Google Drive non richiedono sudo; apertura come utente normale.\n")
        else:
            sudo_bin = shutil.which("sudo")
            if not sudo_bin:
                sys.stderr.write("livia-open: comando 'sudo' non trovato.\n")
                return 1
            reexec_args = [sudo_bin, "-E", sys.executable, os.path.abspath(__file__)]
            if foreground:
                reexec_args.append("--foreground")
            if file_args:
                reexec_args.append("--")
                reexec_args.extend(file_args)
            os.execvp(sudo_bin, reexec_args)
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

    user_home = user_pw.pw_dir if user_pw else ""
    hash_suffix = ""
    if not classified_targets or has_local_targets:
        creds = read_bridge_credentials(user_home)
        ensure_bridge_running(user_pw, creds["port"])
        hash_suffix = build_bridge_hash(creds) if foreground else ""

    sessions = []

    if not classified_targets:
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}"
        url = f"{LIVIA_ORIGIN}/?win={nonce}{hash_suffix}"
        profile_dir = create_temp_profile_dir(user_pw) if foreground else ""
        proc = launch_url(browser, url, user_pw, profile_dir)
        if foreground:
            sessions.append({
                "proc": proc,
                "profile_dir": profile_dir,
                "sudo_staging_dir": "",
                "cleaned": False,
            })
            return wait_foreground_sessions(sessions, user_pw)
        return 0

    for idx, (kind, value) in enumerate(classified_targets):
        nonce = f"{int(time.time() * 1000)}-{os.getpid()}-{idx}"
        profile_dir = create_temp_profile_dir(user_pw) if foreground else ""
        sudo_staging_dir = ""

        if kind == "drive":
            enc_id = urllib.parse.quote(value, safe="")
            url = f"{LIVIA_ORIGIN}/?drive={enc_id}&win={nonce}"
            if is_root:
                sys.stderr.write("livia-open: apertura Google Drive come utente desktop normale (sudo ignorato).\n")
                proc = launch_url(browser, url, user_pw, profile_dir)
            else:
                proc = launch_url(browser, url, None, profile_dir)
        else:
            abs_path = normalize_arg_path(value, user_home)
            if is_root:
                try:
                    staging_path, real_target = prepare_sudo_staging(abs_path, user_pw)
                    sudo_staging_dir = os.path.dirname(staging_path)
                except Exception as exc:
                    if profile_dir:
                        shutil.rmtree(profile_dir, ignore_errors=True)
                    sys.stderr.write(f"livia-open (sudo): impossibile preparare '{abs_path}': {exc}\n")
                    continue
                enc_staging = urllib.parse.quote(staging_path, safe="/")
                enc_target = urllib.parse.quote(real_target, safe="/")
                url = f"{LIVIA_ORIGIN}/?file={enc_staging}&sudoTarget={enc_target}&win={nonce}{hash_suffix}"
                proc = launch_url(browser, url, user_pw, profile_dir)
            else:
                encoded_path = urllib.parse.quote(abs_path, safe="/")
                url = f"{LIVIA_ORIGIN}/?file={encoded_path}&win={nonce}{hash_suffix}"
                proc = launch_url(browser, url, None, profile_dir)

        if foreground:
            sessions.append({
                "proc": proc,
                "profile_dir": profile_dir,
                "sudo_staging_dir": sudo_staging_dir,
                "cleaned": False,
            })

    if foreground and sessions:
        return wait_foreground_sessions(sessions, user_pw)

    return 1 if invalid_count and not sessions and not classified_targets else 0


if __name__ == "__main__":
    raise SystemExit(main())
