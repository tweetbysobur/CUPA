# 08. Landing page motion breakdown

Panels B1 to C11, then G1 to G2. The page must be the live page, captured or rebuilt to match pixel for pixel at 1440 wide. Every motion below is the site's own motion, or a camera move over the page.

## Camera rules for the whole walk

- The page is a flat surface facing the camera. No tilting, no 3D page flips. Perspective stays the same for the whole walk.
- Scroll speed between holds: about 900px per second at page scale, easing in and out over 300ms (cubic-bezier(0.65, 0, 0.35, 1)).
- Holds are long enough to read the heading: at least 1.2s on each section heading.
- Push ins never go past 108 percent.

## Steps

| Step | Panel | Element | Motion | Duration and ease |
|---|---|---|---|---|
| 1 | B1 | Logo swipe reveals the page | Lockup and page move left on one plane | 900ms, cubic-bezier(0.65, 0, 0.35, 1) |
| 2 | B2 | Mark lands in header | Curved travel and scale down | 800ms, cubic-bezier(0.2, 0.8, 0.2, 1) |
| 3 | C1 | Headline | Two lines rise in, second line 120ms after the first | 700ms each, cubic-bezier(0.2, 0.8, 0.2, 1) |
| 4 | C2 | Supporting text | Fades up 12px | 600ms, same curve, starts 200ms after line two |
| 5 | C2 | Buttons | Get started, then Scan an address, 80ms apart, fade up 8px | 500ms |
| 6 | C3 | Product shot | Frame rises 28px | 900ms, cubic-bezier(0.2, 0.8, 0.2, 1) |
| 7 | C3 | Score ring | Ring fills and number counts 0 to 64, High appears after | 900ms |
| 8 | C4 | Findings | Each row's dot and label comes forward in turn (opacity 60 to 100 percent) | 300ms each, 500ms apart |
| 9 | C5 | Network cells | Reveal 18px rise, reading order | 500ms each, 60ms apart |
| 10 | C6 | Scan section | Heading rises, form appears, cursor blinks twice in the field | Site reveal, cursor 530ms on and off |
| 11 | C7 | Four steps | Rail draws down, each step reveals as the rail reaches it | 250ms per step |
| 12 | C8 | Nine cards | Reveal in grid order | 500ms each, 60ms apart |
| 13 | C9 | Three cards | Reveal, then camera leans to the middle card | 500ms each, push 1.2s |
| 14 | C10 | Questions | No accordion opens. Faster scroll past the list | Continuous |
| 15 | C11 | Closing band | Band settles, pointer to Get started, button pressed state | Press 100ms |
| 16 | G2 | Footer wordmark | Letters rise, then the scan line | 900ms, cubic-bezier(0.16, 1, 0.3, 1), 70ms apart. Scan 1100ms, cubic-bezier(0.65, 0, 0.35, 1), after 560ms |

## Cards

Cards animate one at a time, in reading order. Each card moves once, when it enters, and then stays still. No hover lifts, no tilt, no shine.

## What is not allowed in Board C

- Typing an address into the scan field. The film does not invent one.
- Changing any copy, button label or icon.
- Hiding the Example data label on the product shot.
