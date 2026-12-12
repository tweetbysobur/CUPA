# 10. Transition specifications

Every change of shot in the film is listed here. Nothing enters or leaves the frame without one of these. Curves:
- **Rise:** cubic-bezier(0.2, 0.8, 0.2, 1), the site's entrance curve.
- **Scan:** cubic-bezier(0.65, 0, 0.35, 1), the site's scan line curve, used for moves across the frame.
- **Letter:** cubic-bezier(0.16, 1, 0.3, 1), the footer letters.

Motion blur means a 180 degree shutter on the moving layer only. Text that must be read is never blurred.

| ID | Between | Start state | Movement | Direction | Duration | Easing | Motion blur | End state | Connection |
|---|---|---|---|---|---|---|---|---|---|
| T01 | A1 to A2 | Raccoon still, camera still | Raccoon starts running, camera starts tracking | Left to right | 600ms ramp | Rise | None | Raccoon running, camera matched | Same shot, no cut |
| T02 | A3 to A4 | Trails streaming ahead | Trails curve up and end at the mask edge of the C | Up and right | 400ms | Scan | On trails | Mask begins to reveal the C | Match on line |
| T03 | A4 to A5 | Raccoon in the air, C complete | Raccoon flies into the opening and curls | Into frame centre | 1000ms | Rise | Light, on body | Official mark, still | Same shot |
| T04 | A5 to A6 | Mark centred | Mark slides left, wordmark rises | Left | 500ms | Rise, letters on Letter | None | Lockup, still | Same shot |
| T05 | A6 to B1 | Lockup centred on white | Swipe: lockup and landing page move left together on one plane | Right to left | 900ms | Scan | Leading edges only | Landing page fills frame | The lockup plate is the left edge of the page |
| T06 | B1 to B2 | Mark inside the lockup | Mark travels on a curve to the header slot and scales down | Up and left | 800ms | Rise | None | Mark in header | Shared element |
| T07 | B2 to C1 | Header complete | Hero headline rises on the beat the mark lands | Up | 700ms | Rise | None | Headline set | Same shot |
| T08 | C2 to C11, each section | Section heading held | Vertical scroll | Down | 300ms ease in, steady, 300ms ease out | Scan | None | Next section heading held | Continuous scroll, same page |
| T09 | C3 to C4 | Product window at 100 percent | Push in to the findings | Forward and down | 1200ms | Rise | None | Findings list in focus | Push in |
| T10 | C4 to C5 | Findings in focus | Pull back to 100 percent while scroll resumes | Back and down | 800ms | Scan | None | Networks grid | Pull back into scroll |
| T11 | C11 to D1 | Get started pressed | Push through the button, its fill covers the frame, then clears to the sign in page | Forward | 900ms (450 in, 450 out) | Scan | None | Sign in page | Mask reveal, the button's own colour |
| T12 | D1 to D2 | Sign in with Solana wallet chosen | Mask reveal from the chosen button outward | From button | 600ms | Rise | None | Wallet connection panels | Mask from a real element |
| T13 | D2 to D3 | Two wallet panels | Pull back to the full app shell | Back | 700ms | Rise | None | Overview with sidebar | Pull back |
| T14 | D3 to E1 | Wallet row in Needs attention | Click, the wallet name moves into the wallet page header | Up | 600ms | Rise | None | Wallet page, Security | Shared element |
| T15 | E1 to E2 | Security panel | Scroll down the same page | Down | 600ms | Scan | None | Monitoring panel | Same page |
| T16 | E2 to E3 | Finding row in Observed activity | Row lifts 8px, cut on the lift to the same row in the Threat Centre | Up | 300ms | Rise | None | Threat Centre | Match on action |
| T17 | E3 to E4 | Threat Centre | Sidebar click, new page content slides up 24px | Up | 500ms | Rise | None | AI Investigator | Sidebar navigation, as in the app |
| T18 | E4 to F1 | The word Revoke in the answer | Cut on the word to the Revoke button in Approval Guardian | None | Cut | None | None | Approval Guardian | Match on word |
| T19 | F1 to F2 | Revoke pressed | Row expands into the review card in place | Down | 500ms | Rise | None | Review card | Same element grows |
| T20 | F3 to F4 | Open in my wallet pressed | Wallet sheet slides up over CUPA, CUPA blurs 2px and dims | Up | 500ms | Rise | None | Wallet sheet | Layered, CUPA stays behind |
| T21 | F4 to F5 | Approved | Sheet slides down, CUPA comes back to sharp | Down | 400ms | Scan | None | Action history | Same layer order reversed |
| T22 | F5 to G1 | App full frame | Pull back, the app window shrinks into the closing band on the landing page | Back | 1000ms | Rise | None | Landing page closing band | Reverse of T11, the film returns where it left |
| T23 | G1 to G2 | Closing band | Vertical scroll to the footer | Down | 900ms | Scan | None | Footer wordmark | Continuous scroll |
| T24 | G2 to G3 | Footer wordmark complete | Push into the wordmark, wash to white, lockup fades in at centre | Forward | 900ms | Scan | None | Lockup on white | Wash |
| T25 | G3 to G4 | Lockup | Lockup rises 40px, lines fade up beneath, 200ms apart | Up | 600ms | Rise | None | End card | Same shot |
| T26 | G4 to end | End card held 2s | Fade to white | None | 600ms | Linear | None | White | End |

## Checks

- No logo scales unevenly, rotates or changes colour in any transition.
- The page keeps the same perspective through T05 to T10 and T22 to T24.
- Every element on screen arrives by one of the transitions above or by its own site animation in 08.
