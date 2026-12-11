# Market State — pending changes and permanent handoff

Audit: 2026-12-11. **LIVE V27.9**, main a13162aa927738e5a5025eb2c96639ed0f05b1b9; Vercel production READY dpl_Cxk73T8ctgdp87Hjys5Pbxfa31m7. Production URL: https://k-market-state.vercel.app.

## Active release state
- Pending application version: **V28.0**, explicitly authorized for production rollout. Integrated branch `v28-order-entry`, HEAD `2f5bd69665a361c6339a14789c2916963af0dcd5`, based on verified V27.9 production main. Production has not changed. Prior Order Entry pending commit `6f831a8d2934f6669ffe0c36e47654a1b6d9efbc` is preserved as an ancestor; inspect its exact diff before release. Reconciliation commits `213dfc8a0addee18bd5d0e5cd226620ceaf30141` and `2f5bd69665a361c6339a14789c2916963af0dcd5` are implemented and committed, with automatic preview READY `dpl_RmksQt8Q4NaGswD5FLfpMSr2g7pi`. Hold for explicit production release authorization.
- Initialization: permanent docs on `market-state-development-docs`, based on the exact production SHA above. The active pending release ledger below supersedes the initialization-only status. No app change, migration, version bump, deployment request or merge to main. This is the canonical documentation branch until the four Markdown files can be included in a later explicitly authorized release. Read it at the start of every new conversation. Maintain this branch and update references promptly. The branch-only vercel.json rule disables Git-triggered deploys on this exact docs branch; do not transplant that guard to feature branches or change project-level settings.
- V27.9_PENDING.md is historical/stale status, not a request to release again. It is superseded by CHANGELOG.md and this file.
- No open PRs. All 47 existing branches (main + 46 non-main) were enumerated via GitHub branch API and compared against the immutable production SHA. 33 are ancestors, one identical, 12 divergent. The older branches are retained; no deletion, reset, merge, cherry-pick or force-push performed.

## Outstanding verification (not new feature authorization)
| Item | Status / evidence | Next action |
| --- | --- | --- |
| V27.9 icon refresh and scroll-to-top | Released; physical devices outstanding per V27.9_PENDING.md | Real iPad installed PWA, Galaxy Fold and desktop; check all 3 sections, old icon cache, standalone reopen; do not clear app data |
| V27.7/V27.8 opening | Released; mobile decoded first-frame, low-power and native-video flicker fixes in source, STARTUP_ANIMATION.md | Real iPad portrait/landscape, Fold, reduced motion, skip, offline/slow, bfcache and deadline |
| V27.8 new Order Entry fields | Released | Validate numeric price/premium/% wheels, recent ticker selection, restore and record/export paths |
| V27.6 note/clone lifecycle | Released | Validate append-only timestamps, submit/missed/cancelled/unfilled/clear/clone/restore/voice recovery with isolated fixtures |
| Storage, sync and backups | V25.8.1/2 & V25.9 safety fixes live | Read-only audit / isolated fixtures: compact recovery, conflict/owner isolation, backup completeness, restore paths. No actual personal records touched |
| AI dictation | Live inline mic; prior conversations reported successful authorized transcription | Real iPad microphone behavior; model selection, cursor insertion and recovery. An optional persistent Fast Mic ready experiment was mentioned in an earlier V25.7 conversation; not established as approved/currently pending, not present in inspected V27.9 dictation initialization; do not reintroduce without user request |
| Production runtime | Recent 30-minute Vercel grouped error/fatal query returned no groups | No evidence of errors in that window; not proof of functional correctness, no physical or authenticated tests run |
| Historical divergent branch patch audit | 12 branches retain unique commits; their themes were generally later released or superseded | Compare targeted semantics only when relevant; resolve any demonstrated omission as a new explicit pending item. Never wholesale merge |

## Branch inventory as of baseline (immutable base a13162aa9277)

### Ancestor or identical (not outstanding merely because branch exists)
| Branch | Head | Commits ahead / behind |
| --- | --- | --- |
| trade-lab-v1 | bbf1058e2ba1 | 0 / 255 |
| trade-lab-fixes-2 | d79437e7dbeb | 0 / 250 |
| trade-lab-capture-v3 | 4a3c49b1d139 | 0 / 240 |
| trade-lab-levels-v4 | 73587c1afe6e | 0 / 228 |
| trade-lab-replay-v5 | ff8b20728678 | 0 / 219 |
| replay-thesis-daily-v15 | 9f7ee17f4572 | 0 / 204 |
| replay-visual-flow-v16 | c719519f7b87 | 0 / 197 |
| entry-unfilled-drafts-v19 | 9213d6526e84 | 0 / 191 |
| sticky-frozen-plan-v20 | 937a48c12044 | 0 / 186 |
| aoi-poc-confluence-v21 | a03be80cf5fa | 0 / 178 |
| v22-groq-dictation | 422f245cff69 | 0 / 175 |
| journal-exit-time-v22 | cb0586901689 | 0 / 169 |
| v22-combined-release | ac28d31766b9 | 0 / 166 |
| v23-journal-workspace | adf6dc6836aa | 0 / 155 |
| v24-daily-journal-template | e4c090fc5556 | 0 / 144 |
| v24-1-compact-backups | ca0b1ba826fc | 0 / 139 |
| v25-drive-backup | 2d47c36acdee | 0 / 128 |
| v25-1-range-persistence-confirmation | cee5e40a4b0f | 0 / 117 |
| pattern-presets-v25-2 | ad82e644ac6c | 0 / 92 |
| v25-7-reconciliation | 3d53b521f728 | 0 / 76 |
| v25-8-saved-ideas | f17dd2a5b04e | 0 / 70 |
| v25-8-1-storage-hotfix | ecbb473469f2 | 0 / 64 |
| v25-8-2-drive-paging | fd3c11595226 | 0 / 63 |
| v25-9-responsiveness | 2dee59b0f0c6 | 0 / 58 |
| v27-1-mobile-price-wheels | 4fbf97ecc109 | 0 / 44 |
| v27-2-range-price-wheels | 946f62940262 | 0 / 40 |
| v27-3-inline-reference-controls | 7b5a5662a68b | 0 / 36 |
| v27-4-popup-autosave-12h | 68dc546e7fd2 | 0 / 31 |
| v27-5-simple-past-trade | b697faa3f475 | 0 / 22 |
| v27-6-timestamped-trade-notes | 4f7736b98679 | 0 / 12 |
| startup-animation-v7 | d05797fe19a6 | 0 / 11 |
| startup-v7-mobile-playback-fix | aa0ecaa4ef0f | 0 / 10 |
| v27-8-combined-release | ef29d5d17b51 | 0 / 3 |
| v27-9-scroll-to-top | a13162aa9277 | 0 / 0 (identical) |

### Divergent historical branches — quarantine from future release
These comparisons establish topology, not patch equivalence. Early replay and range features have later released equivalents evidenced by the changelog and current modules, but an exhaustive line-by-line semantic comparison was not performed. Preserve these refs, and inspect only specific missing behavior if demonstrated.
| Branch | Head | Ahead / behind | Disposition |
| --- | --- | --- | --- |
| replay-three-pane-v6 | c69dca199144 | 3 / 218 | Historical, V6 equivalent released |
| replay-independent-v7 | 47c241109da7 | 4 / 217 | Historical, V7 equivalent released |
| replay-levels-hotfix-v8 | c579bb9447e3 | 3 / 216 | Historical, V8 equivalent released |
| replay-journal-safety-v9 | d8224ff3b79b | 4 / 215 | Historical, V9 equivalent released |
| replay-workspace-v10 | bfc124aac245 | 6 / 214 | Historical, V10 equivalent released |
| replay-cloud-candles-v11 | 1c223bcb59f8 | 6 / 213 | Historical, V11 equivalent released; cloud JS differs |
| replay-handoff-v12 | 0010b52c4c33 | 8 / 212 | Historical, V12 equivalent released; cloud/core JS differ |
| journal-refinements-v13 | 3329cb890632 | 5 / 211 | Historical, V13 equivalent released |
| opening-range-v14 | 273cecb497d1 | 4 / 210 | Historical, V14 equivalent released |
| range-submit-feedback-v24-2 | 461fe8db3346 | 8 / 139 | Historical, V25.1 and later range/save behavior; do not blindly merge |
| startup-animation-v2 | b840ab15a7b4 | 2 / 12 | Superseded by approved V7; preserve as historical experiment, never reintroduce V2 |
| icon-source-extraction-v27-9 | 950a08066c0a | 2 / 2 | Extraction workflow and source PNG only; approved icon already live; do not add workflow/source artifacts to app release |

## Active pending release — V28.0 (2026-12-11)
- **V28-ORDER-ENTRY**: previous pending Order Entry work in `6f831a8d2934f6669ffe0c36e47654a1b6d9efbc` retained unchanged as ancestor of current integrated branch. Verify all requested UI criteria from that chat against source; do not treat this reconciliation QA as Order Entry UI QA.
- **V28-RECONCILIATION**: User explicitly requested a fix to previously accepted but excluded IBKR 0DTE imports, no starting-inventory checkbox for normal 0DTE, and merge/split trades. Implemented, committed, code-tested, preview READY; not deployed. Full-day expiry-day option contracts infer flat start from user's declared workflow, including historical false flags; no import mutation or reupload. Keep ET confirmation, non-0DTE optional confirmation, unresolved cross-zero/missing-exit handling, account/date/contract identity checks and explicit journal mapping approval. Topstep overlapping paired rows grouped by account, contract, direction and ET entry date; exact-touch intervals remain separate. Previously separately linked groups protected. Replay retains individual entry/scale-in and exit markers and paired P/L. Manual merge/split via Daily Journal > Broker reconciliation > Merge / split broker trades; whole Topstep rows or complete, balanced same-direction 0DTE IBKR fill sets only, with explicit save/reset and unlink affected existing mappings first. Grouping corrections are append-only metadata in existing broker_import events, preserving raw records; no new table/storage migration. Review new imports and active mapping conflicts; invalid IBKR partition stays unapplied and visible. Previous journal notes, revisions, raw executions, import identities and P/L retained.
- Branch: `v28-order-entry`; initial commit `213dfc8a0addee18bd5d0e5cd226620ceaf30141`, final tested HEAD `2f5bd69665a361c6339a14789c2916963af0dcd5`. Versioned core/broker/UI asset URLs and SW cache updated to pending V28.0, approved icon assets unchanged.
- QA: Four JS files parsed; 33 reproducible isolated assertions in `tests/broker-reconciliation.test.cjs`, run using connected-tool JS execution, covering overlapping/adjacent trades, distinct accounts/directions, source ID and cash conservation, initial/add quantities, replay markers, legacy unchecked 0DTE, non-0DTE safeguards, missing/cross-zero fills, manual grouping/reset, invalid partitions, later fills and stale links. Redacted reconstruction of actual reported case confirmed correct campaign count and clear affected journal suggestions; close competitors remain ambiguous by design. No private trading data committed. Local git/DNS unavailable; no actual authenticated browser UI, physical devices, local storage/cloud backup round trip or live data edit performed. Preview metadata READY for exact SHA, not an end-to-end browser test. Production alias independently checked; remains V27.9.
- Next: when user authorizes release, verify no additional branch work has appeared; reconcile all approved outstanding work, copy four permanent docs from this branch (not its Vercel guard), test UI with isolated data, verify preview, merge to main and verify production READY/alias. After update, refresh matches on affected day and save only confirmed links. Manual matching is required for genuinely ambiguous close entries; do not force by letters. No production trading records altered during development.

## Future change ledger (append entries; do not silently overwrite)
For each request: ID, user request/date, precise acceptance criteria, source conversation or commit, regression risks, state REQUESTED / IMPLEMENTED / COMMITTED / VERIFIED / APPROVED / RELEASED, branch, immutable SHA, pending version, preview/deployment ID, tests actually run, blockers, next action. Keep unapproved experiments out of the integrated release. Clearly distinguish pending functional changes from documentation and QA. If another chat commits while work is ongoing, re-read heads/docs before updating, preserve both sets of work and never force-push. Release only by explicit authorization.

## Exact next action for any future conversation
1. Read DEVELOPMENT_RULES.md, this ledger, CHANGELOG.md and APP_ARCHITECTURE.md on market-state-development-docs. Check main and actual Vercel domain alias/commit. If docs have since been integrated on main, reconcile newer docs branch entries, not old snapshots.
2. List current branches/heads and compare to live SHA; check pending and active feature refs, PRs and new commitments. Do not assume the 2026-12-11 snapshot is still current.
3. Questions/discussion: no code change. Explicit implementation: create or continue a non-production integrated feature branch from appropriate current head; carry approved pending work, inspect code, test, commit and hold.
4. When explicitly releasing, reconcile all authorized work and copy only the four Markdown docs into the release commit; do not merge the docs branch solely to carry its deployment guard. Verify production version, exact SHA and domain before marking released.

Limitations: local git network/DNS unavailable in this initialization; inspection and commits via connected GitHub tools. No app execution, database inspection, personal data retrieval, local device or functional regression tests; no credentials read. Historical release documentation reconstructed from source, deployment records and retrieved conversation excerpts, not exhaustive transcripts. No functional pending version assigned without a demonstrated approved outstanding change.


## V28.0 release candidate — authorized 2026-12-11
- Includes all approved Order Entry changes: Back to Top doubled (88px target, 68px icon), 0DTE Planned Entry and Planned Premium Entry on one row, futures-only underlying invalidation hidden for 0DTE, Stress Loss %, Max Loss USD, Lotto (100% and disabled; restores previous % when off), integer recommended quantity, editable override, planned stress loss and over-budget advisory, extra USD for next contract. Standard 100 multiplier, excludes fees/slippage; no assumed dollar budget, no orders placed, no Swing Desk integration.
- SPX/SPXW 0DTE uses NQ confluence; NQ futures and QQQ 0DTE use SPX. Preserve the original meaning of historical records. Today's records use compact letter, status, call/put or direction, and ticker with requested purple/grey/red/green colors.
- Reconciliation: historical and new full-day 0DTE imports use flat-start assumption, overlapping Topstep campaign grouping, whole-source merge/split with audit retention and replay markers; ambiguous matches remain manual. No database migration, private data edits or deletion.
- Tests: 33 broker assertions, 17 sizing/clone assertions, 5 record-heading fixture cases; six JS modules and three inline scripts parsed; versioned script URLs checked against SW. Local network DNS unavailable: no physical-device, browser interaction or authenticated sync/backup round trip performed. Application code HEAD 9c04e75595df1f80500dfd032896f40f40519849. Production confirmation recorded on canonical docs branch after rollout.

Release state is subject to actual deployment/alias verification; canonical docs branch holds final release status. Do not copy its branch-specific vercel.json guard into main.
