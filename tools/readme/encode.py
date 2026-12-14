"""Turns the frames recorded by tools/readme/capture.mjs into looping GIFs.

README GIFs go to docs/media/ (or PB_MEDIA_DIR); when PB_PACK_DIR is set, larger numbered copies for a
presentation pack go there too. README stills wider than 2400 px are scaled to 2000 px (the pack keeps full resolution).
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


def scale(width: int) -> str:
    return f"scale={width}:-2:flags=lanczos"


# scene -> [(destination, file name, ffmpeg filter, fps)]; "crop" (or "crop:<width>") uses the scene's crop.json.
OUTPUTS: dict[str, list[tuple[str, str, str, int]]] = {
    "walkthrough": [("media", "hero.gif", scale(1000), 12),
                    ("pack", "01-walkthrough-four-screens.gif", scale(1280), 15)],
    "live": [("media", "live-run.gif", "crop", 15),
             ("pack", "02-live-real-qnx-experiment.gif", scale(1280), 15)],
    "presets": [("media", "scenario-presets.gif", "crop:600", 12),
                ("pack", "03-scenario-presets-configuration.gif", "crop:860", 15)],
    "analytics": [("media", "analytics-compare.gif", scale(1000), 12),
                  ("pack", "04-analytics-histogram-and-comparison.gif", scale(1280), 15)],
    "vault": [("media", "vault-replay.gif", scale(1000), 12),
              ("pack", "05-vault-drawer-and-replay.gif", scale(1280), 15)],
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


def crop_filter(d: Path, width: int | None = None) -> str:
    c = json.loads((d / "crop.json").read_text())
    w, h = int(c["width"]) // 2 * 2, int(c["height"]) // 2 * 2
    vf = f"crop={w}:{h}:{int(c['x'])}:{int(c['y'])}"
    return f"{vf},{scale(width)}" if width else vf


def gif(d: Path, out: Path, vf: str, fps: int) -> None:
    graph = (f"{vf},fps={fps},split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];"
             "[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle")
    subprocess.run([ffmpeg(), "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0",
                    "-i", "list.txt", "-filter_complex", graph, "-loop", "0", str(out)], check=True, cwd=d)
    print(f"{out}: {out.stat().st_size / 1e6:.2f} MB")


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
        for dest, name, vf, fps in outputs:
            folder = MEDIA if dest == "media" else PACK
            if folder is None:
                continue
            if vf.startswith("crop"):
                if not (d / "crop.json").exists():
                    print(f"skip {name}: no crop.json")
                    continue
                vf = crop_filter(d, int(vf.split(":")[1]) if ":" in vf else None)
            gif(d, folder / name, vf, fps)


if __name__ == "__main__":
    main()
