# Market State — pending changes and permanent handoff

## Pending V29.2.6.1 — full-width confirmation and seamless slider

**IMPLEMENTED; HOLD FOR NEXT RELEASE.** Branch `v29-2-6-1-confirmation-layout` based on verified live V29.2.6 `86cc601e3965bda984a163f887178ccd7e8f2568`. No production authorization and no preview deployments. Correct the shared actual-fill form root cause: direct text/summary/error/action rows no longer share a two-column grid or rely on grid-column styles overwritten by cssText. Only the six entry fields remain in a two-column subgrid. All information and validation messages wrap at full dialog-content width; slider is last, full width regardless of errors. Flush arrow handle has zero inset/padding, same purple as progress and border; progress reaches 100% at maximum travel without an unfilled edge. Green success row remains seamless and retains one-second fade and immediate X/outside dismissal. Desktop checkbox/submit and all validation, receipt, duplicate and account protections unchanged. PWA title/cache/risk-view version updated. Test the exact real planned-risk and actual-contract quantity errors, full-row geometry and drag fill at desktop and narrow/normal mobile and tablet widths. CI verification required. Keep the separate unapproved risk-sync branch untouched and reconcile its shared files/version when separately authorized.

## V29.2.6 — single-swipe Swing Desk submission — December 12, 2026

**Release authorized; functional candidate verified.** Exact tested code `3ca603fcc09bd254e01b59dd3ca3a1004c529848`; [Actions 49004102723](https://github.com/jonmwchan-coder/k-market-state/actions/runs/49004102723) passed 19/19 regression, 12/12 linked-trade, 4/4 paired integration and desktop/mobile Chromium, zero new failures. This release includes only the confirmation UX. Production readiness and actual domain verification are recorded in the [release checkpoint](https://github.com/jonmwchan-coder/k-market-state/blob/v29-2-6-single-swipe/PENDING_CHANGES.md); no separate preview created or required. Prior live rollback pin `6b822a542e670dfb9c83f2f28ff948e2be84ad0e` / `dpl_FG1t1e8KsdjTzEfiSQGjrYjwFUGf` (V29.2.5). No production records changed, no migration, no new DB backup; preserve existing backups and newer data on rollback. Physical iPad/Fold and real authenticated trade tests remain outstanding.

- Mobile: one full-width “Slide to Send to Swing Desk” control directly submits validated actual fills once. Complete success changes the whole row to green with centered “Actual Execution confirmed” and one adjacent check; hold 700 ms then fade 300 ms and close at one second. X/outside/Escape dismiss immediately. Reduced motion supported. Failed/partial/canceled swipes do not submit or show false success. Desktop retains checkbox and submit. All receipt, duplicate, account and execution protections retained.
- HTML title, changed risk-view asset and PWA service-worker cache coordinated. No backend, risk calculation, storage or schema changes. Local confirmation is not Desk receipt acceptance.

## Separate pending coordinated risk-sync work — not authorized in this release

Preserve branch `v29-2-6-risk-sync` at `3cf30f141e73187da823c972efe16dc483e294ca` and its paired Desk candidate; its own documentation states coordinated release awaiting separate authorization. Do not merge stale V29.2.6 assets over this release. Reconcile the shared UI, tests, docs, cache/version references and next sequential version against current main when that scope is approved. Existing design-only provisional exit and separate Desk audit remain unreleased.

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

## Prior release history (historical only)

## Latest verified release — V29.2.2 — December 12, 2026
**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** This checkpoint supersedes older pending/hold descriptions of the USD plan, risk-status and past-trade submission fixes. No approved pending changes remain in that scope.

Market State V29.2.2: functional main commit `c8379d8b2930ae03f065c29f0b5a1e8e313103ce` (PR #26), production READY `dpl_CcWmWRHKhqrr7nrwXEPM8aTHoxpG`, https://k-market-state.vercel.app. Reviewed candidate `daf46edeb02e16bd40539f70c7aac35db979d41f`; merge tree identical. Preview READY `dpl_5mVF1w8NT9fqYZaFaJrDBBoLG1VM`. Live alias and title verified, five production assets/service worker matched source byte-for-byte, error/fatal log scan empty. Docs-only follow-up may deploy the same functional version.

- Retrospective manually reported 0DTE actual fills now follow normal confirmed-entry bridge, preserving selected ET execution date/time and same-day expiry. Broker-linked imports are not forwarded as duplicate entries. Actual premium/qty/contract confirmation remains required; exit-time note alone is not an exit fill. Existing historical-session review and duplicate checks remain. No automatic backfill of previously saved past journals. Current-day retrospective planning retains live Desk caps. Remove redundant Market State shortcut; navigation Order Entry tab remains.
- Independent USD recommendation (2.30 premium, 50% stress, $900 max -> 7 contracts, $805 stress, +$20 for eight, before fees); Desk permitted/auto qty separately constrained by CAD capacity, fees, FX and locks. Amber blocked risk vs genuine red exhausted state. Local save distinguished from Desk acknowledgement.
- Swing Risk Desk remains **v3.56**, main `376c2d8c54f092a2bd6af866d473e4045cd6e623`, existing deployed backend unchanged; bridge enabled and unresolved receipts were zero before release. No schema migration or backend redeployment.
- CI 48955792793: 18/18 Market regression, 11/11 linked-return tests, 3/3 paired (live and delayed actual fill with idempotence/return), Chromium desktop/mobile including actual retrospective capture and saved entry timestamp. No new failures. Physical iPad/Fold and signed-in real trade mutation not performed.
- Fresh private exact-match recovery schema `release_backup_20261212_v2922` in both projects: Market 3810 events, 793 candle chunks, 11 Drive runs; Desk seven snapshot/bridge tables, including three receipts. Prior independent backups retained; fresh copies are in-database recovery, not offsite exports. Prior Market rollback pin `66b91b90dc010a0b1db0ca6dc21c50e9c34f0fbc` / `dpl_8ABXrGcZTkKc7meTxG25eYq1KS75`. Do not overwrite newer trading data on rollback. No production test trade or existing trade mutation performed.

## Prior release history (historical only)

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

## Prior release history (historical only)

## Authoritative completion checkpoint — December 12, 2026 (America/Toronto)

**IMPLEMENTED, COMMITTED, VERIFIED AND DEPLOYED.** The authorized safe-return/execution-protection scope is RELEASED in both applications; no item from that scope remains pending. This checkpoint supersedes every older live/pending/blocked/next-action status below. Retained historical requirements remain valid unless explicitly superseded.

| Application | Verified functional release | Production deployment and evidence | Previous frontend rollback pin |
| --- | --- | --- | --- |
| Market State | **V29.2**, main `fe5b804757a2fceafefb826dace4a3d31d5d81b4`, merged PR #22 | READY `dpl_5HAw4xhSJPJSrNTAKEDqV3j1RH8b`; https://k-market-state.vercel.app alias matches, HTTP 200, V29.2 title | V29.1 `985ef3dbec50e8a970809933c035c2cc046d0b0a`, `dpl_D7MP92GxmzKLeLnAb1bayGwidoEq` |
| Swing Risk Desk | **v3.55**, main `efd6d4001f89a153ca2e93ca9165c40c0a0ae656`, merged PR #42 | READY `dpl_GjU7noqgKLgSLbWYusQFDCYEwu2i`; https://swing-risk-desk-vercel-v11.vercel.app alias matches, HTTP 200, v3.55 title | v3.54 `20bffb424cc2702085067fff82a0b93654ba02d3`, `dpl_FZ4y2Tvq6sKof7wHBbyZVqyfxHUM` |

These are the verified **functional release** receipts. A subsequent documentation-only commit/deployment may become current `main` without changing application code or public version; recheck the live alias when resuming rather than treating this release as pending again. Local unpublished CLI commit IDs are not the canonical GitHub release IDs above.

Verified team: `bboypkj-2917s-projects` / `team_pQb5TK6PkjZb7A0kIstp4xHQ`. Market project `k-market-state` / **`prj_R6RXot1LrvTZwkNeoVXOyhbxWtOY`** includes `bx`; the old handoff's missing characters caused false project-not-found errors. Desk project `swing-risk-desk-vercel-v1.1` / `prj_57k31C97hceantnaOvigECGi23mQ`. Read permanent docs from current main and the active release branch; the old initialization-only docs branch is superseded.

### Released behavior and backend

- Market State separates visibility-only journal archive from explicitly confirmed erroneous provisional-entry return, requires Desk acknowledgement, preserves source trade/note/revision identity and keeps restore separate from resubmit. Compact linked UI and Max Loss USD outside-dismissal behavior are included.
- Desk provides the authenticated, idempotent, revision-checked return RPC and immutable returned-provisional history. Broker/source checks and SQL history protection prevent generic archive/removal from releasing verified execution risk. Existing risk formulas, account separation, loss discipline, session opening equity and lockouts are preserved.
- Migration **`risk_bridge_v355_safe_return_execution_protection` applied**. Edge `risk-bridge` is **ACTIVE version 3**; all **16 files** (entrypoint plus 15 reachable modules) match the reviewed candidate byte-for-byte. SQL `prosrc` hashes match the exact candidate; return RPC remains service-role-only. Existing internal JWT verification and platform `verify_jwt=false` setting are retained.
- Bridge was disabled during the coordinated upgrade, then restored to its original **enabled=true** state after verification. Existing single account mapping retained. Desk database revision **107** and ledger state revision **182** remained unchanged; protected Desk rows equal the pre-release snapshot. All **3,692** earlier Market events remain exact, with one additive `app_open_baseline` event; no prior event changed/deleted, and candle data is unchanged. No fake production trades were created.

### Backup and verification evidence

- Independent private cloud archives were saved and read back with exact SHA-256 verification. Protected in-project snapshots remain additional recovery assets, not a substitute for independent copies. Browser full-backup downloads were completed from both existing Desk tabs and the current Market tab, plus the verified Market checkpoint. Browser download paths were not exposed to the execution host; do not claim host-side hashes/content inspection of those local browser files. Private archive contents/locations and credentials are not published here.
- Previous backend recovery assets remain preserved in private schema `release_backup_20261212_v355`: **15 prior Edge files including its entrypoint**, **13 SQL function definitions/ACLs**, and protected data snapshots. Existing frontend rollback pins are in the table above.
- Final canonical-candidate GitHub CI passed: Desk `81c69ae`, run **48949559536** (regression comparison, integration, desktop/mobile Chromium); Market `435e26ba`, run **48949578688** (regression, paired integration, desktop/mobile Chromium). Fresh local Desk integration **33/33**, cross-app paired tests **2/2**, Market suite **15/15** passed. Desk general suite remains **341/359** versus pre-release production **318/336**, with the **same 18 pre-existing failures and zero new failure labels**; the full suite is not claimed green.
- Both SQL fixtures passed using full `LIKE INCLUDING ALL` constraints in an isolated transaction; ROLLBACK and no residual fixture schema were verified. The release includes the fixture-only correction to the real `risk-bridge-import-` plus 64-hex ID shape/review status. No runtime formula change was needed.
- Both final candidate previews were READY/HTTP 200: Market `dpl_FaPSzQ2xPBdV7YjRyPd1mkK2mfhV` at `e82b109603838f305e19b13d119d108082d3c115`, Desk `dpl_3gtN7qisDHiKGgubTdcmfiieELL6` at `3d84a5d36e9b59544894d94998bcbe14ac1736e9`. Canonical final candidate changes added verification/docs only. Automatic feature Git previews remain disabled; preserve the preference against repeated intermediate previews.

### Remaining limitations and next action

Final read-only smoke used freshly opened production tabs with the existing signed-in sessions: exact V29.2/v3.55 titles, Desk Cloud saved and expected dashboard/risk display, Market Cloud synced with pre-release journal, revision, candle and recoverable-draft counts unchanged, and the existing verified local checkpoint retained. Settings and Order Entry navigation passed without changing draft fields/trades or invoking return on a real record. Browser console error logs were empty in both apps; both live tabs were marked for review. This is an authenticated browser observation, not a synthetic production trade test or a Vercel server-runtime scan.

Physical iPad and Galaxy Fold installed-PWA checks remain unperformed; CI desktop/mobile Chromium is not physical-device testing. The local host lacks Chromium, so CI browser runs are not described as local runs. The 18 known Desk baseline failures remain tracked separately from this completed release. Post-release production assets: Market 19/19 and Desk 23/23 URLs returned HTTP 200 and matched the exact released Git blob hashes; all referenced scripts are covered by their matching service-worker precache. Both HTML and service workers require revalidation. Production runtime scans from 2026-12-12 07:59 UTC returned zero error clusters and zero error/fatal logs for both projects. These are immediate post-release observations, not a guarantee about future activity. Future ordinary fixes still default to implement/test/commit/hold unless explicitly released.

No further implementation or deployment of this completed scope is needed. On the next task, verify current GitHub main/production first, preserve later work, and investigate only new requested work or a demonstrated remaining issue.

### Recovery procedure — preserve newer trading activity

If recovery is required, first disable the private bridge activation control. Prefer the paired frontend rollback deployments above and a compatible restored previous Edge bundle. Review SQL compatibility and retain strengthened execution protection when safe. Keep both applications' storage, account mapping, verified broker evidence, session settings and audit history intact. **Never overwrite newer trades, fills, journals, realized losses or lockouts with an old snapshot.** Compare and reconcile post-backup activity before any data restoration. Do not clear browser storage, rewrite production history, or perform a blind database rewind. Future coordinated upgrades follow: verify independent backups/recovery pins → disable bridge → additive SQL and full dependency bundle → both frontend mains → exact alias/backend/data checks → restore intended activation.

## Historical checkpoints — status superseded by the current checkpoint above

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

## Cross-app integration: mandatory data protection and rollback gates — 2026-12-11
- Both applications retain their independent databases and authoritative responsibilities. The integration may submit/acknowledge validated 0DTE entries, expose read-only risk capacity/lockouts, and append correction/return status events only. Neither app may delete, cascade-delete, purge, replace a snapshot wholesale, or remotely remove another app's trade, execution, note, account, or history. Enforce this through least-privilege credentials and server-side authorization, not just disabled UI controls. No destructive database migration. A local archive action is local; do not propagate it as deletion. Explicit erroneous-entry withdrawal is an auditable state transition, acknowledged by the risk desk, not a cross-app delete; actual fills remain represented and reserved until corrected/reconciled.
- Require durable database-enforced uniqueness for stable source record/execution identities, scoped to owner and mapped portfolio, with versioned idempotency/action IDs and atomic/revision-checked processing. Retain broker execution keys independently so manual/imported records can reconcile without duplicate economic positions. Prevent concurrent submits, repeated retries, reactivation after withdrawal by stale messages, old browser snapshots, duplicate IBKR imports and unrelated account matches. Ambiguous matches must be held for review, not silently dropped or duplicated. Test duplicate submissions concurrently, lost response/retry, partial exits and re-entry, withdrawal/resubmission, wrong account/contract, offline/out-of-order messages and independent archive operations; confirm no data loss or budget inflation.
- Before any authorized production release affecting either app in this coordinated change, pause and verify both actual production aliases, commit SHAs, release versions, database schemas/migration state and current pending branches. Retain recoverable code/deployment pins for BOTH apps. Create fresh timestamped private complete backups of BOTH application data stores (including the Swing Risk Desk ledger, accounts, positions, executions, settings, risk windows, audit/archives, and Market State event/journal history, raw imports, candle data and local-only drafts where applicable). Use existing verified private backup paths and database backup/export facilities; do not copy private records or secrets into public GitHub, logs or previews. Check completeness, counts, hashes/read-back and restore compatibility in isolation; document backup locations privately and record non-sensitive verification metadata and rollback procedure. Do not release if either required backup cannot be created and verified. Existing snapshot history alone does not substitute for the independent release backup.
- Stage and test against isolated data first; production bridge initially disabled until both releases and account mapping are verified. Retain previous deployed code and backward-compatible data. Prefer disabling the integration and rolling back app code first if a release fails; never blindly restore an old database over newer fills, journals or losses. Preserve post-backup activity and reconcile before a data restore. No production merge, schema change or deployment without explicit authorization; document release verification and exact recovery steps for both apps.

## V28.1 — Max Loss USD digit wheel (2026-12-11, requested/implemented/committed, not released)
- Base verified production V28.0: ef3a5cc2be832a62259f0ce46afa543ad0951d98; Vercel READY dpl_6oXXm8MX9ejwSCw4krS98v66rKe9. Swing Desk production v3.51: 7f6cd0cac07c3f36f72eb46002337d8b7dafa20d; READY dpl_2u1pZCZoSHic9sMN96LMNJC7MWpD. Re-check before release.
- Branch v28-1-max-loss-wheel; tested code + test commit 4c66b04be3c406a7fe240189a2dd4816ec4b051c. Uses existing price wheel on desktop/touch, separate USD digit spec and labels, keyboard fallback and existing save/dismiss path. Separate persistent last-used positive max-loss input memory scoped to current cloud owner and selected trading account, not underlying ticker or the premium/stop/price memory. Memory seeds an empty picker; never silently sets a trade budget, overwrites existing input, changes account limits, or contaminates historical draft/edit/clone paths. Last value remains a picker preference after clearing current input; user confirms a new input. Four integer digits by default, expands for typed larger values up to original field validation limit. No changes to sizing formulas, account routing, cloud schema or actual risk ledger.
- QA: 22 isolated assertions passed using actual edited module; both edited JS modules parsed, SW syntax and changed versioned asset URLs checked. Test file tests/max-loss-wheel.test.cjs. Real browser/device interaction and authenticated sync QA remain outstanding. New candidate title V28.1; SW and edited asset URL versions coordinated. The cross-app integration is still pending development, not included in this wheel change.
- User explicitly requires backups and rollback readiness for BOTH apps before any coordinated rollout; no production release authorized in this conversation.

## V29.1 / v3.54 — linked execution correction and compact Order Entry (release candidate)
- Market State retains the single original record/trade letter, journal notes and plan history; confirmed corrections append a risk_desk_entry_revision to that record. Server resolves a single immutable parent chain and rejects forks/stale source. One Submit to Swing Desk action opens actual fill confirmation for accepted/returned provisional entries; unchanged accepted is no-op, unchanged returned restores current position, changed confirmed actuals create a new revision and preserve superseded history. Existing mapped account and ET trading date remain fixed; corrections across those boundaries or broker-verified/exit history require review. Pending correction disables spendable linked capacity until acknowledgement. No cross-app journal note replication.
- Compact purple daily risk ring and metrics, options Call/Put labels (stored Long/Short values unchanged), existing digit wheel editor for actual strike, premium, qty and correction stress. Keep independent planning max-loss wheel unchanged. No new exit entry workflow in Market State. Candidate branch v29-1-linked-trade-corrections; paired Desk branch feature/v3-54-linked-trade-corrections. Production baselines V29.0 and v3.53 remain live. SQL/Edge migration and both UI versions must be coordinated after fresh verified independent backups and regression QA. No production changes in this preparation.

## V29.2 / v3.55 — safe archive and return QA checkpoint (2026-12-12 UTC)
- Candidate code/test pin a6d3f2eac85976f6d587d26796c0badfa342ed18; run 48940048683: 15/15 tests vs V29.1 current production 7/7; all 8 new cases and actual desktop/mobile Chromium smoke passed. Rebuilt malformed confirmation dialog, restored latest-plan correction fields, compact fill controls and per-account risk display. Archive journal only does not change Desk risk; erroneous provisional return requires explicit confirmation and current receipt/revision and acknowledgement before journal archive. Restore does not submit automatically. Broker-first execution identity remains unchanged by journal edits.
- Paired Desk code/test pin 1e8e8f505fd86a02378f4d8458a5626df7de0584; run 48940584273: 33/33 independent integration cases, actual browser smoke, 341/359 general vs 318/336 production; zero new failure labels, 18 pre-existing failures. Isolated rollback SQL fixtures passed. Verified executions cannot be removed by tested archive pathways; matching raw uploaded IBKR evidence also blocks return.
- Production remains V29.1 985ef3dbec50e8a970809933c035c2cc046d0b0a and Desk v3.54 20bffb424cc2702085067fff82a0b93654ba02d3. Live Desk Edge intraday and daily-risk modules differ from GitHub production source; all dependencies must be deployed and verified together. Final versioning, exact-release QA, fresh private verified backups (including local-only data), rollback and coordinated deployment remain outstanding.

## v3.55 / V29.2 paired candidate QA checkpoint (2026-12-12 UTC)
- Exact tested candidates: Desk 524bd3275d85548adeb5f216137e220d69e51c50, workflow 48943034043; Market 36356b48021efe23861ea509a1adcf2e055180ea, workflow 48943049633. Both runs successful. Desk 33/33 integration, 341/359 general vs current production 318/336 (same 18 pre-existing failure labels; zero new failures). Market 15/15 general + 2/2 paired tests; 8/8 new return unit tests are included in 15. Both desktop/mobile Chromium runs passed. Release version, package metadata and asset/cache keys synchronized. Chromium startup uses an ephemeral port and captures diagnostics; no assertions removed.
- Actual Market State client/UI invoked exact Desk handler and risk/entry/history modules via synthetic auth, source and RPC adapters. Paired tests exercised actual IBKR and Topstep CSV parsing, duplicate/conflicting IDs, incorrect account assignment, merge/split, immutable cloud merge, submit/retry, archive/restore, stale return, raw IBKR evidence, offline/lost acknowledgement, exact risk release, resubmit and verified fill protection. Re-ran both SQL fixtures in isolated PostgreSQL transaction; PASS and rollback confirmed (no residual fixture schema). Market production authenticated role cannot UPDATE or DELETE trade_lab_events; RLS enabled.
- This establishes compatibility of the tested candidates, not deployment of the live service. No real trading data changed. Cross-project concurrency is not an absolute proof; fail closed on unknown evidence.
- Complete backend bundle: retain current index.ts entrypoint (internal JWT verification; verify_jwt=false), and use exact Desk candidate lib/ files for ALL 15 reachable modules: risk-bridge-handler.mjs, linked-bridge.mjs, linked-revisions.mjs, linked-return.mjs, linked-entry.mjs, linked-broker.mjs, linked-daily-risk.mjs, intraday.mjs, linked-correction.mjs, risk.mjs, fees.mjs, planner-contract.mjs, calendar.mjs, ibkr.mjs, option-preview.mjs. Verified full dependency graph: no missing candidate imports. Live Edge differs in handler, intraday and daily-risk; linked-return is new. No live backend updates yet.
- Remaining gates: fresh private verified backups of both apps (including local-only records), verified rollback pins and complete rollback assets, coordinated migrations/Edge/frontend release and live smoke. Do not ship partial dependency bundles or release before backup gate.

