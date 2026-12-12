# 14. Render notes

Rendered 12 Dec 2026. 84.0 s, 30 fps.

## Files

In the channel folder cupa-launch-film/video/, not in the repo:
- cupa-launch-film-1080p.mp4: 1920x1080, H.264, AAC, about 34 MB.
- cupa-launch-film-720p.mp4: 1280x720, H.264, AAC, about 7 MB, for phones.

## How it was made

Frames are composited in Python with Pillow and piped to ffmpeg. The scripts are in tools/film/:
- render.py: every scene, timed to the storyboard. `python3 render.py preview 5 12 42` writes stills. `python3 render.py render out.mp4` writes video only.
- raccoon.py: the raccoon body and gallop. head_raw.png is the head cut from the official mark.
- stitch.py: joins the landing page captures into one tall image.
- sheet.py: contact sheets for review.

The scripts keep the absolute working paths they ran with. Change ROOT, BRAND and MOCK at the top of render.py before running elsewhere.

Inputs not in the repo: the landing captures, the app screens, and the music file. Audio is muxed after render with ffmpeg: blexy track from 16.0 s, afade in 1.2 s, afade out at 81.5 s for 2.5 s.

## Differences from the storyboard

- Raccoon: runs, light trails draw the C, leaps in and settles as the mark. As boarded.
- Boards D to F: see 09 for the five panels that use other screens.
- No sound effects, no voiceover.
- Timing kept to the 84 s plan. The 75 s cut was not rendered.
