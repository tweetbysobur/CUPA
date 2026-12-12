# 09. Product showcase motion breakdown

Boards D, E and F, 0:42.6 to 1:13.0. Only features that exist in the code are shown. Every value is example data and is marked as such.

## Before production

Replace every frame marked "Recreated from code" with a real capture of the same page. Two ways:
1. Add one Solana wallet in watch-only mode and one connected wallet to a demo account, then capture the real pages.
2. Use the app frames in the CUPA Figma file "Redesign, Dec 2026", if they match the live code.

## Board D. Sign in, wallets, dashboard

| Panel | Real component | What moves | Key copy |
|---|---|---|---|
| D1 | auth sign-in page | Push through Get started, page settles. Pointer picks Sign in with Solana wallet. | Sign in to CUPA. Continue with Google. Sign in with Solana wallet. Sign in with EVM wallet. |
| D2 | wallets/connect-panel | Two wallet cards. Connected status appears after the step "Sign the message in your wallet". | Connected with a Solana wallet. Watch-only. CUPA can read this wallet but cannot prepare protective actions for it. |
| D3 | overview/overview and deck | Cards slide in left to right, then one swipe through the deck. | Needs attention, Portfolio value, Network coverage, Approval Guardian, AI Security Investigator. |

## Board E. Investigation, monitoring, findings

| Panel | Real component | What moves | Key copy |
|---|---|---|---|
| E1 | wallets/security-panel | Score ring as on the landing page. Push to Checks that could not run. | These are not counted as clean. |
| E2 | wallets/monitoring-panel | One scan line crosses the panel when Last successful check updates. Observed activity row fades in at the top. | Monitoring. Coverage. Last successful check. Next check. Failed checks in a row. Observed activity. |
| E3 | threats/threat-centre | List rows rise in, one by one, each with its own status dot. | Finding status. Open wallet. |
| E4 | investigator/investigator | Question typed at a calm pace, answer fades in by paragraph. | Why is my Solana score High? Answers come from your CUPA record. CUPA never signs for you. |

## Board F. Prepared action and owner control

| Panel | Real component | What moves | Key copy |
|---|---|---|---|
| F1 | guardian/approval-guardian | Pointer presses Revoke. | Active on-chain. Revoke. |
| F2 | ApprovalItem review card | Status line "Reading the allowance on-chain and preparing the revocation", then the card opens with its rows. | Prepared, not sent. Network, Program, Instruction, Token account, Mint, Delegate removed, Delegated now, SOL sent 0, Estimated fee Shown by your wallet. |
| F3 | same card | Checkbox ticked, Open in my wallet pressed. | I checked the program, token account and delegate above. I want to revoke this delegate and pay the network fee. |
| F4 | the owner's wallet | Wallet sheet slides up over CUPA, owner approves. Generic sheet, no wallet brand. | Waiting for your wallet. Caption: It never holds your keys or signs for you. |
| F5 | action history | Status steps through four labels. | Sent from your wallet. Checking on-chain. Revoked, verified on-chain. |

## Showing the three result types

Every place findings appear, the three types keep their own look: High or Medium with a red or amber dot for Confirmed finding and Potential risk, a grey dot for Unavailable check. An unavailable check is never shown with a green dot, a tick, or any word like safe or clean.

## Not shown, on purpose

Safe Trade simulation, email alerts, Telegram messages, WalletConnect on a phone, contract source review. Each is either not live or not captured yet (see 01). Safe Trade Engine still appears as a card in Board C.
