# 01. Brand and product audit

Read on 12 Dec 2026 from the repo (`main` at dc356b3) and the live site https://usecupa.vercel.app. Nothing in the product, the logo files or the live site was changed.

## What was read

- Docs: README.md, AGENTS.md, PRD.md (v1.2.2), ARCHITECTURE.md, SECURITY_MODEL.md, AGENT_SPECIFICATION.md (all five named docs exist).
- Brand files: `frontend/public/brand/cupa-mark.svg`, `cupa-lockup.svg`, `cupa-app-icon.svg`.
- Tokens and fonts: `frontend/src/app/globals.css`, `frontend/src/app/layout.js`.
- Landing: `frontend/src/app/(marketing)/home/page.js` and every section component, header and footer.
- App: `frontend/src/lib/navigation.js`, overview, wallets (connect, security, monitoring), Approval Guardian, Safe Trade, AI Investigator, Threat Centre, `lib/guardian.js`, `lib/simulation.js`, auth pages.
- Live site: every landing section captured at 1440 wide, saved in `references/live/`.

## Verified

| Item | What is true | Source |
|---|---|---|
| Product | Autonomous security and intelligence agent for wallets. It investigates, monitors, classifies, alerts, reports and prepares. It never signs or submits. | PRD 1, 2, 7.8 |
| Logo mark | A gradient C (cyan top left, through blue, to violet) with a raccoon curled inside it: the head sits in the C's opening facing in, the striped tail curves round the bottom right. | cupa-mark.svg, 240 x 240 |
| Lockup | Mark plus CUPA wordmark in navy (#141B4D, #121845). | cupa-lockup.svg, 263 x 96 |
| App icon | Mark on white, rounded square (rx 40). | cupa-app-icon.svg, 180 x 180 |
| Site wordmark | Header and footer write CUPA as live text in Geist, brand colour, tracking 0.08em. The footer ends on giant gradient CUPA letters. | site-header, site-footer |
| Brand colour | #5158dc (brand), #4b52d1 (strong), #f2f3ff (soft), ink #2b3190. | globals.css |
| Status colours | success #15803d, warning #b45309, danger #dc2626, info #0369a1, unavailable #8a90a6. | globals.css |
| Type | Geist for display, Inter for body, Geist Mono for numbers and addresses. | layout.js |
| Landing order | Header, Hero, Networks, Scan, How CUPA works, Nine tools, What stays with you, Questions, Closing band, Footer. Live matches repo. | home/page.js and live |
| Motion already on the site | Rise 700ms cubic-bezier(0.2, 0.8, 0.2, 1). Product frame rise 900ms, 28px. Ring fill 900ms with count up to 64. Scroll reveal 18px rise. Footer letters rise 900ms cubic-bezier(0.16, 1, 0.3, 1), 70ms apart, then a scan line 1100ms cubic-bezier(0.65, 0, 0.35, 1) after 560ms. | globals.css, components |
| Result terms | Confirmed finding, Potential risk, Unavailable check. Unavailable checks are "not counted as clean". | AGENTS.md, security-panel |
| Networks | Solana Mainnet, Ethereum, Base, Arbitrum One, BNB Smart Chain, Polygon PoS. | README, Networks section |
| Sign in | Continue with Google, Sign in with Solana wallet, Sign in with EVM wallet. A wallet signs one message, never a transaction. | auth components |
| Connected vs watch-only | Connected wallets prove control by signing a one time message. Watch-only: "CUPA can read this wallet but cannot prepare protective actions for it." | connect-panel |
| Prepared action | Only approval and delegate revocation. Statuses: Prepared, not sent. Waiting for your wallet. Sent from your wallet. Checking on-chain. Revoked, verified on-chain. The owner ticks a confirmation and presses Open in my wallet, then signs in their own wallet. | approval-guardian, lib/guardian |
| Alerts | In the app and on Telegram (bot commands exist). Email waits for a provider. | README |
| Score | 0 to 100, "Scoring v1-provisional". | PRD D-19, product shot |
| Production site | https://usecupa.vercel.app | live |

## Not verified, or does not exist

1. **No full-body raccoon.** The mascot exists only as the head and tail inside the C. Scenes A1 to A5 need a new body asset drawn to match the mark. This is decision 1 in 00-README.
2. **No real app captures.** You are signed out on the site from here and your account has no wallets, so no app page could be captured with real data. Boards D to F use frames recreated from the code, marked "Recreated from code" on each frame. The Figma file "Redesign, Dec 2026" has the app pages, but this thread could not open it, so those frames were not used.
3. **AI Investigator** has not given its first answer in production. E4 uses the landing page's example answer, which is labelled Example data on the site.
4. **Telegram alert format** was not captured. The film does not show a Telegram message until a real one exists.
5. **WalletConnect** on a real phone is untested. The film shows a browser wallet only.
6. **Safe Trade simulation.** The Safe Trade page header says "Nothing is simulated", while the component can show a simulation result and the README says "simulation where available". The film makes no simulation claim.
7. **Slither and email alerts** are not live. Not shown.
8. **Example values.** Every number in the film (score 64, rows, times) comes from the landing page's labelled example or is written as "Example". Nothing claims real users, volume or detection rates.

## Things worth knowing outside the film

- Your memory had the brand colour as #5A62E6. The code says #5158dc. The film uses #5158dc.
- The sign in page's decorative card reads "Transaction checked / No known risks found". It is an illustration, but the wording sits close to the "No risks found" rule in AGENTS.md. Not changed, only noted.
- The closing lines "SECURITY, WITH INTELLIGENCE." and "Your assets. Your control. Smarter security." come from your brief and are not on the site. They appear only on the end card.
