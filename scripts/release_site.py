"""Linux static-site transaction. Runs as the site owner. No root or nginx changes."""
import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import select
import shutil
import signal
import sys
import tarfile
import tempfile


def exchange(left, right):
    # RENAME_EXCHANGE can atomically swap even two nonempty directories.
    swap = ctypes.CDLL(None, use_errno=True).renameat2
    if swap(-100, os.fsencode(left), -100, os.fsencode(right), 2) != 0:
        err = ctypes.get_errno()
        raise OSError(err, f"Cannot exchange site directories: {os.strerror(err)}")


def receive(stream, size, digest, dest):
    if not 0 < size <= 1024 ** 3:
        raise ValueError("Invalid release size")
    with tempfile.TemporaryFile(dir=dest.parent) as data:
        checksum = hashlib.sha256()
        while size:
            block = stream.read(min(size, 1024 ** 2))
            if not block:
                raise ValueError("Truncated upload")
            data.write(block)
            checksum.update(block)
            size -= len(block)
        if checksum.hexdigest() != digest:
            raise ValueError("Incorrect release checksum")
        data.seek(0)
        total = 0
        with tarfile.open(fileobj=data, mode="r:gz") as archive:
            for member in archive:
                name = PurePosixPath(member.name)
                if name.is_absolute() or any(p.startswith(".") for p in name.parts) or "\\" in member.name:
                    raise ValueError("Invalid archive path")
                if member.isdir():
                    continue
                if not member.isfile() or not name.parts:
                    raise ValueError("Only regular files are allowed")
                total += member.size
                if total > 2 * 1024 ** 3:
                    raise ValueError("Expanded release is too large")
                output = dest / name
                output.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as src, output.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
    dest.chmod(0o755)


def entry_script(directory):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError("An existing physical site directory is required")
    for name in ("index.html", "journal/index.html", "data/journal-index.json", "sitemap.xml"):
        if not (directory / name).is_file():
            raise ValueError(f"Missing site file: {name}")
    html = (directory / "index.html").read_text(encoding="utf-8")
    match = re.search(r'src="(/assets/[\w.-]+\.js)"', html)
    if not match or not (directory / match[1][1:]).is_file():
        raise ValueError("Missing application bundle")
    return match[1]


def release_digest(directory):
    """Bind HTTP checks to this candidate, even if the JS filename is reused."""
    index = (directory / "data/journal-index.json").read_bytes()
    newest = json.loads(index)[0]["slug"]
    if not re.fullmatch(r"[a-z0-9-]+", newest):
        raise ValueError("Invalid leading journal slug")
    digest = hashlib.sha256(index)
    for name in ("data/skills.json", "sitemap.xml"):
        digest.update((directory / name).read_bytes())
    for slug in dict.fromkeys((newest, "day-72")):
        data = (directory / "data/journal" / (slug + ".json")).read_bytes()
        entry = json.loads(data)
        if entry.get("slug") != slug or not entry.get("content", "").strip():
            raise ValueError(f"Missing or incorrect article: {slug}")
        digest.update(data)
    return digest.hexdigest()


def directory_id(directory):
    info = directory.stat()
    return f"{info.st_dev}:{info.st_ino}"


def switch(action, site, store, size, checksum):
    previous = store / "previous"
    if action == "deploy":
        candidate = Path(tempfile.mkdtemp(dir=store, prefix="release-"))
    elif action == "rollback":
        name, expected_id = previous.read_text(encoding="ascii").splitlines()
        if not re.fullmatch(r"release-[a-z0-9_]+", name):
            raise ValueError("Invalid backup name")
        candidate = store / name
        if directory_id(candidate) != expected_id:
            raise ValueError("Backup changed or rollback already performed")
    else:
        raise ValueError("Unknown release action")

    # Only an unpublished new candidate may be discarded. If restoration itself
    # fails, the old site stays intact at the printed backup path.
    discard = action == "deploy"
    try:
        if discard:
            receive(sys.stdin.buffer, size, checksum, candidate)
        script, digest = entry_script(candidate), release_digest(candidate)
        old_id, new_id = directory_id(site), directory_id(candidate)
        pointer = store / "previous.new"
        changing_pointer = False
        print(f"Backup location: {candidate}", file=sys.stderr, flush=True)
        # After entering renameat2 the path may already contain the LIVE
        # directory, even if the call itself never returns normally.
        discard = False
        try:
            exchange(site, candidate)
            print(f"READY {script} {digest}", flush=True)
            # The SSH connection holds the lock throughout the HTTP checks.
            if not select.select([sys.stdin], [], [], 180)[0] or sys.stdin.buffer.readline(16) != b"COMMIT\n":
                raise RuntimeError("Health check failed or client disconnected")
            if action == "deploy":
                pointer.write_text(f"{candidate.name}\n{old_id}\n", encoding="ascii")
                changing_pointer = True
                pointer.replace(previous)
            else:
                changing_pointer = True
                previous.unlink()
        except BaseException:
            # If an atomic pointer update completed before interruption, the
            # commit took effect. Do not reverse it on a lost acknowledgement.
            committed = changing_pointer and not (pointer if action == "deploy" else previous).exists()
            if not committed:
                if directory_id(site) == new_id and directory_id(candidate) == old_id:
                    exchange(site, candidate)
                if directory_id(site) == old_id and directory_id(candidate) == new_id:
                    discard = action == "deploy"
                    print("RESTORED", file=sys.stderr, flush=True)
            raise
        print("COMMITTED", flush=True)
    finally:
        if discard:
            shutil.rmtree(candidate)


def main(action, target, size="0", checksum=""):
    os.umask(0o022)
    site = Path(target)
    if not site.is_absolute() or site != site.resolve() or len(site.parts) < 3:
        raise ValueError("Use a physical, absolute site path")
    if not site.is_dir():
        raise ValueError("Expected a physical site directory")
    store = site.parent / ("." + site.name + ".releases")
    store.mkdir(mode=0o700, exist_ok=True)
    if store.is_symlink() or not store.is_dir() or store.stat().st_uid != os.geteuid() or store.stat().st_mode & 0o077:
        raise PermissionError("A private backup directory owned by the deploy account is required")
    with (store / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if action != "rollback":
            entry_script(site)
        if not os.access(site.parent, os.W_OK | os.X_OK):
            raise PermissionError("The deploy account needs write access to the site parent")
        if action == "probe":
            with tempfile.TemporaryDirectory(dir=store) as tmp:
                left, right = Path(tmp, "a"), Path(tmp, "b")
                left.mkdir()
                right.mkdir()
                exchange(left, right)
            print("READY_FOR_DEPLOY")
            return
        switch(action, site, store, int(size), checksum)


if __name__ == "__main__":
    def disconnected(signum, frame):
        raise ConnectionError("Deployment interrupted")

    signal.signal(signal.SIGHUP, disconnected)
    signal.signal(signal.SIGTERM, disconnected)
    main(*sys.argv[1:])
