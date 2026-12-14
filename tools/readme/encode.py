"""Turns the frames recorded by tools/readme/capture.mjs into looping GIFs in docs/media/.

Needs Pillow and an ffmpeg binary: either ffmpeg on PATH or `pip install imageio-ffmpeg`.

    python tools/readme/encode.py
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MEDIA = ROOT / "docs" / "media"
FRAMES = Path(tempfile.gettempdir()) / "pulsebudget-readme" / "frames"


def ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError as exc:  # pragma: no cover - tooling message
        raise SystemExit("ffmpeg not found: install it or `pip install imageio-ffmpeg`") from exc


def pad_to_common_size(d: Path) -> None:
    """Frames of a growing panel differ in size: pad them to one canvas in the page background colour."""
    files = sorted(d.glob("f_*.png"))
    sizes = [Image.open(f).size for f in files]
    w, h = max(s[0] for s in sizes), max(s[1] for s in sizes)
    for f, size in zip(files, sizes):
        if size != (w, h):
            im = Image.open(f).convert("RGB")
            canvas = Image.new("RGB", (w, h), im.getpixel((2, 2)))
            canvas.paste(im, (0, 0))
            canvas.save(f)


def trim_until_loaded(d: Path, box: tuple[int, int, int, int], tolerance: float = 4.0) -> None:
    """Drop leading frames (blank page, loading skeleton) until `box` looks like it does in the final frame,
    so the GIF's first frame (its poster on GitHub) shows the real page."""
    lines = (d / "list.txt").read_text().splitlines()
    entries = [(lines[i][6:-1], lines[i + 1]) for i in range(0, len(lines) - 1, 2) if lines[i].startswith("file ")
               and i + 1 < len(lines) and lines[i + 1].startswith("duration ")]
    final = Image.open(d / entries[-1][0]).convert("L").crop(box)
    start = 0
    for k, (f, _) in enumerate(entries):
        cur = Image.open(d / f).convert("L").crop(box)
        diff = sum(abs(a - b) for a, b in zip(cur.tobytes(), final.tobytes())) / (final.width * final.height)
        if diff < tolerance:
            start = k
            break
    kept = entries[start:]
    (d / "list.txt").write_text("".join(f"file '{f}'\n{dur}\n" for f, dur in kept) + f"file '{kept[-1][0]}'\n")
    print(f"{d.name}: trimmed {start} loading frames")


def gif(name: str, out: str, vf: str, fps: int) -> None:
    d = FRAMES / name
    if not (d / "list.txt").exists():
        print(f"skip {out}: no frames for '{name}' (run capture.mjs first)")
        return
    graph = (f"{vf},fps={fps},split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];"
             "[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle")
    subprocess.run([ffmpeg(), "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", "list.txt", "-filter_complex", graph, "-loop", "0", str(MEDIA / out)], check=True, cwd=d)
    print(f"{out}: {(MEDIA / out).stat().st_size / 1e6:.2f} MB")


def main() -> None:
    MEDIA.mkdir(parents=True, exist_ok=True)
    if (FRAMES / "hero" / "list.txt").exists():
        trim_until_loaded(FRAMES / "hero", (240, 150, 600, 310))  # hero heading + intro text (CSS px at 1x)
    gif("hero", "hero.gif", "scale=1200:-1:flags=lanczos", 20)
    if (FRAMES / "presets").exists():
        pad_to_common_size(FRAMES / "presets")
    gif("presets", "scenario-presets.gif", "scale=600:-1:flags=lanczos", 10)
    crop_file = FRAMES / "live" / "crop.json"
    if crop_file.exists():
        c = json.loads(crop_file.read_text())
        w, h = int(c["width"]) // 2 * 2, int(c["height"]) // 2 * 2
        gif("live", "live-run.gif", f"crop={w}:{h}:{int(c['x'])}:{int(c['y'])}", 15)


if __name__ == "__main__":
    main()
