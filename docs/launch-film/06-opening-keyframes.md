# 06. Opening sequence keyframes

Board A, 0:00 to 0:10.4. Frames: `frames/A1.jpg` to `frames/A6.jpg`, sheet `frames/board-A.png`.

**Dependency:** a raccoon body asset does not exist. The mark has the head and tail only. The keyframes below assume a body drawn to match the mark: white face, navy (#141B4D) mask, navy ear tips, white muzzle with navy nose, gradient tail stripes in the mark's own blues and violet. See decision 1 in 00-README for the alternative that needs no new asset.

| Key | Time | Raccoon | Camera | Environment | Light |
|---|---|---|---|---|---|
| K1 | 0:00.0 | Standing, side on, facing frame right, tail low. | Ground level, low angle, 24mm feel, raccoon at left third. | Landing wash floor, soft horizon line (#d9dcf5). | Even, soft, top left. No hard shadows. |
| K2 | 0:01.6 | Head turns toward frame right. Ears up. | Push in 3 percent across A1. | Same. | Same. |
| K3 | 0:02.0 | First push-off. | Starts tracking. | First brand-line trails appear at the paws. | Same. |
| K4 | 0:04.0 | Full stride, body low. | Tracking at matched speed, raccoon held at left third. | Three trails, rgb(81 88 220) at 55 percent, fading to #8fc9f4 along their length. | Motion blur on floor and trails only. |
| K5 | 0:06.0 | Still running. Trails curve upward ahead. | Camera starts to rise. | The C begins to appear at frame centre, through its mask. | Same. |
| K6 | 0:07.0 | Take-off toward the C's opening. | Rising and swinging to the front of the C. | C at about 70 percent. | Same. |
| K7 | 0:07.4 | In the air, entering the opening. | Front of the C, settling. | C complete. | Same. |
| K8 | 0:08.4 | Curls in. Head turns to face into the C. Tail wraps round the bottom right. | Locked, front, centred. | White. The wash has cleared to white as the camera rose. | Same. |
| K9 | 0:09.0 | Exactly the official mark. Hand over from body asset to cupa-mark.svg on this frame. | Locked. | White. | Flat. |
| K10 | 0:10.4 | Mark at left of the lockup, CUPA wordmark beside it, scan line has passed. | Locked. | White. | Flat. |

## Hand over rule

From K9 onward only the official SVG is on screen. The body asset must land in the mark's exact head and tail positions so the swap is invisible. Lay the mark at 30 percent opacity over the body animation while animating, and line up head, ear, eye mask, nose and tail stripes before the swap frame.

## What must not happen

- No redrawn, traced, stretched or re-coloured C.
- No head in a different style from the mark's head.
- No bounce, wobble or idle loop once the mark has settled.
