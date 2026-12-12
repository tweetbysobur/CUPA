# 13. Quality control checklist

Status for this storyboard as of 12 Dec 2026. Run the same list again on the rendered film before it goes out. Pass means checked against the source named. Open means it cannot be checked yet, and says why.

| # | Check | Storyboard status | How it was checked, or what is missing |
|---|---|---|---|
| 1 | The C logo matches the official asset | Pass | A4 to A6, B2, G3, G4 use cupa-mark.svg and cupa-lockup.svg rendered unchanged. Formation is a mask reveal, not a redraw. |
| 2 | The raccoon matches the official mascot | Open | No full-body raccoon exists. The body must be drawn from the mark's head and tail (decision 1). Check every pose against the mark at 30 percent opacity. |
| 3 | The mascot fits the C silhouette correctly | Open | Depends on 2. The final frame of A5 is the official mark, so the settled position is correct by design. The animated landing must be checked on the render. |
| 4 | The wordmark is accurate | Pass | Lockup uses the navy wordmark from cupa-lockup.svg. Header and footer use the site's live CUPA text. The two are never morphed into each other. |
| 5 | The landing page matches the real website | Pass | Board C frames are live captures from 12 Dec 2026. Recapture before render if the site changes. |
| 6 | Every landing section is in its real order | Pass | Header, Hero, Networks, Scan, How CUPA works, Nine tools, What stays with you, Questions, Closing band, Footer. See 02. |
| 7 | Product interfaces match the implementation | Open | D1 to D3, E2, E3, F1 to F5 are recreated from the code with its exact labels. Replace with real captures or the Figma app frames before render (decision 2). |
| 8 | Feature claims match the PRD and the code | Pass | Only shipped features shown. Simulation, email, Telegram message, WalletConnect on phone and Slither are left out. |
| 9 | Security terminology is correct | Pass | Confirmed finding, Potential risk, Unavailable check, Prepared, not sent, Revoked, verified on-chain. All from code. |
| 10 | Wallet-owner authorization is explicit | Pass | Board F: owner ticks the confirmation, presses Open in my wallet, approves in their own wallet. CUPA never signs. |
| 11 | All frames are visually connected | Pass | 26 transitions in 10 cover every change of shot. |
| 12 | No element appears without a defined transition | Pass | Each element arrives by a transition in 10 or its own site motion in 08. Recheck on the render. |
| 13 | Typography and colour are consistent | Pass with a note | Plan uses #5158dc, Geist, Inter, Geist Mono. The reference frames use Inter for everything because Geist was not installed where they were made. |
| 14 | No invented performance metrics | Pass | No user counts, detection rates or speeds. The score 64 and all rows are the site's labelled example, or say Example. |
| 15 | Unavailable checks never read as clean | Pass | Grey dot, the words Unavailable check, and E1 holds on "These are not counted as clean." |
| 16 | The destination URL is real | Pass | usecupa.vercel.app is the live production site. Swap it if you launch on another domain (decision 5). |
| 17 | No em dashes, hype words or slop | Pass | Checked across all files in this folder. |

## Before render

1. Decisions 1 to 5 in 00-README answered.
2. Recreated frames replaced with real captures.
3. A fresh capture of the live landing page if anything shipped since 12 Dec 2026.
4. Storyboard and treatment approved by you.

## Render check, 12 Dec 2026

Checked on frames from the 720p file at 1, 3, 5, 5.9, 8.3, 8.7, 10.8, 12, 42.4, 42.8, 64.3, 66.9, 69, 72, 73.8 and 83.9 s, plus contact sheets of every scene.

| # | Result on the render |
|---|---|
| 1 | Pass. The C is revealed from the official mark by a sweep. The lockup swaps to cupa-lockup.png unchanged. |
| 2 | Pass with a note. Head is the official mark's, cut by colour, not redrawn. Body, legs and tail are drawn in its colours. Please judge the body on screen. |
| 3 | Pass. The raccoon lands head aligned with the mark, then crossfades to the mark's own raccoon. |
| 5, 6 | Pass. Landing scroll uses the 12 Dec captures in section order. |
| 7 | Open. App screens come from the code with example data, not Figma or a real account. See 09 for the five panels that differ. |
| 10 | Pass with a note. F4 shows CUPA's own status steps. No wallet sheet is drawn. |
| 13 | Pass. Geist, Inter and Geist Mono used in the render. |
| 16 | Pass. End card shows usecupa.vercel.app. |
| Sound | Pass with a note. Music only, low. Not checked on a phone speaker by me. |

Two things seen in the app screens, not changed by the film: the sign-in showcase says "Transaction checked / No known risks found", and Safe Trade copy says "Nothing is simulated". Worth checking against the product before launch.
