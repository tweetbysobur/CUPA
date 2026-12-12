# 12. Final video production prompts

For the Motion app (https://motion.so), where creation happens. Claude's Motion connector can only read chats and exports, so these are written to paste into Motion chats yourself.

**Do not render the final film until this storyboard and treatment are approved.** Start with the asset prompts (section 2), then one chat per board, then the edit.

## 1. Global brief (paste at the top of every Motion chat)

```
Project: CUPA official launch film, "CUPA: SECURITY, WITH INTELLIGENCE."
Format: 16:9, 1920x1080 master, 30 fps.
Look: light and calm. White and a soft wash from #ffffff to #f2f3ff to #eaf4fd. One brand colour, #5158dc. Ink text #2b3190. Status colours only on small dots: red #dc2626, amber #b45309, green #15803d, grey #8a90a6.
Type: Geist for headings, Inter for body, Geist Mono for addresses. Sentence case.
Motion: things rise in and settle, then stay still. Entrance curve cubic-bezier(0.2, 0.8, 0.2, 1). Moves across the frame use cubic-bezier(0.65, 0, 0.35, 1). No floating, pulsing, shimmer, glow, particles, grids, lens flares or neon.
Logo: use the attached cupa-mark.svg and cupa-lockup.svg exactly. Never redraw, trace, stretch, recolour or add effects to them.
Interface: use the attached screenshots and screen recordings exactly. Never invent copy, numbers, buttons or features. Keep any "Example data" label visible.
Meaning to protect: CUPA investigates, monitors, alerts and prepares actions. The wallet owner signs in their own wallet. Never show CUPA signing or sending a transaction.
```

## 2. Asset prompts

### 2a. Raccoon body (only if you choose option A in decision 1)

```
Create a raccoon character for animation that matches the attached logo's raccoon exactly: the head in the logo is the reference for shape, white face, navy #141B4D eye mask, navy ear tips, white muzzle, small navy nose, and the tail stripes in the logo's own gradient blues and violet. Clean vector style, flat fills with the logo's gradients, no outlines, no fur texture, no 3D render. Deliver: side view standing, a 6 frame run cycle side view, a jump pose, a curled pose whose head and tail land exactly where the logo's head and tail are. Transparent background.
```
Attach: cupa-mark.svg, frames/A1.jpg to A5.jpg. Check every pose against the mark at 30 percent opacity before using it.

### 2b. Music

```
A low, calm electronic track, 84 seconds, no vocals, in the style of the attached reference track. Four sections: 0 to 10s quiet pad with a light pulse and a two second riser landing at 7.4s; 10 to 42s steady light beat; 42 to 64s steady, slightly fuller; 64 to 70s drop to a single pad; 70 to 84s return and resolve on a final chord that rings out. Mixed to sit under sound effects.
```
Attach: your own track as the reference. Decision 3.

### 2c. Voiceover (only if you choose to have one)

```
Natural human voice, relaxed pace, plain conversational read, not an announcer, not upbeat sales tone. Four separate lines, each as its own file:
1. "Know what your wallet is exposed to."
2. "CUPA keeps checking, and tells you what it couldn't check too."
3. "It prepares the fix. You sign it, in your own wallet."
4. "CUPA. Security, with intelligence."
```

### 2d. Sound effects

Generate each sound in the palette table of 11-sound-design.md with its description as the prompt, plus "short, soft, clean, for phone speakers".

## 3. Board prompts

Paste the global brief first, then the board prompt. Attach the board's frames from `frames/` and the assets named.

### Board A. Raccoon and logo formation, 0:00 to 0:10.4

```
Animate Board A from the attached frames A1 to A6 and the timing in the table. A raccoon (attached character) stands on a soft periwinkle floor at ground level, turns its head, then runs toward frame right with the camera tracking at ground level. Three thin trails in #5158dc at 55 percent opacity streak from its paws and fade to #8fc9f4. At 6.0s the trails curve up and the attached logo mark is revealed through a wedge mask that starts at the C's top right end and sweeps counter-clockwise to the bottom, finishing at 7.4s with one low impact. The raccoon jumps at 7.0s into the C's opening, curls, and on 9.0s the frame must be the attached mark exactly. The mark slides left and the CUPA wordmark letters rise in beside it, 50ms apart, then one #5158dc line passes under the lockup. Hold 300ms.
```
Attach: cupa-mark.svg, cupa-lockup.svg, raccoon assets, A1 to A6, sheet board-A.png.

### Board B. Logo into the landing page, 0:10.4 to 0:12.4

```
The lockup swipes left and the attached landing page screenshot enters from the right on the same flat plane, 900ms. The mark leaves the lockup and travels on a gentle curve into the header logo slot, scaling down to fit. The lockup's wordmark fades out while the header's own CUPA text fades in. No morphing between the two wordmarks.
```
Attach: references/live/02-hero.jpg (or a 1440 wide screen recording of the live page), B1, B2.

### Board C. Landing page walkthrough, 0:12.4 to 0:42.6

```
One continuous vertical scroll down the attached live landing page, flat to camera, no tilting. Hero headline rises line by line, then the paragraph, then the two buttons. Product window rises, score ring fills and counts to 64. Push in on the findings list and bring each finding row forward in turn. Pull back and keep scrolling: networks, scan section with a blinking cursor in the empty field, How CUPA works with the four steps appearing along the rail, Nine tools with cards appearing in grid order, What stays with you with a gentle lean to the middle card, a faster pass over Questions, then the closing band where a pointer presses Get started. Hold each section heading at least 1.2 seconds. Use the panel times in the attached storyboard.
```
Attach: a screen recording of the live page at 1440 wide (best), or references/live/01 to 10, plus C1 to C11 and board-C.png.

### Board D. Sign in, wallets, dashboard, 0:42.6 to 0:49.0

```
Push through the Get started button: its colour fills the frame, then clears to the attached sign in page. Pointer chooses Sign in with Solana wallet. Show two wallet cards side by side, one Connected, one Watch-only, using the attached captures. Pull back to the Overview with its sidebar and slide through its cards once.
```
Attach: real captures of the sign in page, wallet connection panel and Overview (replace the recreated D1 to D3 frames first).

### Board E. Investigation, monitoring, findings, 0:49.0 to 1:02.0

```
Using the attached captures: the wallet's Security panel, push in on "Checks that could not run" and hold on "These are not counted as clean." Scroll to Monitoring, one #5158dc line crosses the panel as Last successful check updates. Cut on a finding row lifting to the same row in the Threat Centre. Sidebar click to the AI Investigator, the question "Why is my Solana score High?" is typed at a calm pace and the answer fades in by paragraph. Keep the three result types visually distinct and never show an unavailable check as clean.
```
Attach: real captures of the wallet page (Security, Monitoring), Threat Centre, AI Investigator, plus E1 to E4.

### Board F. Prepared action and owner control, 1:02.0 to 1:13.0

```
The most important board. Approval Guardian: pointer presses Revoke. The row expands into the review card with the status "Prepared, not sent" and its rows. The camera moves slowly down the rows. Music drops to a single pad. The owner ticks the confirmation and presses Open in my wallet. A plain, unbranded wallet approval sheet slides up over CUPA, the page behind blurs slightly. The owner approves. Caption: "It never holds your keys or signs for you." The sheet slides down and the status steps through "Sent from your wallet", "Checking on-chain", "Revoked, verified on-chain". CUPA must never appear to sign or send anything itself.
```
Attach: real captures of Approval Guardian and the review card, F1 to F5.

### Board G. Final brand reveal, 1:13.0 to 1:24.0

```
The app window pulls back and shrinks into the landing page's closing band, then the page scrolls to the footer. The footer's giant CUPA letters rise, 70ms apart, then the scan line passes, exactly as on the live site. Push into the wordmark, wash to white, the attached lockup appears centred. It rises slightly and three lines fade up beneath it, 200ms apart: "SECURITY, WITH INTELLIGENCE." in Geist semibold #2b3190, "Your assets. Your control. Smarter security." in Inter #4a4f6a, "usecupa.vercel.app" in Geist Mono #666b82. Hold 2 seconds, fade to white.
```
Attach: references/live/09 and 10 (or a screen recording of the footer animation), cupa-lockup.svg, G1 to G4.

## 4. Edit and export

- Assemble boards A to G on the timeline in 05-storyboard.md, music and sound from 11.
- Master: 1920x1080, 30 fps, H.264 high quality, for archive.
- Phone delivery: 1280x720, 30 fps, H.264, about 600 kbps video and 96 kbps AAC audio. That is about 7 MB for 84 seconds.
- Watch the phone file on a phone, sound on, before sharing.
