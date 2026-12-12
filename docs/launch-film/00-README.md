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

Folders:
- `frames/`: one 1280x720 reference frame per panel, and a contact sheet per board (`board-A.png` to `board-G.png`).
- `references/live/`: live site captures from 12 Dec 2026.
- `references/brand/`: PNG renders of the official SVGs, for reference only. The SVGs in `frontend/public/brand/` stay the source.
- `tools/`: `storyboard.py` holds the panel data. `build_frames.py` rebuilds the frames and 05 from it (`cd tools && python3 build_frames.py`, needs Pillow).

## Decisions for you

1. **Raccoon body.** No full-body raccoon exists, only the head and tail in the mark. Option A: draw a body matching the mark's head and keep the opening as briefed. Option B: no new asset; the light trails race in and draw the C, and the raccoon appears only as the mark itself. A keeps your concept, B is faster and has no risk of an off-model raccoon.
2. **App screens.** Boards D to F use frames rebuilt from the code. For the real film: add a demo account with one connected and one watch-only Solana wallet and capture the real pages, or use the app frames in the Figma file "Redesign, Dec 2026".
3. **Music.** Which of your tracks to use, or one to match in style.
4. **Voiceover.** None, or the four short lines in 04.
5. **End card address.** usecupa.vercel.app, unless you launch on another domain.
