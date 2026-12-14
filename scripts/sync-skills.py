"""Check standalone skill mirrors. Only --write updates clean local Git clones."""
import argparse
from pathlib import Path
import subprocess
import sys

SOURCE = Path(__file__).resolve().parents[1]
NAMES = ("douyin-account-diagnosis", "geo-doctor", "geo-article-writer")


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args]).decode("utf8").strip()


def plan(root, name, write):
    repo = (root / name).resolve(strict=True)
    base = Path("skills") / name
    if repo.parent != root or Path(git(repo, "rev-parse", "--show-toplevel")).resolve() != repo:
        raise ValueError(f"Not a standalone checkout: {repo}")
    if write:
        url = git(repo, "remote", "get-url", "origin").removesuffix(".git")
        if url not in (f"https://github.com/Fangx-AI/{name}", f"git@github.com:Fangx-AI/{name}"):
            raise ValueError(f"Unexpected origin for {name}")
        if git(repo, "status", "--porcelain") or git(repo, "branch", "--show-current") in ("", "main", "master"):
            raise ValueError(f"Use a clean, dedicated working branch for {name}")
    def tracked(folder):
        return set(filter(None, git(folder, "ls-files", "-z", "--", base.as_posix()).split("\0")))
    source = tracked(SOURCE)
    if not source:
        raise ValueError(f"No tracked source files: {name}")
    existing = tracked(repo)
    extras = existing - source
    if extras:
        raise ValueError(f"{name}: review standalone-only files first: {sorted(extras)}")
    result = []
    for rel in sorted(source):
        src, dest = SOURCE / rel, repo / rel
        if not src.is_file() or src.is_symlink() or dest.resolve() != dest:
            raise ValueError(f"Unexpected path: {rel}")
        new = src.read_bytes().replace(b"\r\n", b"\n")
        if not dest.exists() or dest.read_bytes().replace(b"\r\n", b"\n") != new:
            if dest.name == "LICENSE":
                raise ValueError(f"Review license separately: {rel}")
            if write and dest.exists() and rel not in existing:
                raise ValueError(f"Refusing to replace untracked file: {rel}")
            result.append((dest, new))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=SOURCE.parent)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    changes = [pair for name in NAMES for pair in plan(args.root.resolve(), name, args.write)]
    for dest, data in changes:
        print(dest.relative_to(args.root.resolve()))
        if args.write:
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
    if changes and not args.write:
        sys.exit("Mirror differs. Review, then run with --write on working branches.")
    print(f"{len(changes)} files updated across {len(NAMES)} local mirrors. No remote changes.")


if __name__ == "__main__":
    main()
