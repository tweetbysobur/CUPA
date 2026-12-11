# D-23 Risk Configuration and Scoring Audit

Status: audit complete. All 13 decisions in section J were approved on 9 December 2026 (section K records them, Q3 changed to option b). Implementation as decision D-19 is in progress and is not complete until section K says so.
Date: 9 December 2026. Branch: `phase5-11-implementation`. Scoring version audited: `v1-provisional`.

How to read this report. "Established" means read from code or measured. "Unknown" means the code or data does not say. "Proposed" means a recommendation that needs approval. Where a number is proposed without evidence behind it, the report says so.

## A. Executive findings

1. One score exists in CUPA. It is the per-network wallet assessment in `backend/src/modules/security/scoring.js`. Safe Trade, token lookup, Slither and the investigator assign severities to findings but compute no score. There is no wallet-level score across networks.
2. The score is deterministic and the model cannot change it. The investigator only quotes stored scores, and a guard removes any score sentence that no tool returned (`investigator/guard.js`). This part is sound.
3. The most serious defect is coverage blindness. A score of 0 is shown as "No risk indicators in completed checks" in a green tone even when almost every check was unavailable. In the local e2e database, 15 of 58 assessments score 0. Examples: 1 check completed and 15 unavailable, with 485 held tokens not checked. 991 of 1,027 unavailable token checks came from `rate_limited`. This breaks the intent of PRD 8.2 even though the unavailable checks are listed below the headline.
4. The score ignores open findings that were not re-checked in the run. Unavailable checks correctly never resolve a finding, but the score is computed from the current run only. Measured locally: a BNB wallet scores 0 (informational) while 4 high findings are open. A Solana wallet scores 20 (low) while a medium finding is open.
5. Correlation grouping is inconsistent. Five token accounts delegated to the same address on Solana score 30. Five approvals to the same spender on EVM score 20. The same token flagged by both the approval check and the token check scores 68 instead of 65.
6. Classification does not affect points. A provider-reported flag and an on-chain confirmed fact with the same severity score the same. The only way to reach Critical today is a provider-reported sanction (potential risk). The highest confirmed on-chain finding scores 65 (High).
7. The same fact has two severities depending on the source. Example: a Solana mint freeze authority is `low` from the on-chain rule and `medium` from the GoPlus `freezable` flag. The worst wins, so the provider flag overrides the on-chain fact.
8. The score cannot be explained from the interface. The stored explanation holds per-group points, duplicates and extra points. The interface shows none of it.
9. There is no labelled scenario set. PRD 8.2 requires one. The documented owner decision for calibration is D-19, and it is still open.
10. Naming conflict in the documents. PRD defines D-23 as alert relevance thresholds. `scoring.js` ties calibration to D-19. ROADMAP says scoring thresholds wait on D-23. This needs one decision (section J, question 1).

Recommendation in one sentence: keep the v1 magnitudes (they are the only documented numbers and no evidence supports different ones), fix the structure (grouping, duplicate facts, carry-forward of open findings, coverage as a separate output), and ship it as a new immutable version `v2`.

## B. Existing scoring architecture

Flow, all in the worker (`assessor.js`):

1. `gather` retrieves provider data per wallet network: address reputation, approvals, held tokens, token security (first 15 held tokens), on-chain allowances (EVM), token accounts and mints (Solana).
2. `evaluate` runs the pure rules in `rules.js`. Each rule returns one check: `completed` (with an outcome) or `unavailable` (with a reason).
3. `scoreChecks` in `scoring.js` scores the completed checks of this run.
4. `store` writes evidence, checks, findings and the assessment in one transaction. `risk_assessment` records score, category, `scoring_version_id`, the explanation JSON and the timestamp. `risk_assessment_check` records each check as `contributing`, `completed_no_issue` or `unavailable`.

Scoring rules in v1 (established from code):

| Step | Rule |
|---|---|
| Eligible checks | Completed checks with outcome `confirmed_finding` or `potential_risk`. No assessment (null) when no check completed. |
| Points per check | Base by severity: critical 85, high 65, medium 45, low 20, informational 0. Minus 5 for a potential risk with low confidence (never below 1). |
| Grouping | `spender:<address>` for approvals, `token:<ref>` for token checks, `<targetType>:<ref>` for everything else. A group counts its worst check only. |
| Aggregation | Score starts at the worst group's points. Each further group adds 3, capped at 10 extra. Result is capped at the max of the worst group's category. |
| Categories | 0 informational, 1 to 34 low, 35 to 59 medium, 60 to 79 high, 80 to 100 critical. Stored in `scoring_version` and `scoring_category_range`. |
| Zero | Score 0 carries a note that it is not a guarantee of safety. |
| Version | Fixed in code as `SCORING_V1`. A change must be a new version. Base points and extra parameters are not stored in the database, only the ranges. |

Other severity users that do not score: notifications filter on finding severity (default minimum `low`, user setting `minSeverity`), Threat Centre sorts and counts by severity, Safe Trade lists decode findings and provider findings, token lookup lists checks, Slither maps detector impact to severity as potential risks.

Consumers of the score: `security.service.js` (reads stored assessments), `security-panel.js` and `lib/security.js` (headline and tone), `investigator/report.js` (passes score, category and provisional flag).

## C. Scoring factor inventory

Every factor below is deterministic in how CUPA maps it to a severity. The input signal is provider-derived unless the table says on-chain. "Overlap" names another factor that can describe the same underlying issue. Current weight is the base points of the factor's severity (critical 85, high 65, medium 45, low 20). Contribution is never additive per factor. See the aggregation rule in section B.

### C.1 Wallet address reputation (`wallet_address_reputation`)

Source: GoPlus `address_security`. EVM only. Class: always `potential_risk`. Confidence: medium when GoPlus names data sources, otherwise low. Check severity is the worst flagged signal. Solana returns `unsupported_capability` on every run (4 such rows locally), so the check is permanently unavailable there.

| Flag | Severity |
|---|---|
| sanctioned | critical |
| stealing_attack, phishing_activities, cybercrime, money_laundering, financial_crime, blackmail_activities, darkweb_transactions | high |
| honeypot_related_address, malicious_mining_activities, fake_kyc, blacklist_doubt, mixer, fake_token, fake_standard_interface | medium |
| reinit, gas_abuse | low |
| contract_address | not scored (address type) |

Limits: provider flags only. Flag accuracy and base rates are unknown. A wallet flagged for several signals scores the same as one flagged for the worst signal.

### C.2 Approval spender risk (`approval_spender_risk`)

Source: GoPlus approvals plus Alchemy `allowance` (on-chain, EVM). Class: `potential_risk`. Confidence medium when the allowance was read on-chain, low when not. A zero on-chain allowance gives a verified `no_issue_detected`. A provider-missing approval is `unavailable`, never resolved by absence.

| Factor | Severity | Evidence |
|---|---|---|
| spender_on_doubt_list | high | GoPlus |
| spender_malicious_behavior | high | GoPlus |
| token_flagged_malicious | high | GoPlus (the token, not the spender) |
| spender_not_a_contract | medium | GoPlus `is_contract` |
| unlimited_to_unverified_contract | low | GoPlus `is_open_source` false and unlimited amount |

Overlap: `token_flagged_malicious` describes the token and can duplicate `held_token_security` on the same token. They sit in different groups today. An unlimited allowance to a verified, unflagged spender is not scored at all.

### C.3 Held token security, EVM (`held_token_security`)

Source: GoPlus `token_security`. Class: `potential_risk`, confidence medium. Limited to the first 15 held tokens per run (`maxTokensPerRun`). The selection order is the provider's order. Whether it follows value is unknown.

| Factor | Severity |
|---|---|
| is_honeypot, cannot_sell_all, is_airdrop_scam, owner_change_balance | high |
| hidden_owner, can_take_back_ownership, selfdestruct, transfer_pausable, slippage_modifiable | medium |
| high_buy_tax, high_sell_tax (50% or more, hard-coded `HIGH_TAX = 0.5`) | medium |
| is_blacklisted, trading_cooldown | low |

### C.4 Held token security, Solana (`held_token_security`)

Source: GoPlus. Class: `potential_risk`, confidence medium.

| Factor | Severity |
|---|---|
| balance_mutable_authority | high |
| freezable, closable, transfer_hook_upgradable | medium |
| transfer_fee_upgradable | low |

### C.5 Solana token account delegate (`solana_token_delegate`)

Source: on-chain token account read at finalized commitment (Alchemy RPC). Class: `confirmed_finding`, confidence high. One check per account with a risk, plus a wallet-level scan that is a no-issue record.

| Factor | Severity |
|---|---|
| delegate_covers_full_balance | medium |
| delegate_covers_part_of_balance | low |
| close_authority_not_owner | low |

Group key is the token account, not the delegate address.

### C.6 Solana mint authority (`solana_mint_authority`)

Source: on-chain mint account. Class: `confirmed_finding`, confidence high. Mint authority (supply inflation) is recorded in detail and deliberately not scored.

| Factor | Severity |
|---|---|
| permanent_delegate (not the wallet) | high |
| transfers_paused | medium |
| freeze_authority, transfer_hook_upgradable, transfer_fee_changeable, transfers_pausable, new_accounts_frozen | low |

Overlap: `freezable`, `transfer_hook_upgradable` and `transfer_fee_upgradable` from GoPlus describe the same facts. They share the group `token:<mint>`, so the worst severity wins, and for two of them the provider table is higher than the on-chain table.

### C.7 Severities that do not feed any score (for completeness)

| Surface | Established behaviour |
|---|---|
| Token lookup (`token-intel.js`) | `evm_contract` not a contract high (confirmed), proxy medium or low (confirmed), holder concentration medium (potential, low confidence, threshold in `HOLDER_THRESHOLDS`). Market data is never a score input. |
| Safe Trade EVM decode | Unlimited allowance medium, NFT collection approval medium, undecodable call low. All confirmed from transaction data. |
| Safe Trade Solana decode | Authority hand-over high, account reassign high, unlimited delegate medium, limited delegate low, close account medium, unknown program low. All confirmed. |
| Simulation | A failed simulation is a medium potential risk. |
| Slither | Detector impact High, Medium, Low, Informational maps to the same severity names. Always potential risk. |

Unknown for every factor above: the real-world loss probability and the false positive rate. The repository holds no labelled incident data.

## D. Identified defects and inconsistencies

Evidence is either code reading or the read-only harness `backend/scripts/d23-audit-scenarios.js` (synthetic checks fed to the unchanged scorer) or the local e2e database (real provider runs from earlier sessions, local only).

| ID | Defect | Evidence | Impact |
|---|---|---|---|
| D1 | Coverage blindness. Score 0 reads "No risk indicators" with green tone regardless of coverage. | Harness S14 and S15 give 0 with 2 or 3 unavailable. Local data: 15 of 58 assessments are 0, including 1 completed and 15 unavailable (2 rows). | A user can read an almost unchecked wallet as clean. Violates the spirit of PRD 8.2 and 8.3. |
| D2 | Score omits open findings not re-checked this run. | Local: BNB latest score 0 with 4 open high findings and 12 tokens not checked. Solana latest 20 (low) with an open medium token finding. Code: `scoreChecks` receives only this run's checks. | Score and Threat Centre disagree. A rate-limited run lowers the score. |
| D3 | Inconsistent grouping. Solana groups by token account, EVM by spender. | Harness S08 gives 20, S09 gives 30. | Comparable situations score differently. |
| D4 | Same token counted twice across checks. | Harness S10 gives 68 for one flagged token (65 expected). | Inflation, small. |
| D5 | Classification ignored in points. | S01 (potential, sanction) 85. S02 (confirmed, permanent delegate) 65. | Provider flag outranks a CUPA-verified fact. Provider flags are meant to stay evidence. |
| D6 | One fact, two severities by source. | `freezable` medium vs `freeze_authority` low. `transfer_hook_upgradable` medium vs low. | Explanations contradict each other. Worst-wins uses the provider value. |
| D7 | Score cannot be explained in the UI. | Contributions, duplicates and extra points are stored and never displayed. | Users cannot see why a score is 68. |
| D8 | Coverage of tokens is capped at 15 and ordered by the provider. | `maxTokensPerRun` 15, local `tokensNotChecked` up to 485. | The score describes an arbitrary slice of large wallets. |
| D9 | Structural unavailability is permanent on Solana. | Address reputation is `unsupported_capability` on every Solana run. | Any coverage measure that counts it would keep Solana wallets permanently partial. |
| D10 | Notification default may flag normal issuer controls. | `DEFAULT_MIN_SEVERITY = low` and `freeze_authority` is a confirmed low finding. A Solana stablecoin holder gets a finding and a notification by code path. Not observed live. | Alert fatigue. |
| D11 | Boundary fragility. | Low-confidence high is 60 and low-confidence critical is 80, exactly the category minimum (S06, S07). The category cap in the aggregator can never trigger with current numbers. | A change of 1 point to a base or penalty moves a category with no test warning. |
| D12 | EVM and Solana treat comparable capabilities differently. | A Solana delegate over the full balance is a confirmed medium. An EVM unlimited allowance to a verified, unflagged spender is not scored. | Possibly justified by base rates (unlimited approvals are ubiquitous). No evidence either way. Raised as a decision, not a defect. |
| D13 | Documented thresholds cannot be reproduced from the database. | Only ranges are in `scoring_version`. Bases and extras live only in code. | A past score can be explained from stored contributions, but a version cannot be reloaded. |
| D14 | Document naming conflict (D-19 vs D-23). | PRD 863 and 867, `scoring.js` header, ROADMAP rows 6 and 5. | Approval of "D-23" could be read as alert thresholds. |
| D15 | No labelled scenario set. | PRD 8.2 requires it. Tests are synthetic unit tests. | No calibration evidence. |

Not defects (checked): duplicate evidence across runs is not accumulated (one assessment per run), unavailable checks never contribute or resolve a finding, a model cannot alter the score, and the categories cover 0 to 100 once (`validateRanges` and a database exclusion constraint).

### Measured behaviour of v1 (harness output, synthetic inputs)

| Scenario | Score | Category |
|---|---|---|
| S01 provider sanction, potential, medium confidence | 85 | critical |
| S02 confirmed permanent delegate | 65 | high |
| S03 confirmed delegate over full balance | 45 | medium |
| S04 EVM unlimited approval to unverified contract | 20 | low |
| S05 same, low confidence | 15 | low |
| S06 high, low confidence | 60 | high |
| S07 critical, low confidence | 80 | critical |
| S08 same spender, 5 tokens | 20 | low |
| S09 same delegate, 5 token accounts | 30 | low |
| S10 same token flagged by approval check and token check | 68 | high |
| S12 ten different medium tokens | 55 | medium |
| S13 one high and ten lows | 75 | high |
| S14 only address check completed clean, approvals and tokens unavailable | 0 | informational |
| S15 Solana, accounts unavailable, one clean token | 0 | informational |
| S16 all unavailable | no assessment | none |
| S17 one medium and 50 clean | 45 | medium |
| S18 one medium and 5 unavailable | 45 | medium |
| S19 four lows in four groups | 29 | low |
| S20 fifty lows in fifty groups | 30 | low |

Reachable maximum per worst severity under v1: low 30, medium 55, high 75, critical 95. Headroom to the next category is 4, 4, 4 and 5 points.

## E. Proposed scoring methodology (version `v2`, not implemented)

Principles:

1. The score measures findings. Coverage measures what was checked. They are separate outputs. Coverage never adds or removes points, because treating an unavailable check as risk or as safety would both invent a fact.
2. A finding counts once per underlying issue, whatever number of checks or sources report it.
3. One fact has one severity, whatever the source. Source and classification are shown, and do not silently change points.
4. The score uses every open finding, not only the findings of the latest run.
5. A model never sets, changes or restates a score except by quoting the stored value.

Proposed rules:

| Rule | Proposal | Fixes |
|---|---|---|
| R1 Grouping at factor level | Each risk factor maps to one issue key: `spender:<addr>` (EVM spender factors), `delegate:<pubkey>` (Solana delegate), `token:<ref>` (any token-level factor, including `token_flagged_malicious` from the approval check), `token_account:<ref>` (account-specific factors such as a close authority), `wallet:<addr>` (address reputation). A group scores its worst factor. | D3, D4 |
| R2 One severity per fact | One table keyed by fact, not by provider. Where an on-chain fact and a provider flag describe the same property, use the on-chain severity. Provider-only facts keep their current severity. | D6 |
| R3 Carry-forward | Score input = checks completed in this run, plus open findings whose check was unavailable or not selected this run. Carried contributions are marked `carried_forward` with the date last seen. Resolution rules do not change. | D2 |
| R4 Points | Unchanged from v1: bases 85, 65, 45, 20, 0. Low-confidence potential risk minus 5. Extra 3 per further group, max 10. Capped inside the worst group's category. | none |
| R5 Classification | Keep points equal for confirmed and potential at the same severity (no evidence supports a discount). Show the class and the evidence source on every contribution. Section J, question 3 covers whether a potential-only assessment may reach Critical. | D5 (visibility) |
| R6 Coverage | A separate object stored beside the score (below). | D1, D8, D9 |
| R7 Explanation | The interface shows each contribution (group, severity, class, points, carried-forward date), the extra points and the coverage. | D7 |

Coverage object (proposed):

| Field | Meaning |
|---|---|
| domains | One entry per applicable domain with `complete`, `partial` or `unavailable`. EVM: address reputation, approvals, held tokens. Solana: token accounts (delegates and mints), held tokens. |
| notApplicable | Domains the network cannot provide, for example Solana address reputation. Listed to the user, excluded from the completeness count. |
| tokens | `{ held, checked }` and, where portfolio pricing exists, the share of held value that was checked. |
| level | `full` (every applicable domain complete and all held tokens checked), `partial`, or `minimal` (one domain or none complete). |

Score states:

| State | Condition | Headline wording |
|---|---|---|
| `not_assessed` | No check completed | "Not assessed" (unchanged) |
| `findings` | At least one contribution | "<Category> risk, N of 100", plus "At least" when coverage is not full, because unchecked areas could hold more |
| `no_indicators_full` | Score 0 and coverage full | "No risk indicators in the checks CUPA ran. Not a guarantee of safety." Neutral-positive tone. |
| `no_indicators_partial` | Score 0 and coverage not full | "No risk indicators found in the N of M areas checked. The rest was not checked." Neutral tone, never the green success tone. |

The stored numeric score stays 0 to 100. The state, not the number, drives the wording, so a 0 can never be read as a clean bill.

## F. Recommended weights and thresholds

Every number below is a v1 number kept in v2. The reasoning is structural. No number is backed by calibration data, and that is stated, not hidden.

| Parameter | Value | Reasoning | Evidence |
|---|---|---|---|
| Score range | 0 to 100 | PRD 8.1 | documented |
| Informational | 0 only | Reached only when no group contributes | documented |
| Low | 1 to 34 | PRD 8.1 | documented, uncalibrated |
| Medium | 35 to 59 | PRD 8.1 | documented, uncalibrated |
| High | 60 to 79 | PRD 8.1 | documented, uncalibrated |
| Critical | 80 to 100 | PRD 8.1 | documented, uncalibrated |
| Base low 20 | | Sits inside 1 to 34 with 14 points of headroom for extras | structural |
| Base medium 45 | | Inside 35 to 59, 14 points of headroom | structural |
| Base high 65 | | Inside 60 to 79, 14 points of headroom | structural |
| Base critical 85 | | Inside 80 to 100, 15 points of headroom | structural |
| Extra per further group 3, max 10 | | Lets several issues rank above one, and never changes category (max reachable 30, 55, 75, 95) | structural, uncalibrated |
| Low-confidence penalty 5 | | Lowers a weakly supported provider flag. Lands on 60 and 80 for high and critical, so category does not change today | uncalibrated, boundary pinned by test |
| Severity per factor | as sections C.1 to C.6, with R2 applied | Existing table. Changes only where two tables disagree for one fact | see below |

Proposed severity changes (the only ones, each with its reason):

| Factor | Now | Proposed | Reason |
|---|---|---|---|
| GoPlus `freezable` (Solana) | medium | low | Same fact as on-chain `freeze_authority` (low). On-chain is CUPA-verified. |
| GoPlus `transfer_hook_upgradable` (Solana) | medium | low | Same fact as the on-chain rule (low). |
| Everything else | unchanged | unchanged | No evidence for a different value. |

Whether the on-chain values themselves are right, for example a freeze authority being low or a transfer hook being low, is unknown. It is a calibration question for D-19, not something this audit can settle.

What is deliberately not proposed: new bases, new category boundaries, a discount for potential risks, a bonus for corroborating sources, a penalty for unavailable checks, and a value-weighted score. Each would be a number chosen without data.

## G. Unavailable-data treatment

1. An unavailable check adds nothing and removes nothing. It never produces a clean result and never resolves a finding.
2. It lowers coverage, and coverage drives the wording and tone (section E).
3. An open finding whose check is unavailable stays in the score as `carried_forward` (R3).
4. A structurally unsupported capability (Solana address reputation) is `notApplicable`, not unavailable. It is listed under "not covered" so the user is not told it passed, and it does not keep Solana wallets permanently partial.
5. A wallet with no completed check has no assessment. Unchanged.
6. A temporary provider limit (`rate_limited`, `provider_timeout`) is a coverage gap with a retry, not a finding. 96 percent of unavailable token checks (991 of 1,027) in local data are `rate_limited`, so the run budget for the token domain should be reviewed separately from scoring (section J, question 12).
7. The numeric score of a partially covered wallet with findings is a lower bound and is labelled so.

## H. Risk configuration surface

Goal: nobody can make a risky wallet look safe by changing a setting, and every change is versioned and reversible.

| Setting | Control | Why |
|---|---|---|
| Classification rules (confirmed, potential, unavailable) and the rule that zero is not safety | System only, in code | Core product guarantees |
| Severity per factor, grouping keys, unavailable treatment | System only, new version per change | Must stay comparable and explainable |
| Base points, extra per group, extra max, low-confidence penalty | Operator, through a new `scoring_version` row, validated | Calibration (D-19) will need to change them |
| Category boundaries | Operator, same mechanism | Same |
| Network-specific rules | System only. A factor declares `appliesTo` (`evm`, `solana`) in the catalog | Prevents cross-network surprises |
| Notification minimum severity | User (exists today as `minSeverity`). Proposed default raised to medium, see question 9 | Alert preference, does not change the score |
| Per-user weights or thresholds | Not offered | A personal score is not comparable and can hide risk |
| Per-wallet allowlist of trusted spenders | Not offered now | A compromised spender would be silenced. If ever added: acknowledge only, never changes the score, audited |

Operator configuration design (proposed, not built):

1. Store parameters in `scoring_version` as validated JSON (bases, extras, penalty, ranges). Versions are immutable once an assessment references them.
2. Validation, in code and in a database CHECK where possible:
   - ranges contiguous, covering 0 to 100 once (exists)
   - bases strictly increasing from informational 0
   - for every severity, base up to base plus extra max lies inside its own category
   - base minus the low-confidence penalty stays inside its own category
   - extra max below the smallest headroom
   - critical category minimum 80 or higher (PRD 8.1 floor, change needs a PRD change)
   - penalty between 0 and 10, extra per group between 0 and 5, extra max between 0 and 15
3. Activation history in a new table (version, activated by, reason, time) so any rollback is an activation of an earlier version. Past assessments keep their version and are never recomputed silently.
4. Change audit. The existing `audit_log` is account scoped and requires a subject user, so operator changes need their own append-only history table, with the same retention rules as the audit log. This is a design question (J, question 10).
5. Rollback. Activate the previous version. New assessments use it. Old assessments stay as recorded.
6. User-facing explanation, always visible with the score: scoring version, provisional flag, the contribution list, coverage, and the sentence that zero is not a guarantee.
7. The interface for operators is out of scope until approved. The first release of the surface should be migration and seed only, with the validator and tests, and no runtime editing screen.

## I. Test and validation plan

Existing coverage (established): `backend/tests/security.test.js` has 17 tests, 6 of them on scoring (ranges, no assessment, zero note, category cap, correlation by spender, low-confidence penalty and determinism). There is no labelled scenario set, no test for carry-forward, coverage, Solana grouping, cross-check duplicates, or boundary values.

Proposed tests. "v1 now" is measured by the harness for T01 to T10, T12, T13, T15, T22 and T23. For T11, T14, T16 to T21 and T24 to T26 it is derived by reading the code and was not run. "v2 expected" is derived from the proposed rules and has not been run, because nothing is implemented.

| Test | Input | v1 now | v2 expected |
|---|---|---|---|
| T01 confirmed high | permanent delegate | 65 high | 65 high |
| T02 confirmed medium | delegate over full balance | 45 medium | 45 medium |
| T03 potential critical | provider sanction, medium confidence | 85 critical | 85 critical, or High cap if question 3 chooses it |
| T04 low confidence | low, medium, high, critical potential | 15, 40, 60, 80 | same, and the penalised base stays in its category |
| T05 same spender | 5 tokens to one spender | 20 | 20 |
| T06 same delegate | 5 token accounts, one delegate | 30 | 20 |
| T07 same token, two checks | approval token flag high and token check high | 68 | 65 |
| T08 many groups | 10 different high, 10 different low, 50 low | not run for high, 30, 30 | 75, 30, 30 |
| T09 mixed | one high and ten lows | 75 | 75 |
| T10 critical plus lows | one critical and ten lows | 95 | 95 |
| T11 repeat across runs | same finding in two runs | one score per run | same, and carried forward findings are not added twice |
| T12 all unavailable | every check unavailable | none | `not_assessed` |
| T13 clean but thin | address clean, approvals and tokens unavailable | 0 informational | 0, state `no_indicators_partial`, neutral tone, coverage 1 of 3 |
| T14 clean and full | all domains complete, no findings | 0 | 0, state `no_indicators_full`, wording keeps the not-a-guarantee sentence |
| T15 findings and thin | one medium, five tokens unavailable | 45 | 45, labelled "at least" |
| T16 carried forward | open high token finding, token not selected this run, clean otherwise | 0 | 65 with a `carried_forward` contribution |
| T17 carried forward resolved | same, then a completed clean check for that token | 0 | 0, finding resolved, contribution gone |
| T18 Solana unavailable | token accounts unavailable | 0 | 0 partial, coverage lists token accounts unavailable and address reputation not applicable |
| T19 Solana complete | no delegates, no mint risks | 0 | 0 full coverage with address reputation under "not covered" |
| T20 duplicate facts | `freezable` and `freeze_authority` on one mint | 45 (provider medium wins) | 20 |
| T21 EVM allowance unread | approval flag, allowance not read | low confidence, minus 5 | same |
| T22 boundaries | `categoryFor` at 0, 1, 34, 35, 59, 60, 79, 80, 100 | passes today | informational, low, low, medium, medium, high, high, critical, critical |
| T23 reachable maxima | worst severity plus 10 further groups | 30, 55, 75, 95 | same, none crosses a boundary |
| T24 invariants | validator on version parameters | not present | rejects every rule in section H.2, accepts v1 and v2 |
| T25 determinism and order | shuffle input order | deterministic | identical output |
| T26 AI isolation | model text with an invented score | removed by guard | unchanged |
| T27 labelled set | 30 or more scenarios labelled by the calibration owner | none | category agreement measured and reported, never tuned silently |

Also needed before any threshold is called production: a measured coverage distribution on real wallets, and a review of the token budget (D8), because coverage `full` may be unreachable for large wallets otherwise.

## J. Outstanding decisions requiring your approval

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 1 | Naming. PRD D-23 is alert relevance. Scoring calibration is D-19. | (a) Treat this audit as D-19 and keep D-23 for alerts. (b) Redefine D-23 as scoring and add D-24 for alerts. | (a). Fewest document changes. |
| 2 | Keep v1 magnitudes in v2 | Keep, or recalibrate now | Keep. No evidence supports other numbers. |
| 3 | May a potential-only assessment reach Critical? Today only a provider sanction can. | (a) Yes. (b) Cap potential-only at High unless an on-chain confirmed finding exists. | (a), because a sanction match is an authoritative list and Critical here means "needs attention now". Marked as an assumption. |
| 4 | Factor-level grouping and one severity per fact (R1, R2) | Approve, or keep per-check grouping | Approve. |
| 5 | Carry open findings into the score (R3) | Approve, or keep run-only scoring | Approve. Fixes the measured BNB and Solana mismatches. |
| 6 | Coverage states and wording (section E) | Approve wording now and set the token coverage rule after measurement, or set a numeric rule now | Approve wording now. Do not invent a numeric token threshold before measuring. |
| 7 | Structural unsupported capabilities as `notApplicable` | Approve, or count them as unavailable | Approve. |
| 8 | EVM unlimited allowance to a verified, unflagged spender | (a) Stay unscored. (b) Score as low | (a) for now. Base rates are unknown. Revisit with labelled data. |
| 9 | Default notification minimum severity | Keep low, or raise to medium | Raise to medium for new accounts. Users keep the control. |
| 10 | History of scoring configuration changes | New append-only table, or reuse `audit_log` with a nullable subject | New table. Keeps user audit isolation intact. |
| 11 | Who owns the labelled scenario set and sign-off (D-19) | Needs a named owner | Your decision. |
| 12 | Token run budget and rate limits (15 tokens per run, concurrency 3) | Raise budget, order by value, or accept lower coverage | Separate task. Order by priced value first if portfolio pricing is available. |
| 13 | Wallet-level summary across networks (none today) | Worst network headline, or per-network only | Per-network only until calibrated. |

After approval the implementation plan is: migration adding `parameters` JSON and an activation table with grants, `scoring.js` v2 beside v1 (v1 untouched and still loadable), coverage object and states in the assessor, interface changes (contribution list, coverage, wording), the full test table above, and a documented rollout where new assessments use v2 and old ones keep v1.

## K. Approved decisions and implementation record (D-19)

Approved by the product owner on 9 December 2026. The scoring calibration work is decision D-19. D-23 stays reserved for alert relevance.

| # | Decision as approved | Change from the recommendation |
|---|---|---|
| 1 | Audit and scoring calibration belong to D-19. D-23 stays alert relevance. | none |
| 2 | Keep every v1 weight and range. No recalibration without evidence. | none |
| 3 | Potential-only assessments cap at High. Critical needs at least one confirmed finding. | Changed to option (b) |
| 4 | Group by underlying factor. One severity per fact. | none |
| 5 | Carry open findings forward until resolved or expired under documented rules. Keep original evidence timestamps and status. | none |
| 6 | Implement coverage states and wording. No numeric token coverage threshold until measured. | none |
| 7 | Structural unsupported capabilities are `notApplicable`. | none |
| 8 | EVM unlimited allowance to a verified, unflagged spender stays unscored. | none |
| 9 | Default minimum notification severity is Medium for new accounts. Existing preferences are preserved. | none |
| 10 | A separate append-only scoring configuration history table. `audit_log` isolation is untouched. | none |
| 11 | Engineering maintains the labelled scenario set. Product and security approve expected outcomes. | none |
| 12 | 15 tokens per run, concurrency 3. Priced tokens first when pricing exists. Report skipped coverage. | none |
| 13 | Per-network scoring. No combined wallet score. | none |

Details the decisions left open, chosen by engineering and listed here for review (they are parameters, so a later version can change them):

| Detail | Choice | Reason |
|---|---|---|
| Reading of Q3 | The cap applies when no contribution is a confirmed finding. One confirmed finding of any severity lifts the cap. | Literal reading of the approved wording. A stricter reading (a confirmed finding of critical severity) is stored as a parameter but not used, because no confirmed rule produces Critical today. |
| Carry-forward expiry | A carried finding stops contributing 30 days after it was last seen by a completed check. It stays open and is listed as expired. | The decision says "documented rules" and gives no period. 30 days equals the monitoring read window. Not calibrated. Needs product and security confirmation. |
| Version ids | `v1-provisional` (unchanged) and `v2-provisional` | Same naming as v1. |
| Activation control | Activation rows are inserted only by the owner role through `scripts/scoring-config.js`, with a second approver who differs from the actor. The API and worker roles can only read. | Decision 10 asks for a traceable, append-only history. |
| Not applicable | An unavailable check whose reason is `unsupported_capability`, `unsupported_network` or `unsupported_asset`. The database role stays `unavailable`. | No enum change and no change to the stored check. |

Implementation status (updated as work passes tests):

| Item | Status |
|---|---|
| Documentation first | Done (8419c5a) |
| Migration, grants, history table | Done locally. Verified by real-role DB tests. Not applied to any production database. |
| Scoring v2 engine, v1 kept | Done. Unit and DB tests pass. v1 file unchanged. |
| Coverage model and assessor | Done. Unit and DB tests pass. |
| API, notification default, interface | Done. Unit, DB and local browser checks pass. |
| Labelled scenario set (T27) | Engineering part done: 30 scenarios (L01 to L30) with engineering category labels, measured agreement recorded. Calibration-owner labels not provided. Product and security approval of expected outcomes pending. T27 is NOT closed. |
| Local quality gaps (notification tests, cross-network, expiry, T01 to T27 review) | Done, see section L. |
| Production activation | Not started and not in scope. Separate approval. |
| Shadow scoring while v1 is active | Done on branch `scoring-v2-shadow`. Every v1 assessment also scores the same checks with `v2-provisional` and stores the result in `explanation.shadow` (version, score, category, state, v2 explanation with coverage). The API, the interface, the investigator and notifications never see it. Tokens keep the v1 order. A shadow failure is recorded as `shadow_failed` or `version_not_runnable` and never stops the v1 run. Off with the assessor option `shadowVersionId: null`. Unit and DB tests pass. |

### K.1 Comparing v1 and the shadow v2 (read only)

Run as the owner role on the production branch. It lists the latest assessment per wallet network with both scores:

```sql
SELECT DISTINCT ON (wallet_network_id) wallet_network_id, network_id, calculated_at,
       score AS v1_score, category AS v1_category,
       (explanation->'shadow'->>'score')::int AS v2_score, explanation->'shadow'->>'category' AS v2_category,
       explanation->'shadow'->>'state' AS v2_state, explanation->'shadow'->'explanation'->'coverage'->>'level' AS coverage
FROM risk_assessment
WHERE scoring_version_id = 'v1-provisional' AND explanation ? 'shadow'
ORDER BY wallet_network_id, calculated_at DESC;
```

## L. Quality-gap review (local, 9 December 2026)

**Notification default.** New account with no stored preference reads and behaves as Medium: a low finding makes no notification, a medium finding does. A saved Low and a saved Critical preference are honoured. The migration backfill statements are executed from the migration file in a test: no stored value becomes Low (the behaviour that account had), a saved High or Critical is kept, a disabled preference stays disabled, a second run changes nothing.

**Cross-network isolation.** Real assessor, real roles. A finding on Ethereum does not reach Base of the same wallet, and the reverse. A carried-forward finding on one network is not carried into the other when both providers fail. Another user's wallet at the same address on the same network is separate. Every check linked to the Base assessment belongs to Base, and the Ethereum assessment is unchanged by a Base run.

**Carried-forward expiry (the rule as built).** A finding counts while `asOf - lastSeenAt <= 30 days` (the parameter `carryForwardMaxAgeDays` of the active version). At exactly 30 days it counts. One millisecond later it does not. `lastSeenAt` moves only when a completed check confirms the finding again, so a re-confirmed finding restarts its window and `firstSeenAt` is kept. An expired finding is never changed in the database: status stays `open`, the times and latest check are unchanged, and it stays in the open findings list. The explanation lists it under `expiredContributions` with `status: open`, its original times and the reason "Not re-checked for more than 30 days, so it no longer counts toward the score. It is still open." The interface shows it under "Open findings no longer counted". A resolved finding is never carried. One behaviour was clarified: when no check completed and the only open findings are expired, there is no assessment (as in v1 when nothing completes), instead of a score of 0. The finding still shows as open. No weight, threshold or decision changed.

**T01 to T27 against the approved decisions and section I.**

| Test | Covered by | Note |
|---|---|---|
| T01 to T10 | scenario runner, v1 and v2 | v1 values measured. T06 v1 is 30, T20 v1 is 45 (the section I "v1 now" figures were derived, these are run) |
| T03, T04d | runner | Q3(b): potential critical caps at 79 High. T03b confirmed critical stays 85 |
| T11 | DB test through the assessor | one finding, same score on three runs, not carried |
| T12 to T15 | runner | `not_assessed`, partial, full, "at least" |
| T16 | runner and DB | carried with original times |
| T17 | DB test | resolved by a completed clean check: score 0, no contribution. A token that is no longer held is not resolved by absence, it stays carried |
| T18, T19 | runner | address reputation is not applicable on Solana, not unavailable |
| T20 | runner | one severity per fact, v2 20 |
| T21 | real rule function | unread allowance gives low confidence, minus 5 |
| T22 to T25 | unit tests | boundaries for v1 and v2 ranges, maxima 30, 55, 75, 95, validator rejects every section H.2 rule and the database function agrees, input order including carried findings |
| T26 | unit test | the guard removes an invented score and keeps a score a tool returned |
| T27 | labelled set | engineering labels, measured and recorded, see below |

**T27 result.** 30 scenarios. v2 category agrees with the engineering label in 30 of 30. v1 agrees in 28 of 30 (L08 sanctions flag alone: v1 critical, labelled high. L17 carried honeypot: v1 informational, labelled high). Limits of this result: the labels were written by the engineer who built the engine, from the same rules, so 30 of 30 shows internal consistency, not independent calibration. It does not replace the calibration-owner labels. Nothing was tuned to reach it.

**Still open for D-19.** Calibration-owner labels and product and security approval of expected outcomes (T27). A measured coverage distribution on real wallets and a review of the token budget. Production migration and activation (separate approval). A live-provider check of v2 assessments.

## Appendix: files inspected

Backend: `modules/security/{scoring,rules,assessor,security.service,security.routes,jobs}.js`, `modules/notifications/{notifier,notifications.service,delivery}.js`, `modules/investigator/{report,guard,orchestrator}.js`, `modules/token-intel/token-intel.js`, `modules/safe-trade/{safe-trade.service,simulation,solana-decode}.js`, `modules/contract-analysis/slither.js`, `modules/wallets/providers/{goplus,registry,retrieval}.js`, `prisma/migrations/20261208000002_security_assessment`, `tests/security.test.js`.
Frontend: `lib/security.js`, `components/wallets/security-panel.js`, `components/investigator/investigator.js`, `components/threats/threat-centre.js`.
Documents: PRD.md (8.1, 8.2, 8.3, 18), ROADMAP.md, RELEASE_READINESS.md, DATABASE_SCHEMA.md (9.3, 9.4), API_INTEGRATION.md, AGENTS.md.
Data: local `cupa_e2e` database, read only (58 assessments, 12 wallet networks, runs between 8 and 9 December 2026 against live GoPlus and Alchemy). This data is not production data and reflects one test wallet set, so it shows that the defects occur, not how often they occur for users.
Harness: `backend/scripts/d23-audit-scenarios.js`, read only, synthetic inputs.
