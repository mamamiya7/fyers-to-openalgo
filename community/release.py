"""Make reproducible source and unpacked extension ZIPs from an explicit file list."""

from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED


root = Path(__file__).resolve().parent.parent
support = root / "community"
assets = json.loads(subprocess.check_output(
    ["node", "-p", "JSON.stringify(require('./build-extension.cjs').assets)"], cwd=root, text=True
))
version = json.loads((root / "extension/manifest.json").read_text(encoding="utf8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    raise ValueError("Unexpected release version")
base = f"FYERS-Drawings-OpenAlgo-{version}"


def clean(data):
    body = data.decode("utf8").replace("\r\n", "\n")
    if re.search(r"(?i)([a-z]:[\\/]users[\\/]|/home/[a-z0-9_.-]+/|-{5}BEGIN .*PRIVATE KEY|"
                 r"bearer [a-z0-9_.-]{20,}|[a-z0-9_-]+@[a-z0-9_-]+\.com)", body):
        raise ValueError("Unexpected personal path or credential in release")
    return body.encode("utf8")


def emit(kind, files):
    dest = output / f"{base}-{kind}.zip"
    payload = {name: clean(data) for name, data in files.items()}
    with ZipFile(dest, "x") as archive:
        for name, data in sorted(payload.items()):
            entry = ZipInfo(f"{base}-{kind}/{name}")
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED)
    with ZipFile(dest) as check:
        if check.testzip() or len(check.namelist()) != len(payload):
            raise ValueError("ZIP integrity failure")
    print(sha256(dest.read_bytes()).hexdigest(), dest.name)


if len(sys.argv) != 2:
    raise SystemExit("Usage: python community/release.py output-directory")
output = Path(sys.argv[1]).resolve()
output.mkdir(parents=True, exist_ok=True)
calendar = support / "sessions.csv"
source = {}
for name in (
    "batch.js", "drawings.js", "convert.js", "transfer.cjs", "build-extension.cjs",
    "setup.test.cjs", "extension.test.cjs", "fyers.test.cjs", "one-click.test.cjs", "workspaces.test.cjs",
    "migration.test.cjs", "native-lists.test.cjs", "community/openalgo.patch", "community/setup-openalgo.cjs", "community/release.py", "community/sessions.csv", "community/check.yml", "community/ignore",
):
    source[name] = (root / name).read_bytes()
for name in assets:
    if not re.fullmatch(r"[a-z-]+\.(?:json|css|js|html)", name):
        raise ValueError("Unexpected extension filename")
    source["extension/" + name] = (root / "extension" / name).read_bytes()
source["README.md"] = (root / "README.md").read_bytes().split(b"## Batch backup of a watchlist")[0].rstrip()+b"\n"
license_file = root / "License.md"
if not license_file.exists():
    license_file = root.parent.parent / "License.md"
source["License.md"] = license_file.read_bytes()
source[".gitignore"] = source["community/ignore"]
source[".github/workflows/check.yml"] = source["community/check.yml"]
with tempfile.TemporaryDirectory(prefix="watchlist-build-", dir=output) as tmp:
    subprocess.run(["node", "build-extension.cjs", str(calendar), tmp], cwd=root,
                   check=True, stdout=subprocess.DEVNULL)
    extension = {name: (Path(tmp)/name).read_bytes() for name in [*assets, "core.js", "sessions.csv"]}
    extension["community/openalgo.patch"] = source["community/openalgo.patch"]
    extension["community/setup-openalgo.cjs"] = source["community/setup-openalgo.cjs"]
    extension["License.md"] = source["License.md"]
    extension["README.md"] = source["README.md"]
    emit("source", source)
    emit("chrome", extension)
