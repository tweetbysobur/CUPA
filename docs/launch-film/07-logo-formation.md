# 07. Logo formation breakdown

Panels A4 to A6 and B1 to B2. Source files, unchanged: `frontend/public/brand/cupa-mark.svg` and `cupa-lockup.svg`.

## 1. The C appears (A4, 6.0s to 7.4s)

- **Method:** a mask reveal over the finished mark. The mark is placed whole and complete from the first frame; a wedge mask uncovers it. Nothing is traced or rebuilt.
- **Mask:** a pie wedge centred on the C's centre. It starts at the C's top right end (about 1 o'clock) and sweeps counter-clockwise round the left side to the bottom. Soft edge of 6px.
- **Timing:** 1.4s. Ease cubic-bezier(0.65, 0, 0.35, 1), the site's scan line curve.
- **Link to the trails:** the three trails from A3 arrive at the mask's leading edge and end there, so the trails look like they draw the C.
- **What shows when:** at 35 percent the top arc is visible. At 70 percent the left side and bottom are visible. The raccoon head and tail region is uncovered last, in the final 15 percent, just as the raccoon body flies into the opening.
- **Impact:** one low sound at 7.4s, when the mask completes.

## 2. The raccoon settles (A5, 7.6s to 9.0s)

- The body animation lands in the opening and curls. At 9.0s it hands over to the official mark (see 06, hand over rule).
- Hold the mark alone, centred, for 0.4s.

## 3. Lockup (A6, 9.0s to 10.4s)

- **Mark move:** slides left by the distance the lockup needs, 500ms, cubic-bezier(0.2, 0.8, 0.2, 1).
- **Wordmark:** the lockup's CUPA letters rise 16px and fade in, 500ms each, 50ms apart, cubic-bezier(0.16, 1, 0.3, 1). This is the footer's wordmark motion, shortened.
- **Scan line:** one line in brand colour at 55 percent passes under the lockup left to right, 700ms, cubic-bezier(0.65, 0, 0.35, 1), starting 300ms after the last letter.
- **Hold:** 300ms still before the swipe.

## 4. Into the header (B1 to B2, 10.4s to 12.4s)

- The lockup's mark travels on a gentle curve to the header logo slot and scales down to 26px equivalent at the page's scale.
- The lockup's navy wordmark fades out in place over 300ms. The header's own CUPA text (brand colour, tracking 0.08em) fades in at its slot over 300ms. The two wordmarks are drawn differently, so they never morph into each other.
- The mark lands at 12.0s with a soft click.

## Rules

- Mark proportions locked. Uniform scale only.
- No glow, outline, bevel, shadow or colour change on the mark.
- The mark sits on white or the landing wash only.
- Minimum clear space around the mark: a quarter of the mark's width.
