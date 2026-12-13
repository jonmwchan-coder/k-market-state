# Market State — production release history

## V30.2 — Level Workspace — December 13, 2026

**Production release authorized; exact functional candidate verified.** PR #40, candidate `79e6aa1f5bc2eab4e9aeb5517f4c556f87453c0b`, [CI 49162902565](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49162902565) SUCCESS: existing regression suite, paired Desk integration, actual Chromium including paste import, destination confirmation, counts, select all/deselect all, style overrides, prospective removal, history, AOIs, versioned editing and responsive checks. Level Workspace uses the approved category/list/editor layout. Preserve existing text/file import, historical ET effective time, grouped merge/replace and all existing category/ticker semantics. Individual style overrides are backward-compatible append-only style events; generated Replay projections remain managed by Replay. No trading, DB, auth, Desk or unrelated page redesign. V30.1 rollback baseline `1cd2c1081b9f9613e983f0cc1ea576c7d9902051` / `dpl_664qiuR1tZMyAaLHBWSMabKN79Pj`. No preview; physical devices outstanding. Production verification follows merge.

## V30.1 — persistent Precision Rail — December 13, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** V30.1 production https://k-market-state.vercel.app is READY `dpl_664qiuR1tZMyAaLHBWSMabKN79Pj`, main `1cd2c1081b9f9613e983f0cc1ea576c7d9902051` ([PR #39](https://github.com/jonmwchan-coder/k-market-state/pull/39)). Tested candidate `a4fa444d788fc33d17808df8e028d154ea90b397` ([CI 49160734830](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49160734830)) SUCCESS: 30/30 regression, zero new failures, linked return, planned stop, paired Desk and actual desktop/mobile Chromium; six viewport navigation, scroll access, overlay dismissal, wide dock persistence and full-width Replay drawer, prior Replay native snap checks. All four changed runtime/test/config files match tested candidate. Production domain alias confirmed; HTML and SW HTTP 200 and exact Git content. Build 7.479 seconds. Initial deployment-scoped error/fatal logs returned no matches; no external drains. No data/auth/schema/Desk changes; no preview. Physical devices outstanding. Rollback V30.0 `38c77ee7331c37b0cae477503cee68c263f8cfc5` / `dpl_HACtSJ1rJ4wEREJDovHdb1gfgC3W` preserves HTF compatibility. No outstanding changes in this release scope. Checkpoint on release branch to avoid redundant production deployment.

**Production rollout authorized; exact functional candidate verified.** PR #39, candidate `a4fa444d788fc33d17808df8e028d154ea90b397`, [CI 49160734830](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49160734830) SUCCESS: 30/30 regression with zero new failures, linked return, planned stop, paired Desk integration and Chromium desktop/mobile smoke. Persistent navigation across all normal tabs, overlay-only Replay drawer preserves chart width and native snap, wide expansion retained across normal tabs and restored after Replay. Only navigation/presentation and cache references changed; no data/schema/Desk/auth or trading logic changes. Rollback baseline V30.0 `38c77ee7331c37b0cae477503cee68c263f8cfc5` / `dpl_HACtSJ1rJ4wEREJDovHdb1gfgC3W`. Physical-device testing outstanding. Production verification passed as above.

## V30.0 — Precision Rail and directional HTF — December 13, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** V30.0 is live at https://k-market-state.vercel.app — READY deployment `dpl_HACtSJ1rJ4wEREJDovHdb1gfgC3W`, main `38c77ee7331c37b0cae477503cee68c263f8cfc5` ([PR #38](https://github.com/jonmwchan-coder/k-market-state/pull/38)). Tested candidate `320c4f358076f6aa301b1c44fc6c4b4db0f72315` ([CI 49158662812](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49158662812)) passed all checks. Seven runtime/test/config blobs match tested candidate; production alias confirmed, HTML/SW/review JS each HTTP 200 and exact Git content. Build 6.767 seconds. Initial deployment-scoped error/fatal log scan returned no matching logs; no external drains. No pending changes in this release scope. Physical iPad/Fold and actual trading verification outstanding. No preview or data/schema/auth/Desk mutation. Previous production rollback pin V29.2.11 `eb2fef5ed029dd5665e399a387fbfe844b0ae7ff` / `dpl_Ct4WGDV5w6dKA6RWqHMcaTRRPTDd`; prefer layout-only rollback retaining new HTF values after use. Checkpoint on release branch to avoid redundant production build.

**Production release authorized; exact functional candidate verified.** PR #38; candidate `320c4f358076f6aa301b1c44fc6c4b4db0f72315`, [CI 49158662812](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49158662812) success. 30/30 regression, 17/17 linked return, 4/4 planned stop, 5/5 paired, desktop/mobile Chromium smoke. Production verification passed as above. Matte-purple Market State decision matrix, collapsible navigation, normal-case summary, HTF Trend/Transition/Range, original pressure slider. Other tab layout and Replay unchanged; retrospective validator preserves new and historical HTF values. No data/schema/auth/Desk change. Version/cache updated. Previous rollback pin V29.2.11 `eb2fef5ed029dd5665e399a387fbfe844b0ae7ff` / `dpl_Ct4WGDV5w6dKA6RWqHMcaTRRPTDd`; after recording new HTF states, prefer layout-only rollback retaining state compatibility. No preview. Physical-device testing outstanding.

## V29.2.11 — restore mobile Replay proximity snapping — December 12, 2026

**Verified production release:** READY `dpl_Ct4WGDV5w6dKA6RWqHMcaTRRPTDd` at main `eb2fef5ed029dd5665e399a387fbfe844b0ae7ff`. Prior release checkpoint `269d98024380e9aa48eb394e4293ee9d9c25bd32` records successful Actions 49041385289 (30/30 regression, 17/17 linked, 4/4 planned stop, 5/5 paired and browser smoke). Alias reconfirmed December 13, 2026. V30.0 subsequently deployed; see above.

**Production release authorized; final CI required.** Candidate `5ebd457024274bf6c1bda6ca8c93c791cd712f25` Actions 49040551320 verified mobile native snap, visible top/bottom controls, navigation/data reachability at 834×1194, 1194×834, 768×1024 and 390×844; regression/paired tests passed. Browser job failed at desktop pointer detection (headless reports pointer:none); preceding run 49040464092 failed CSSOM default serialization (`y` equivalent to `y proximity`). Both harness issues corrected without weakening mobile scroll assertions; explicitly test pointer:none fallback and apply identical production fine-pointer rule in isolated browser DOM when no mouse available; CI also compares complete Trade Lab code outside the mobile-only CSS insertion byte-for-byte with live baseline. Release synchronizes title, SW key/registration and changed trade-lab.js URL, leaves unchanged assets pinned. Physical devices not tested. Rollback V29.2.10 `f603b380da31de4856472311b530003863406405` / `dpl_EnFB49nAiXim4AX1GPZRFt65hrJW`.

- Restore original touch-only native vertical proximity snap anchors from V12/V25.8; preserve desktop V26.6 behavior and chart gestures. No data or backend changes.

## V29.2.10 — compact market-state summary and 65m HTF — December 12, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** Production [Market State V29.2.10](https://k-market-state.vercel.app) is READY `dpl_EnFB49nAiXim4AX1GPZRFt65hrJW`, main `f603b380da31de4856472311b530003863406405` ([PR #36](https://github.com/jonmwchan-coder/k-market-state/pull/36)). Exact tested candidate `40f378cf539725f0ad1eeb17ec5161d7b400fc3f`, [Actions 49039568725](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49039568725) SUCCESS: 30/30 regression vs 30/30 baseline, zero new failures, 17/17 linked return, 4/4 planned-stop, 5/5 paired integration, actual Chromium six-width summary and full desktop/mobile integration smoke. Market state storage/action/timer code unchanged. Production HTML and SW match exact tested Git blobs and return HTTP 200; actual alias points to intended READY build (6.893 s). Immediate production error/fatal log scan returned no matching logs; no external drains. No Desk/backend/database or production record changes; prior backups retained. No preview build. Physical iPad/Fold and authenticated real execution not tested. No pending item in this release scope. Rollback V29.2.9 `a644aa9598bc8787cd00147a413a3e0f12a49ad9` / `dpl_2TtxYerVaey5A6Xt5gx7WZDaEUyx` (code only, preserve newer data). Checkpoint on release branch to avoid redundant production build.

**Production release authorized.** Integrated state summary candidate `6762bae63855eabca61e2aec6516d447ff1e2ef9` [Actions 49038710792](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49038710792) SUCCESS: 30/30 baseline and candidate, 17/17 linked, 4/4 planned-stop, 5/5 paired, desktop/mobile Chromium including all six widths and synthetic fixed lock/reset checks. Final release adds 65m to HTF Trend control heading and summary label, with stored HTF values/keys unchanged. The browser title and service-worker cache/registration advance to V29.2.10; unchanged JS assets retain their existing versioned URLs. Final candidate CI required before merge. Previous production rollback pin V29.2.9 `a644aa9598bc8787cd00147a413a3e0f12a49ad9` / `dpl_2TtxYerVaey5A6Xt5gx7WZDaEUyx`. No data, backend, Desk or manual preview changes.

- Single full-width color-coded named summary (five across on larger screens; 3+2 on narrow phones), removing duplicate prose. Green bullish/up/long, red bearish/down/short, grey neutral/transition/range/rotational. Pressure included. HTF header says 65m HTF and panel says 65m HTF Trend. CHOP/NO TRADE immediately right of Reset on the existing READY/edit/lock row. No changes to calculations, fixed timers, snapshot values, trading records, or data storage.

## V29.2.9 — entry polish and linked archive — December 12, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** V29.2.9 live at https://k-market-state.vercel.app — READY deployment `dpl_2TtxYerVaey5A6Xt5gx7WZDaEUyx`, main `a644aa9598bc8787cd00147a413a3e0f12a49ad9` ([PR #35](https://github.com/jonmwchan-coder/k-market-state/pull/35)). Exact release candidate `6e5cb7e3f5dce3bf61791b3a827adb36dc0e35f3`, [Actions 49037710057](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49037710057) SUCCESS: 30/30 regression, 17/17 linked return, 4/4 planned-stop, 5/5 paired integration, actual desktop/mobile Chromium. Six release runtime file blobs match tested candidate; actual domain alias points to intended commit, HTML, service worker and four changed JS assets HTTP 200 and exact Git text. Build 11.306 seconds. Runtime log/error scan blocked by Vercel 403; no CLI installed in available environment; no external drains configured. No production trading data, database/schema or Desk changes. Prior backups retained. Physical iPad/Fold and authenticated actual executions not tested. Both archive and entry-polish scopes released; no pending items in these scopes. Rollback pin V29.2.8 `c17aa91deb4244344c10024e7095573aeb2c6ad2` / `dpl_jTLJCsUUJrXar94RUAqMx2g6QLQs` (code rollback only, never replace newer trading data). This checkpoint is on release branch to avoid another production build.

**Production release authorized; integrated candidate passed functional QA.** Branch `v29-2-10-entry-polish` (internal branch number does not imply a separate release). Exact functional/test tree `00c5cf69317797cddad3a40aba45bd075dd83f9b`, [Actions 49036817699](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49036817699) SUCCESS: 30/30 regression versus 28/28 baseline, 17/17 linked return, 4/4 planned-stop, 5/5 paired integration, extended desktop/mobile Chromium including actual archive/restore default-letter updates and neutral grey computed loss styling. No new failures. Supersedes both entry-polish and linked-archive holds below. Release candidate updates title, cache key and four changed asset URLs and matching browser assertion; rerun CI before merging.

- QQQ chart-level inputs use five NQ integer digits and quarter ticks; SPX remains four. Actual contract strike/premium and chart memory/confluence semantics unchanged. Stress calculations retain their numeric behavior: neutral-grey read-only planned stress amount and Stress Loss %, actual-fill planned loss above bold stress with live before-fee USD estimate; invalid fills show no estimate.
- Normal A–Z preset counts active executed ET-date journal records, moving backward on archive and forward on restore; excludes missed/unfilled/cancelled and broker-only records. Preserve explicit labels, historical trade identities, frozen plan snapshots, manual choices, clone collision-safe labeling and reconciled execution protection.
- Linked archive offers Archive & undo Desk submission and Cancel; only archive after exact acknowledged eligible Desk return. Returned entries offer journal archive without a second undo. Unknown/offline, closed, stale, broker-protected or rejected returns fail closed. Existing broker-linked historical journal-only visibility archive remains safe and unchanged.
- Live rollback pin: V29.2.8 `c17aa91deb4244344c10024e7095573aeb2c6ad2` / `dpl_jTLJCsUUJrXar94RUAqMx2g6QLQs`. Desk v3.59.1 READY `dc203e2cbc122112d069519f9be113f2fc4d95d7` / `dpl_Grv9LJJewrU8jhmbfTubwiWrKtq5`; ten linked bridge/return/correction/risk module blobs match previously tested paired candidate `531a7a93ac433a8c58ae315ff82d0a9c792181c2`. No Desk or backend deployment, schema or data mutation. Existing backups retained. No manual preview (quota preference). Physical iPad/Fold and authenticated real executions untested. Final live verification checkpoint to be recorded on release branch after deployment, avoiding redundant production builds.

## V29.2.8 — independent planned loss and calculated stress — December 12, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** Production V29.2.8 is READY at [Market State](https://k-market-state.vercel.app), deployment `dpl_jTLJCsUUJrXar94RUAqMx2g6QLQs`, main `c17aa91deb4244344c10024e7095573aeb2c6ad2` ([PR #34](https://github.com/jonmwchan-coder/k-market-state/pull/34)). Merge tree exactly matches reviewed release head; changes since CI-tested functional tree are documentation only. Production domain resolves to that deployment; HTML, SW, and all six changed versioned JS assets returned HTTP 200 and exact Git contents. Build 6.359 seconds. Immediate error/fatal runtime scan returned no logs; no external log drains configured. CI 49015001734 SUCCESS (28/28 regression, 17/17 linked-return, 4/4 targeted, 5/5 paired, desktop/mobile Chromium). No remaining pending change in this release scope. Desk unchanged, no production record mutation, no schema/backend change, no preview, no new backup; prior backups retained. Physical iPad/Fold and authenticated real execution untested. Rollback V29.2.7 deployment `dpl_G74jdLc8Sw4o7iUotiCYPGe68npU`, main `e9164a4188716eb2835d8c75b2d8825b1e06b6e1`; roll back code without overwriting newer trading data. This verification checkpoint is committed on the release branch, not pushed to main, to conserve deployments.

**Pre-release QA evidence.** Exact tested functional tree at `e2f1c39e3dea197c2899716f1f6d8e6e2855955a`; [Actions 49015001734](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49015001734) SUCCESS: 28/28 regression vs 24/24 baseline, 17/17 linked-return, 4/4 targeted, 5/5 paired integration, desktop/mobile Chromium. Documentation-only changes since that candidate. Production verification is recorded above.

- Planned Loss % and Stress Loss Multiple use existing scrolling wheels; multiple defaults to 2× (range 1–9.99×). Computed read-only stress is capped at 100%, with Lotto preserving its existing full premium stress behavior. Max Loss USD remains the independent sizing ceiling.
- Explicit planned stop and calculated stress transmit separately through the existing Desk contract. Drafts, clones, journal, correction and return/resubmit retain values and protections; legacy records keep original assumptions. No historical inference or backfill. Actual-fill confirmation shows planned loss USD based on actual fills.
- Desk v3.59 remains READY at `9892f48f652090aa78add0c2585c2c2e054caacf` / `dpl_A3bysiPCcwFAUJSX5jA5938yeZpr`; direct Git tree comparison confirmed its only difference from the paired tested candidate is PENDING_CHANGES.md. No Desk/backend/database deployment, migration, or production record mutation. Existing backups retained; no new backup needed for this frontend-only change. Physical iPad/Fold and signed-in real execution not tested.
- Previous production rollback pin: V29.2.7 `e9164a4188716eb2835d8c75b2d8825b1e06b6e1` / `dpl_G74jdLc8Sw4o7iUotiCYPGe68npU`. No manual preview. Preserve unrelated outstanding work.

## V29.2.7 — coordinated risk refresh and confirmation layout — December 12, 2026

User authorized production release. Exact tested Market candidate `01e571b52602f30fc924adf4bc25584eeb1c1658`, Actions 49009635039 SUCCESS (24/24 regression, 17/17 linked, 4/4 paired, Chromium desktop/mobile). Desk v3.59 already READY at `9892f48f652090aa78add0c2585c2c2e054caacf` / `dpl_A3bysiPCcwFAUJSX5jA5938yeZpr`; differs from paired tested candidate only in pending documentation. Edge v5 ACTIVE, all 17 files exactly match reviewed Desk candidate. No further Desk or backend deployment necessary. No database/schema changes in this release. Market rollback pin `86cc601e3965bda984a163f887178ccd7e8f2568` / `dpl_Ayi5o3kpKJy8yGvpWwWSjq9sBWMv`. Final live verification checkpoint will be recorded on the release branch to avoid extra deployments.

- Fresh daily cap and remaining risk from same Desk projection; next-session preview outside market hours, immediate lifecycle and mutation refresh, single-flight deduplication, visible-only adaptive polling, revision-aware receipts. Preserve frozen session, advisory sizing and execution protections.
- Full-width confirmation/error rows, seamless slider, static Stress Loss N%, existing green success and one-second fade. Updated PWA assets. No preview.

## V29.2.6 — single-swipe Swing Desk submission — December 12, 2026

**Release authorized; functional candidate verified.** Exact tested code `3ca603fcc09bd254e01b59dd3ca3a1004c529848`; [Actions 49004102723](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49004102723) passed 19/19 regression, 12/12 linked-trade, 4/4 paired integration and desktop/mobile Chromium, zero new failures. This release includes only the confirmation UX. Production readiness and actual domain verification are recorded in the [release checkpoint](https://github.com/jonmwchan-coder/k-market-state/blob/v29-2-6-single-swipe/PENDING_CHANGES.md); no separate preview created or required. Prior live rollback pin `6b822a542e670dfb9c83f2f28ff948e2be84ad0e` / `dpl_FG1t1e8KsdjTzEfiSQGjrYjwFUGf` (V29.2.5). No production records changed, no migration, no new DB backup; preserve existing backups and newer data on rollback. Physical iPad/Fold and real authenticated trade tests remain outstanding.

- Mobile: one full-width “Slide to Send to Swing Desk” control directly submits validated actual fills once. Complete success changes the whole row to green with centered “Actual Execution confirmed” and one adjacent check; hold 700 ms then fade 300 ms and close at one second. X/outside/Escape dismiss immediately. Reduced motion supported. Failed/partial/canceled swipes do not submit or show false success. Desktop retains checkbox and submit. All receipt, duplicate, account and execution protections retained.
- HTML title, changed risk-view asset and PWA service-worker cache coordinated. No backend, risk calculation, storage or schema changes. Local confirmation is not Desk receipt acceptance.

## Verified coordinated production release — December 12, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** Supersedes earlier V29.2.5/v3.57 pending/hold descriptions; all authorized UX changes in this scope are live.

| Application | Functional main commit | Production deployment |
| --- | --- | --- |
| Market State V29.2.5 | `e0c2b37bb161d23623898a4f8ecc14eea6bcd2dc` (PR #32) | READY `dpl_CkUFeQPRY9yAJgn5cMYPZUgx3Jrv` — https://k-market-state.vercel.app |
| Swing Risk Desk v3.57 | `5560d7b211d439e0f70ab1428a70d0b2ca471378` (PR #46) | READY `dpl_9Ty9vtmXbgQoTEbgCQa1BxgVD44q` — https://swing-risk-desk-vercel-v11.vercel.app |

- Market: explicit Anticipatory 2B defaults Entry basis to Anticipatory entry; Confirmed 2B defaults to Qualified retest and retains existing Leg reversal thesis. Manual override remains possible. Legacy 2B, deselect/manual override, direction changes, historical loading and immutable records preserved; no automatic inference of verified triggers.
- Single centered QTY wheel, default three integer digits (larger existing quantities retained), outside dismissal saves; extra-next-contract USD beside quantity; red read-only stress USD; centered CAD overage is advisory only with existing fee/FX/reserve and binding daily/per-trade limit. Locked/unverified stays nonnumeric. Auto reset and sizing-edit rules unchanged. Mobile swipe fills purple while dragging and springs back on release; complete swipe confirms/enables explicit submit; incomplete or canceled swipe does not. Editing execution details resets confirmation; desktop checkbox retained; no forced keyboard.
- Immediate risk fetch on 0DTE/account/Order Entry entry and Cloud authentication-ready, fresh Desk-reported amount displayed during receipt verification as explicitly unverified, not spendable. Retain owner/account scope, stale/offline/unknown protections and advisory-only calculation. Accepted/closed record shows disabled Submitted to Swing Desk; returned receipt enables Resubmit. Acknowledged returned record allows Archive returned journal, no second risk release. Active eligible record may archive + undo; protected or unavailable record is journal-only, Desk unchanged. Recheck receipts before submitting/archiving; preserve broker verification and legacy recovery restrictions.
- Desk: capacity donut mint below 60%, yellow 60–100% inclusive, red above 100% or true zero-capacity overrun; financial calculation and open/loss track unchanged. Sticky receipt confirmation dismisses after three seconds with per-owner deduplication; rounded planned-loss display only. Themed linked Undo confirms and rechecks current portfolio/exact position fingerprint before original applyIntradayHistory/save/rollback; cancel or stale selection cannot change accounting.
- QA: Market Actions 49001230954 (19/19 regression, 12/12 linked-trade, 4/4 paired integration, desktop/mobile Chromium); Desk 49000516503 (33/33 integration, 346/364 broad suite vs 342/360 baseline, same 18 pre-existing failures, zero new; desktop/mobile Chromium). Both domains matched intended merge commits and READY; HTML, service workers and all nine changed JS/CSS assets returned HTTP 200 and byte-for-byte Git matches. Immediate production error/fatal scans returned no entries.
- No schema/backend or production record mutation; financial math unchanged. Prior backups retained, no new database backup taken for frontend-only release. Physical iPad/Fold and authenticated real trades not tested; verify during normal use. Roll back frontend code without replacing current data.

## Outstanding separate work — not released

- Provisional manual exit / two-way reconciliation remains design-only. Desk owns exit accounting; match provisional exits to broker evidence without duplicates; protect partial exits, losses, lockouts, conflicts, and audit lineage. No permission to weaken verified execution or history protections.
- Separate Desk regression-audit branch remains unmerged pending separate approval; 18 baseline failures remain. No other authorized pending changes identified within this release scope.

Functional rollback commit for this repository: `f82514ddd922ed69b328c4d479f5994d66e9e558`. Documentation-only follow-up may change deployment SHA without public version change.

## Verified production release — V29.2.4 — December 12, 2026

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** All approved V29.2.4 quantity changes are released; no remaining pending items in this scope. The internal branch name `v29-2-5-auto-quantity-recalc` is not a released version.

Production: https://k-market-state.vercel.app — READY deployment `dpl_EVPALYFW94J1FakCr4VGXdRofenB`, functional main commit `d1f90fc0f1d80ea16c102b9dd5ed3d5ca17d0907` (PR #30). Exact tested candidate `8b8d46062d0ff39243eb90e298c4960153d65645`, READY preview `dpl_HTjALZ1Ujxfw3BwwDyB5WdVWBXXL`; merge comparison has zero changed files. Previous live rollback pin `ec00364382a6518e3f3ddaa36a2be07ac9b29183` / `dpl_5Yv2FVedVDC3iJ7WLZtNAofgF8VL` (V29.2.3). Public title, domain alias, HTML, service worker and seven versioned scripts returned HTTP 200 and exact released Git content. Immediate production error/fatal log scan returned no entries. Documentation-only follow-up may change the deployment SHA without a version change.

- One editable 0DTE QTY field: calculation is authoritative for new/unsubmitted plans until explicitly manually overridden. Genuine edits to premium, USD maximum loss, stress percentage or Lotto mode reset the override before draft capture and submission. Same numeric value, unrelated edits, Swing Desk polling and draft reload preserve an intentional override; Auto restores live calculation. Existing recorded trade edits preserve explicit quantities and historical facts. Extra-next-contract USD is based on the local recommendation.
- Swing Desk risk budget is advisory only in Market State; never clamp quantity, defaults or actual-fill recording. Preserve explicit actual-fill confirmation, account separation, identity, reconciliation, return protections, Desk fee/FX/rounding/risk math and Desk's own lockout rules. Desk v3.56 live commit `376c2d8c54f092a2bd6af866d473e4045cd6e623` matches paired test target. No backend/schema/storage changes or production trade mutation; no new database backup taken for this frontend-only release; prior verified backups retained.
- Final CI run `48960445648`: 18/18 regression, 11/11 linked-trade, 4/4 paired integration, desktop/mobile Chromium passed. Physical iPad/Fold and authenticated real-trade execution remain untested. Do not clear browser storage; rollback code without replacing newer trading data.

## Latest verified release — V29.2.3 — December 12, 2026
**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** This supersedes all older pending/hold descriptions for Max Loss memory, returned-trade resubmission and planned risk conversion. No approved outstanding item in this scope.

Market State V29.2.3: functional main commit `7d342bb874978a5a857618d94f9b45af508bbc2d` (PR #28), production READY `dpl_H9ShhREYv5Pb98bmWKRCPnWSo13B`, https://k-market-state.vercel.app. Exact final candidate `770b4010bcd96d984eb688c7167ed231a22590c4`, preview READY `dpl_YRaxd6MMsxRJduusqRPYo6dv7KzU`; merge tree identical. Production alias/title verified; six changed assets/service worker returned 200 and exact Git content. Immediate error/fatal log scan empty. Docs-only merge may update deployment commit without a public version change.

- Max Loss USD remembers its explicit owner/account-specific value on new forms, submit/clear/reopen and manually recorded past fills; historical edits, clones, imports and restored drafts stay isolated. Explicit blank wins; Stress Risk % unchanged.
- After durable edits to a returned linked record, retrieve current Desk receipt and offer actual-fill confirmation directly. Not now retains the journal edit. Explicit confirmation restores or creates a revision using the existing safe bridge; no automatic submission on save, archived/broker-protected or stale/conflicting records. Preserve account, original execution session and history.
- Entered Max Loss USD maps to planned risk percentage = USD / confirmed gross premium (actual price × contracts × 100) × 100, capped at 100%; absent USD is unset, legacy correction without field preserves prior percentage. Existing fee-inclusive Desk scenario estimates, stress reserves, strict caps, account separation and broker protections unchanged. Actual confirmation previews the conversion. No database/schema or Edge changes; Desk remains v3.56 at `376c2d8c54f092a2bd6af866d473e4045cd6e623`, bridge enabled.
- Final CI 48958220519: 18/18 Market regression, 11/11 linked-return, 3/3 paired, Chromium desktop/mobile passed; zero new failures. No authenticated real trade mutation or physical iPad/Fold test performed.
- Fresh private exact-match recovery copies in both projects `release_backup_20261212_v2923`: Market 3845 events, 793 candle chunks, 11 Drive runs; Desk seven snapshot/bridge tables (including four receipts). These are in-database recovery copies, not independent offsite exports; previous independent backups retained. Previous rollback pin Market `b9185cd35b77fdf882b95bae70e4a6af4a78c764` / `dpl_8fso8xvaPmJVADmuAERy6QdWQCdJ`. No existing record modified by release; no automatic backfill. Roll back code without overwriting newer trading data; never clear browser storage.

## Latest verified release — V29.2.2 — December 12, 2026
**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** This checkpoint supersedes older pending/hold descriptions of the USD plan, risk-status and past-trade submission fixes. No approved pending changes remain in that scope.

Market State V29.2.2: functional main commit `c8379d8b2930ae03f065c29f0b5a1e8e313103ce` (PR #26), production READY `dpl_CcWmWRHKhqrr7nrwXEPM8aTHoxpG`, https://k-market-state.vercel.app. Reviewed candidate `daf46edeb02e16bd40539f70c7aac35db979d41f`; merge tree identical. Preview READY `dpl_5mVF1w8NT9fqYZaFaJrDBBoLG1VM`. Live alias and title verified, five production assets/service worker matched source byte-for-byte, error/fatal log scan empty. Docs-only follow-up may deploy the same functional version.

- Retrospective manually reported 0DTE actual fills now follow normal confirmed-entry bridge, preserving selected ET execution date/time and same-day expiry. Broker-linked imports are not forwarded as duplicate entries. Actual premium/qty/contract confirmation remains required; exit-time note alone is not an exit fill. Existing historical-session review and duplicate checks remain. No automatic backfill of previously saved past journals. Current-day retrospective planning retains live Desk caps. Remove redundant Market State shortcut; navigation Order Entry tab remains.
- Independent USD recommendation (2.30 premium, 50% stress, $900 max -> 7 contracts, $805 stress, +$20 for eight, before fees); Desk permitted/auto qty separately constrained by CAD capacity, fees, FX and locks. Amber blocked risk vs genuine red exhausted state. Local save distinguished from Desk acknowledgement.
- Swing Risk Desk remains **v3.56**, main `376c2d8c54f092a2bd6af866d473e4045cd6e623`, existing deployed backend unchanged; bridge enabled and unresolved receipts were zero before release. No schema migration or backend redeployment.
- CI 48955792793: 18/18 Market regression, 11/11 linked-return tests, 3/3 paired (live and delayed actual fill with idempotence/return), Chromium desktop/mobile including actual retrospective capture and saved entry timestamp. No new failures. Physical iPad/Fold and signed-in real trade mutation not performed.
- Fresh private exact-match recovery schema `release_backup_20261212_v2922` in both projects: Market 3810 events, 793 candle chunks, 11 Drive runs; Desk seven snapshot/bridge tables, including three receipts. Prior independent backups retained; fresh copies are in-database recovery, not offsite exports. Prior Market rollback pin `66b91b90dc010a0b1db0ca6dc21c50e9c34f0fbc` / `dpl_8ABXrGcZTkKc7meTxG25eYq1KS75`. Do not overwrite newer trading data on rollback. No production test trade or existing trade mutation performed.

## Latest verified release — December 12, 2026 (America/Toronto)

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** This checkpoint supersedes all older live/pending/blocked descriptions for the coordinated undo/Order Entry/Journal/Replay scope. No deployment hold or approved pending item from that scope remains.

| App | Functional main commit | Production deployment |
| --- | --- | --- |
| Market State **V29.2.1** | `7b3238cfe29c77189c38592ad16faa3c98517cea` (PR #24) | READY `dpl_DG6v2x3eZUyDdXFsHosNnzRQMhbZ`, https://k-market-state.vercel.app |
| Swing Risk Desk **v3.56** | `1d88cbbfecc34ae92cc2b9d1c00993de8b65f6a6` (PR #44) | READY `dpl_7ZXamRcQtfvX7FhhLJqmiHokCdgC`, https://swing-risk-desk-vercel-v11.vercel.app |

Both production aliases matched intended commits, HTTP 200 and correct version titles; six changed production assets/service workers matched Git source byte-for-byte. Final preview READY for exact reviewed candidates; merge trees identical to candidates. Immediate error/fatal runtime logs empty. Docs-only follow-up can change the deployed commit without a public version bump.

- Market: stay in Order Entry after save, smooth scroll, remember live instrument per owner, prefer latest saved journal strike over old provisional receipt (verified broker evidence still wins); zero risk red donut with centered risk exceeded warning; hide redundant synchronizing copy while preserving unavailable/review protections.
- Past-trade date/time and current-state override share one modal, save on Done/backdrop/Escape, no No Trade selector or separate past-state phase; retain historical provenance and live state/timers. Journal Notes directly archive historical records, dedicated entry/exit row and Replay/Edit/Archive; broker-linked archive is journal-only, with a three-second delayed confirmation. Raw imported broker executions stay available. Replay layout fits viewport; each host resizes on rotation/resize/tab restoration, preserving zoom behavior.
- Desk: visible-browser revision-only poll every four seconds; pull/merge only when revision changes or local dirty state warrants. Explicit legacy return acknowledgement repairs an exact eligible missing marker without altering fill history; archived journals may explicitly undo eligible erroneous provisional submissions. Old unmarked undo and stale merges cannot silently release risk. Real broker fills/exits and risk math preserved.

Backend migration `risk_bridge_v356_legacy_undo_recovery` applied; Edge `risk-bridge` ACTIVE version 4, all 16 files checked; RPC service_role only, anon/authenticated denied. Bridge enabled and one account mapping retained. Isolated SQL fixture passed (stale receipt, verified fill, exit, duplicate lineage, broker collision and other unresolved cases rejected; valid recovery preserves execution, and fixture rolled back). Desk source snapshot and all 3 receipts exact to pre-upgrade backup; Market's 3,773 pre-upgrade events and 793 candle chunks all preserved. No production test trade or historical record edited by release.

QA: Market CI 48953103459 (18/18 regression, 11/11 linked-return, 2/2 paired, Chromium desktop/mobile including historical archive and tablet viewport). Desk CI 48951782059 (33/33 integration, 342/360 broad suite vs 341/359 prior baseline: same 18 pre-existing failures, zero new; PR general test reports those same 18). No physical iPad/Fold or authenticated end-to-end real trade mutation performed. Browser chart geometry was simulated in Chromium; verify physical iPad rotation and chart behavior in normal use.

Recovery: private fresh database recovery schema `release_backup_20261212_v356` in each project, source/backup exact-match manifest; Desk 7 copied tables, prior 16 Edge source files and prior guard definition; Market 3 copied tables. These are in-database recovery copies, not fresh independent offsite exports. Previous independent release backups retained. Previous frontend rollback pins: Market `8a0f703a0b3f88c83062cf591e7c2544fca2ea3a` / `dpl_EeMkYC18X5tst8m62U8srcxrmZ1b`; Desk `dd902e1b1ae51ba5bda1648227c873f3042a6e08` / `dpl_DSct62nTSUNz6XMvz459uUcGGGRs`. Roll back code/backend without replacing newer trading data. Do not clear browser storage.

Remaining operational check: previously archived 3900C Trade A was already returned before upgrade. The historical 6988C receipt lacking a return marker still requires explicit user confirmation of erroneous entry in the archived journal's Review / undo Desk submission action; never auto-release or edit real trade history. No new development authorization implied; ordinary future work remains commit-and-hold.

## V29.2 — RELEASED December 12, 2026 (America/Toronto)

**Verified functional release at that time:** main `fe5b804757a2fceafefb826dace4a3d31d5d81b4` (PR #22), READY production `dpl_5HAw4xhSJPJSrNTAKEDqV3j1RH8b`. https://k-market-state.vercel.app independently resolves to that deployment and returns HTTP 200/title **Market State — V29.2**. Coordinated Desk release: **v3.55**, main `efd6d4001f89a153ca2e93ca9165c40c0a0ae656`, `dpl_GjU7noqgKLgSLbWYusQFDCYEwu2i`.

Released explicit erroneous-entry return versus visibility-only journal archive, preserved source identity/notes/revisions, acknowledgement before reservation release, restore without implicit resubmit, compact linked UI and Max Loss USD outside-dismissal behavior. Existing risk formulas and unrelated trading workflows are unchanged.

Rollback: Market V29.1 `985ef3dbec50e8a970809933c035c2cc046d0b0a` / `dpl_D7MP92GxmzKLeLnAb1bayGwidoEq`; Desk v3.54 `20bffb424cc2702085067fff82a0b93654ba02d3` / `dpl_FZ4y2Tvq6sKof7wHBbyZVqyfxHUM`. Team `team_pQb5TK6PkjZb7A0kIstp4xHQ`, Market project **`prj_R6RXot1LrvTZwkNeoVXOyhbxWtOY`**.

### Coordinated backend, safety and QA

Applied migration `risk_bridge_v355_safe_return_execution_protection`; Desk Edge `risk-bridge` ACTIVE v3, all 16 deployed files byte-identical to reviewed candidate, SQL function source hashes matching and return RPC service-role-only. Bridge restored to original enabled state after verification. Protected Desk rows/revisions unchanged; all prior Market events/candles preserved, with one additive app-open baseline event. No fake production trades or destructive migration.

Independent private cloud archives passed read-back/SHA-256 verification; browser full-backup downloads completed for both Desk tabs/current Market and a verified Market checkpoint. Browser download bytes were not host-read/checksummed because their path was not exposed. Prior deployment, Edge and SQL recovery assets remain preserved. Roll back code first and reconcile later trading activity before any data restore.

Final CI: Desk candidate `81c69ae`, run 48949559536; Market `435e26ba`, run 48949578688, both successful including regression/integration and desktop/mobile Chromium. Desk integration 33/33, paired 2/2, Market 15/15; Desk general 341/359 versus previous 318/336, same 18 pre-existing failures, zero new failures. Full-constraint SQL fixtures PASS with transaction rollback/no residual schema. Physical iPad/Galaxy Fold PWA testing remains unperformed. Final signed-in production browser smoke confirmed both release titles, Desk Cloud saved/dashboard, Market Cloud synced with preserved journal/candle/draft counts and retained checkpoint, read-only Settings/Order Entry navigation, and empty browser console error logs in both apps. No draft/trade fields changed and no return was tested on a real record. Post-release production assets: Market 19/19 and Desk 23/23 URLs returned HTTP 200 and matched the exact released Git blob hashes; all referenced scripts are covered by their matching service-worker precache. Both HTML and service workers require revalidation. Production runtime scans from 2026-12-12 07:59 UTC returned zero error clusters and zero error/fatal logs for both projects. These are immediate post-release observations, not a guarantee about future activity. PENDING_CHANGES.md holds detailed boundaries.

These IDs identify the functional release. Later docs-only commits/deployments do not require a public version bump or imply another functional release.

## Previous production receipt — V29.1

Verified December 12, 2026 (America/Toronto): https://k-market-state.vercel.app returns HTTP 200 with title **Market State — V29.1**; its alias points to READY production deployment `dpl_D7MP92GxmzKLeLnAb1bayGwidoEq`, Git `985ef3dbec50e8a970809933c035c2cc046d0b0a` on `main` (merged PR #21). This supersedes the V27.9 initialization status below.

V29.1 includes linked execution corrections and compact 0DTE Order Entry. Market State retains its source trade/journal identity and appends amendments; Desk owns provisional execution corrections and risk. Earlier V28.x/V29 integration and Order Entry work incorporated in this production ancestry is not still pending merely because an old checkpoint says so.

**Historical pre-release verification, now released above:** V29.2 on `v29-2-safe-return-ui`, candidate `e82b109603838f305e19b13d119d108082d3c115`; final preview `dpl_FaPSzQ2xPBdV7YjRyPd1mkK2mfhV` is READY and returns V29.2. Coordinated partner: Desk v3.55. Its pre-release state is superseded by the V29.2 production receipt above.

Vercel target: team `team_pQb5TK6PkjZb7A0kIstp4xHQ`, project `prj_R6RXot1LrvTZwkNeoVXOyhbxWtOY` (including `bx`). This previous production remains the retained rollback pin.

## Historical production audit and earlier candidate notes

Baseline audit: 2026-12-11 (America/Toronto). Canonical repo: jonmwchan-coder/k-market-state. Production branch: main. Production URL: https://k-market-state.vercel.app.

## Historical V27.9 production (verified at the initialization audit)
- Version: **V27.9** (index.html title; manifest and service-worker generation 27-9).
- Commit: a13162aa927738e5a5025eb2c96639ed0f05b1b9.
- Vercel team: bboypkj-2917s-projects; project: k-market-state (prj_R6RXot1LrvTZwkNeoVXOyhbxWtOY).
- Deployment: dpl_Cxk73T8ctgdp87Hjys5Pbxfa31m7; READY, production, Git ref main; created 2026-12-11 20:08 UTC / 15:08 ET. Vercel alias lookup independently confirms k-market-state.vercel.app points at this deployment. Main matched this SHA at audit.
- V27.9: floating purple scroll-to-top arrow on Order Entry, all Journal sections, Settings; approved two-tone teal mountain-only icon on dark navy, extracted from approved V7 splash end frame, including versioned touch/PWA/maskable/favicon assets. V27.8 features remain. Cache market-state-trade-lab-27-9-mountain.
- Legacy V27.9_PENDING.md and commit title say pending, but this release is already live. This document supersedes that status; keep the historical file intact.
- Physical-device icon refresh and scroll-to-top remain unverified. No authenticated trading-data smoke test was performed by this initialization.

## Verified release records
Dates/times below are deployment creation UTC, not necessarily authorization, completion or historical alias assignment times. Each row has a Vercel READY production record returned in the 2026-12-11 audit; code descriptions are from GitHub commit messages, source, existing docs and recovered conversations. These are release milestones, not a guarantee every build was physically tested. Multiple records can correspond to a version. Draft/pending in an old commit message does not override production evidence.

| UTC | Version / milestone | Commit (prefix) | Changes |
| --- | --- | --- | --- |
| Dec 11 20:08 | V27.9 | a13162aa9277 | Mountain icon, scroll-to-top |
| Dec 11 19:41 | V27.8 | ef29d5d17b51 | Combined startup and Order Entry: recent tickers, compact trade label, planned option premium, stressed stop percentage; preserve underlying-point invalidation |
| Dec 11 18:54 | V27.7 | d05797fe19a6 | Approved V7 silent MP4 opening; bounded fallback, skip, final hold and transition |
| Dec 11 16:57 | V27.6 | 4f7736b98679 | Individual timestamped trade narration; append-only timeline, legacy preservation, dictation recovery, unified submit; editable clone preview, new identity, sticky confirmation and recoverable cancel |
| Dec 11 03:14 | V27.5 | b697faa3f475 | Simpler past-trade capture; AM/PM date/time with seconds; explicit default click-time vs custom/confirmed state provenance |
| Dec 11 01:11 | V27.4 | 68dc546e7fd2 | 12-hour reference times, safe outside dismissal, remember selections and autosave popup drafts without submitting records |
| Dec 10 22:22 | V27.3 | 7b5a5662a68b | Inline Eastern candle-time controls and one-tap IH/IL/swing significance |
| Dec 10 22:21 | V27.2 | 946f62940262 | UB/LB mobile price wheels with independent daily/symbol memory |
| Dec 10 22:15 | V27.1 | 4fbf97ecc109 | Mobile digit-wheel prices with per-day reference and autosave |
| Dec 10 18:59 | V27 | 4d9463ef7b63 | Sticky edit/restore actions, isolated draft templates and explicit historical market context |
| Dec 10 18:31 | V26.9 | a07e86fd581f | Archived identities, ordering, historical draft recovery and past-trade timestamps |
| Dec 10 17:20 | V26.8 | 01bed0fe6848 | Buffered text saves, direction-filtered setups, compact Order Entry |
| Dec 10 16:43 | V26.7 | 6df8ae9374c8 | Compact doji patterns and wider one-row selector |
| Dec 10 16:22 | V26.6 | ee8f21400745 | Gentle desktop replay proximity snap below sticky navigation |
| Dec 10 15:55 | V26.5 | d90b04201df1 | Independent effort and trade-direction approach diagrams |
| Dec 10 15:37 | V26.4 | 9cbc7bd3086e | Effort/approach orientation synchronization |
| Dec 10 15:13 | V26.3 | 977f868ce662 | Directional effort/approach PA diagrams |
| Dec 10 14:57 | V26.2 | 88d56039d63e | Effort before entry basis, manual side, remove desktop snap timer |
| Dec 10 14:08 | V26.1 | 77557a87387b | Optional retrospective market state and explicit current-state reuse |
| Dec 10 08:12 | V26 | 825507612416 | Manual numeric trade plans, effort/approach capture, synchronized replay hover |
| Dec 9 17:24 | V25.9 | 2dee59b0f0c6 | Durable incremental journal writes, fast freeze/state checkpoints, compact ideas, dictation for idea fields |
| Dec 9 17:07 | V25.8.2 Drive hotfix | fd3c11595226 | PostgreSQL-safe Drive backup pagination and independent audit of source IDs |
| Dec 9 17:03 | V25.8.1 | ecbb473469f2 | Lossless compact journal; read-back verification, migration recovery, emergency export; protect successful local saves |
| Dec 9 16:36 | V25.8 | f17dd2a5b04e | Isolated saved ideas/reusable templates, timestamped notes, compact records, confirmations and replay refinements |
| Dec 8 21:43 | V25.7 | 3d53b521f728 | Staged broker matching, corrected timestamps, past-trade editor and retrospective provenance, cursor-aware dictation, 3s success feedback |
| Dec 8 02:52 | V25.6 | ab7efa9ef058 | Free crosshair, revealed candle OHLC, Shift-drag price/time ruler; hindsight mic/read-only diagnostics |
| Dec 8 02:35 | V25.5 | 92ded8b7f44d | Collapsible daily imports, date-specific share/export and coverage preview |
| Dec 7 23:33 | V25.4 | d1c7ddebb59c | Hindsight replay notes; bulk numeric level imports |
| Dec 7 23:11 | V25.3 | c3c145d7137e | Grouped partial exits, manual entries, batch reconciliation, remap/unlink history |
| Dec 7 19:39 | V25.1 | 08abda090502 | Daily range correction/persistence, timestamped success feedback and browser title |
| Dec 7 19:15 | V25 | 2d47c36acdee | Google Drive backup integration |
| Dec 7 18:31 | V24.1 | ca0b1ba826fc | Mobile Order Entry grid viewport fix |
| Dec 7 18:23 | V24 | e4c090fc5556 | Daily journal template |
| Dec 7 17:55 | V23 | adf6dc6836aa | Journal workspace tabs, compact trade rows, details-to-replay and replay layout |
| Dec 7 17:13 | V22 | ac28d31766b9 | Accumulated journal/exit-time improvements and server-proxied Groq mic |
| Dec 7 17:07 / 16:00 | V21 | c1cb40fc1f22 | AOI, POC, SPX divergence and GEX wall confluence; two READY records |
| Dec 7 04:40 | V20 | c96ab4cae8bb | Sticky market context, reversible frozen plan |
| Dec 7 02:48 | V19 | 65228ec89b89 | Unfilled/cancelled/missed outcomes, recoverable drafts, labels, Secret Sauce 40% |
| Dec 7 01:47 | V18 | ffb31b6d1610 | Market state, options replay, incremental sync |
| Dec 6 01:18 | Daily export hotfix | 9f7ee17f4572 | Keep export available despite candle storage/native share failures |
| Dec 6 00:57 | V14 | 9a2b410fd315 | Simplified 10-minute opening-range projections |
| Dec 6 00:52 | V13 | bd9a0914b9cf | Editable journal details, capture, range lines |
| Dec 6 00:40 | V12 | 2304783d43d9 | Automatic handoff, full-screen replay, one-tap capture |
| Dec 6 00:17 | V11 | 3dd6b81ff7aa | Private candle sync and replay controls |
| Dec 6 00:06 | V10 | cf5304adf591 | Chart-first replay workspace and journal refinements |
| Dec 5 23:48 | V9 | f49889c69a0e | Replay toolbar, daily journal recovery |
| Dec 5 23:28 | V8 | 6e6424a2c69c | Preserve replay levels and repair AOI save |
| Dec 5 23:21 | V7 | 6dd818aa29b6 | Independent replay views and reliable levels |
| Dec 5 23:10 | V6 milestone | 8c835af2ffc5 | Three-pane replay and level overlays |
| Dec 5 22:46 | V5 | ebe4f930982a | Accurate markers and retrospective journaling |
| Dec 5 22:33 | V4 | 5d441d6e52d8 | Reconciliation and levels |
| Dec 5 22:15 | V3 | 6096bff6ddad | Capture and replay improvements |
| Dec 5 21:57 | Trade Lab fixes | d47a8d308093 | Replay and import fixes |
| Dec 5 21:35 | Trade Lab beta | 7d503619ea6a | Trade Lab introduction |
| Oct 22 17:22 | Early dashboard | 8682f8705bc9 | File upload; precise version not established |
| Oct 7 13:37 | Early dashboard | d8b2410882cf | File upload; precise version not established |

57 production records were returned; the table groups duplicate V21 records. GitHub Releases collection was empty. Additional source milestones on main: V15 thesis/daily journal (9f7ee17f4572), V16 replay visual flow (c719519f7b87), V25.2 pattern presets, daily import hub and overlap-safe execution/candle imports (70b07af0afcd and related commits). A distinct READY deployment for these version labels was not returned; features/ancestry are established, exact historical live timing is not. V17 and other unlabelled early version details remain unverified; do not invent a release record. Tags listing was unavailable via connector.

## Maintaining this log
Only append a production release after main SHA, intended Vercel READY deployment and domain alias are verified. Record date/time ET or UTC explicitly, full released SHA, deployment ID, functional changes, migrations/recovery, tests and outstanding gaps. Keep pending work in PENDING_CHANGES.md. Never infer a live release from a commit message or preview. Do not bump V27.9 for documentation-only initialization.


## V28.0 release candidate — authorized 2026-12-11
- Includes all approved Order Entry changes: Back to Top doubled (88px target, 68px icon), 0DTE Planned Entry and Planned Premium Entry on one row, futures-only underlying invalidation hidden for 0DTE, Stress Loss %, Max Loss USD, Lotto (100% and disabled; restores previous % when off), integer recommended quantity, editable override, planned stress loss and over-budget advisory, extra USD for next contract. Standard 100 multiplier, excludes fees/slippage; no assumed dollar budget, no orders placed, no Swing Desk integration.
- SPX/SPXW 0DTE uses NQ confluence; NQ futures and QQQ 0DTE use SPX. Preserve the original meaning of historical records. Today's records use compact letter, status, call/put or direction, and ticker with requested purple/grey/red/green colors.
- Reconciliation: historical and new full-day 0DTE imports use flat-start assumption, overlapping Topstep campaign grouping, whole-source merge/split with audit retention and replay markers; ambiguous matches remain manual. No database migration, private data edits or deletion.
- Tests: 33 broker assertions, 17 sizing/clone assertions, 5 record-heading fixture cases; six JS modules and three inline scripts parsed; versioned script URLs checked against SW. Local network DNS unavailable: no physical-device, browser interaction or authenticated sync/backup round trip performed. Application code HEAD 9c04e75595df1f80500dfd032896f40f40519849. Production confirmation recorded on canonical docs branch after rollout.

