"""Build a fresh static directory outside the repository."""
from pathlib import Path
import shutil
import sys

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1]).resolve()
if out == root or root in out.parents or out.exists():
    raise SystemExit("Escolha uma pasta nova fora do projeto.")
files = [root / name for name in ("index.html", "sw.js", "manifest.json", "icon-192.png", "icon-512.png")]
for folder, types in {"js": {".js"}, "css": {".css"}, "vendor": {".js", ".woff2"}}.items():
    for item in (root / folder).iterdir():
        if item.suffix in types or item.name.endswith("-LICENSE.txt"):
            files.append(item)
if any(not src.is_file() or src.is_symlink() or root not in src.resolve().parents for src in files):
    raise SystemExit("Origem inválida.")
out.mkdir()
for src in files:
    dst = out / src.relative_to(root)
    dst.parent.mkdir(exist_ok=True)
    shutil.copyfile(src, dst)
    if dst.read_bytes() != src.read_bytes():
        raise OSError(dst)
print(len(files), "arquivos verificados")
