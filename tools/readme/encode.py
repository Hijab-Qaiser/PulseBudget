"""Turns the frames recorded by tools/readme/capture.mjs into looping GIFs.

README GIFs go to docs/media/ (or PB_MEDIA_DIR); when PB_PACK_DIR is set, larger numbered copies for a
presentation pack go there too. Every GIF is kept under BUDGET bytes (just under 5 MB): when the first encoding is
too large it is re-encoded at a lower frame rate, then with ordered dithering, then slightly narrower. README stills
wider than 2400 px are scaled to 2000 px (the pack keeps full resolution).
Needs Pillow and an ffmpeg binary: ffmpeg on PATH or `pip install imageio-ffmpeg`.

    python tools/readme/encode.py                 # every scene with recorded frames
    python tools/readme/encode.py vault,live      # only the listed scenes ("stills" scales the README PNGs)
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MEDIA = Path(os.environ.get("PB_MEDIA_DIR") or ROOT / "docs" / "media")
PACK = Path(os.environ["PB_PACK_DIR"]) if os.environ.get("PB_PACK_DIR") else None
FRAMES = Path(tempfile.gettempdir()) / "pulsebudget-readme" / "frames"


BUDGET = 4_800_000  # bytes: under 5 MB whether a megabyte is read as 10^6 or 2^20 bytes

# scene -> [(destination, file name, source, width, fps)]. source "full" scales the whole frame to `width`;
# "crop" first crops to the scene's crop.json (width None keeps the cropped size). fps is the preferred rate.
OUTPUTS: dict[str, list[tuple[str, str, str, int | None, int]]] = {
    "walkthrough": [("media", "hero.gif", "full", 1000, 12),
                    ("pack", "01-walkthrough-four-screens.gif", "full", 1280, 15)],
    "live": [("media", "live-run.gif", "crop", None, 15),
             ("pack", "02-live-real-qnx-experiment.gif", "full", 1280, 15)],
    "presets": [("media", "scenario-presets.gif", "crop", 600, 12),
                ("pack", "03-scenario-presets-configuration.gif", "crop", 860, 15)],
    "analytics": [("media", "analytics-compare.gif", "full", 1000, 12),
                  ("pack", "04-analytics-histogram-and-comparison.gif", "full", 1280, 15)],
    "vault": [("media", "vault-replay.gif", "full", 1000, 12),
              ("pack", "05-vault-drawer-and-replay.gif", "full", 1280, 15)],
}


MAX_STILL_WIDTH = 2000  # README cells display well under 1000 px; 2000 px stays sharp on high-density screens
SHRINK_ABOVE = 2400     # narrower stills (result panels) are left as captured: re-encoding them only grows them


def shrink_stills() -> None:
    for f in sorted(MEDIA.glob("*.png")):
        im = Image.open(f)
        if im.width <= SHRINK_ABOVE:
            continue
        before = f.stat().st_size
        im = im.convert("RGB").resize((MAX_STILL_WIDTH, round(im.height * MAX_STILL_WIDTH / im.width)), Image.LANCZOS)
        im.save(f, optimize=True)
        print(f"{f.name}: {before / 1e6:.2f} -> {f.stat().st_size / 1e6:.2f} MB")


def ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError as exc:  # pragma: no cover - tooling message
        raise SystemExit("ffmpeg not found: install it or `pip install imageio-ffmpeg`") from exc


def crop_box(d: Path) -> tuple[int, int, int, int]:
    c = json.loads((d / "crop.json").read_text())
    return int(c["width"]) // 2 * 2, int(c["height"]) // 2 * 2, int(c["x"]), int(c["y"])


def encode(d: Path, out: Path, vf: str, fps: int, dither: str) -> int:
    graph = (f"{vf},fps={fps},split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];"
             f"[b][p]paletteuse=dither={dither}:diff_mode=rectangle")
    subprocess.run([ffmpeg(), "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", "list.txt", "-filter_complex", graph, "-loop", "0", str(out)], check=True, cwd=d)
    return out.stat().st_size


def gif(d: Path, out: Path, source: str, width: int | None, fps: int) -> None:
    prefix = ""
    if source == "crop":
        w, h, x, y = crop_box(d)
        prefix = f"crop={w}:{h}:{x}:{y},"
        width = width or w
    # Lighter settings, in order, until the file fits the budget.
    attempts = []
    for f in sorted({fps, min(fps, 12), min(fps, 10)}, reverse=True):
        attempts.append((width, f, "sierra2_4a"))
    attempts += [(width, 10, "bayer:bayer_scale=3"), (round(width * 0.9), 10, "bayer:bayer_scale=3"),
                 (round(width * 0.8), 8, "bayer:bayer_scale=3"), (round(width * 0.7), 8, "bayer:bayer_scale=3")]
    for k, (wd, f, dither) in enumerate(attempts):
        size = encode(d, out, f"{prefix}scale={wd // 2 * 2}:-2:flags=lanczos", f, dither)
        if size < BUDGET:
            print(f"{out}: {size / 1e6:.2f} MB ({wd // 2 * 2} px, {f} fps, {dither.split(':')[0]})")
            return
        print(f"  {out.name}: {size / 1e6:.2f} MB at {wd // 2 * 2} px, {f} fps, {dither.split(':')[0]}: over budget")
    raise SystemExit(f"{out.name} is still over {BUDGET / 1e6:.1f} MB after every attempt")


def main() -> None:
    MEDIA.mkdir(parents=True, exist_ok=True)
    if PACK:
        PACK.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[1].split(",")) if len(sys.argv) > 1 else None
    if not only or "stills" in only:
        shrink_stills()
    for scene, outputs in OUTPUTS.items():
        if only and scene not in only:
            continue
        d = FRAMES / scene
        if not (d / "list.txt").exists():
            print(f"skip {scene}: no frames (run capture.mjs first)")
            continue
        for dest, name, source, width, fps in outputs:
            folder = MEDIA if dest == "media" else PACK
            if folder is None:
                continue
            if source == "crop" and not (d / "crop.json").exists():
                print(f"skip {name}: no crop.json")
                continue
            gif(d, folder / name, source, width, fps)


if __name__ == "__main__":
    main()
