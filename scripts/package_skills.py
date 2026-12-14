"""Build a deterministic, allowlisted ZIP without site assets or user exports."""
from pathlib import Path
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output" / "fangxin-skills.zip"
EXTRA = ["LICENSE", "CHANGELOG.md", "docs/skills-guide.md", "docs/skill-sync.md"]


def build():
    tracked = subprocess.check_output(
        ["git", "ls-files", "-z", "--", "skills", "examples", *EXTRA], cwd=ROOT
    ).decode("utf-8").strip("\0").split("\0")
    if sum(name.endswith("/SKILL.md") for name in tracked) != 4 or not set(EXTRA) <= set(tracked):
        raise ValueError("Expected four skills, the license and the installation guide in Git")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(OUT, "w") as archive:
        for name in sorted(tracked):
            info = ZipInfo("fangxin-skills/" + name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(OUT) as archive:
        if archive.testzip() is not None:
            raise ValueError("ZIP integrity check failed")
    print(f"{OUT.name}: {len(tracked)} files, {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    build()
