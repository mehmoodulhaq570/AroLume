"""Make the app icons in src-tauri/icons from design/brand/icon.svg and icon-small.svg.

Run from the project root:  python design/brand/make_icons.py
Sizes up to 32 px use the small drawing (no window dots, thicker lines).
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

OUT = Path("src-tauri/icons")


def tauri_icon(svg: str, out: Path) -> None:
    subprocess.run(f'npx tauri icon "{svg}" -o "{out}"', shell=True, check=True, stdout=subprocess.DEVNULL)


def main() -> None:
    tauri_icon("design/brand/icon.svg", OUT)
    for extra in ("android", "ios"):
        shutil.rmtree(OUT / extra, ignore_errors=True)
    (OUT / "64x64.png").unlink(missing_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        small_dir = Path(tmp)
        tauri_icon("design/brand/icon-small.svg", small_dir)
        big = Image.open(OUT / "icon.ico")
        small = Image.open(small_dir / "icon.ico")
        frames = {}
        for src, keep in ((big, lambda s: s[0] > 32), (small, lambda s: s[0] <= 32)):
            for size in src.info["sizes"]:
                if keep(size):
                    src.size = size
                    frames[size] = src.copy().convert("RGBA")
        sizes = sorted(frames)
        frames[sizes[-1]].save(OUT / "icon.ico", sizes=sizes, append_images=[frames[s] for s in sizes[:-1]])
        big.close()
        small.close()  # Windows cannot delete the temp folder while the file is open.
        shutil.copy(small_dir / "32x32.png", OUT / "32x32.png")
    print("icon.ico sizes:", sizes)


if __name__ == "__main__":
    main()
