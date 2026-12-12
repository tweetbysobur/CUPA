# CUPA launch film: storyboard and creative direction

Working title: **CUPA: SECURITY, WITH INTELLIGENCE.**
Status: for review. Nothing has been rendered. No product code, logo file or live site was changed.

84 seconds, 16:9, seven boards, 35 panels. A 75 second cut is in 04.

## Files

| # | File | What it is |
|---|---|---|
| 1 | [01-brand-product-audit.md](01-brand-product-audit.md) | What was verified, and what does not exist yet |
| 2 | [02-landing-section-inventory.md](02-landing-section-inventory.md) | Every landing section, in order, with its copy |
| 3 | [03-creative-treatment.md](03-creative-treatment.md) | The idea, look, motion, tone, music |
| 4 | [04-video-narrative.md](04-video-narrative.md) | Beats, optional voiceover, 75 second cut |
| 5 | [05-storyboard.md](05-storyboard.md) | Numbered storyboard, boards A to G, every panel |
| 6 | [06-opening-keyframes.md](06-opening-keyframes.md) | Raccoon and camera keyframes |
| 7 | [07-logo-formation.md](07-logo-formation.md) | How the C forms and becomes the header logo |
| 8 | [08-landing-motion.md](08-landing-motion.md) | Landing page motion, step by step |
| 9 | [09-product-showcase-motion.md](09-product-showcase-motion.md) | App screens, what moves, key copy |
| 10 | [10-transition-specs.md](10-transition-specs.md) | All 26 transitions |
| 11 | [11-sound-design.md](11-sound-design.md) | Sound palette and audio timeline |
| 12 | [12-production-prompts.md](12-production-prompts.md) | Prompts for the Motion app |
| 13 | [13-qc-checklist.md](13-qc-checklist.md) | Quality check, with what is still open |
| 14 | [14-render-notes.md](14-render-notes.md) | How the film was rendered, and where the videos are |

Folders:
- `frames/`: one 1280x720 reference frame per panel, and a contact sheet per board (`board-A.png` to `board-G.png`).
- `references/live/`: live site captures from 12 Dec 2026.
- `references/brand/`: PNG renders of the official SVGs, for reference only. The SVGs in `frontend/public/brand/` stay the source.
- `tools/`: `storyboard.py` holds the panel data. `build_frames.py` rebuilds the frames and 05 from it (`cd tools && python3 build_frames.py`, needs Pillow).

## Decisions (answered 12 Dec 2026)

1. **Raccoon body.** Drawn to match the logo. The head is cut from the official mark, unchanged. Body, legs and tail are drawn in the mark's colours. The last frame of the leap is the official mark.
2. **App screens.** No Figma link was available to the render, so boards D to F use the app screens built from the code (example data, marked as example). Swap in Figma frames later if they differ.
3. **Music.** The blexy track from the PayAI demo second cut, from 16.0 s, low, with fades. Tempo was not measured.
4. **Voiceover.** None.
5. **End card address.** usecupa.vercel.app.

## Render

See 14-render-notes.md. The videos are not in the repo. They are in the channel folder cupa-launch-film/video/.
