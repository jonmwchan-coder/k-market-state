# Market State startup animation

## V30.8 — approved teal landscape and purple icon — December 13, 2026

User-approved exact splash MP4: preserve the revised first three seconds with purple branding and subtle teal HUD accents; final sky, glow and mountains uniformly teal, with purple icon only. No purple gradient on mountain peaks. H.264, 1920×1080, 60 fps, 300 frames, five seconds, 9,479,441 bytes. SHA-256 `df9292b54e323c2801c8c4a07259360952868e0c16729edb21fe4364c7d57fa7`. New filename `market-state-opening-v30-8.mp4`, version/cache registration synchronized; icon and other runtime assets unchanged. Video remains outside service-worker precache. Existing skip, reduced motion, offline fallback and playback deadlines unchanged. Previous V30.7 production `63281a2f401045967508732f788becde07fbebd4` / `dpl_37y44W27mpN58Zx6qEkMQrCpP8uS` is rollback target. Preserve every trading record; no database, auth, sync, Desk or risk logic changes.

## Historical V30.5 — Daily Review Studio and purple branding — December 13, 2026

V30.5 uses `market-state-opening-v30-5.mp4` with the original sequence recolored selectively from teal to violet. H.264, silent, 1920×1080, 60 fps, 300 frames over five seconds. SHA-256 `546dfd8051a23fe27e847bdbe0622a910e0c72bb66510e5ec68b3565182a536e`. Retain V7 for rollback. The current PNGs render the original mountain path from `mountain-v30-5.svg` in violet. Startup fallback, focus and Skip controls use the same palette.

## Historical V27.8 — approved opening V7

The first-paint overlay uses the approved V7 silent H.264 video `market-state-opening-v7.mp4` at the repository root (1920×1080, 60 FPS, 5.000 s, 3,129,574 bytes; SHA-256 39f307d8c350efbcfad3c5a241afe53dcf6fcf98c5cb0f8ab7916be5a36f9a01). The original portrait, animated HUD, ripple and final logo/slogan are baked into the clip. There is no embedded fade to black. The app holds the final frame until its initial layout is ready, then fades the overlay out over 320 ms.

The app loads behind the overlay; it does not wait for cloud synchronization. Skip, reduced motion, autoplay/media failure, bfcache restoration, a 4-second playback-start deadline, and an 11-second hard deadline preserve access. The video uses normal HTTP range requests and is deliberately excluded from the service worker precache; a slow or offline video does not block installation. Fitted without cropping or stretching. No trading data, account, authentication or storage changes.

Verify on desktop, real iPad Safari/home-screen PWA (portrait/landscape), Android, low-power/reduced-motion, slow/offline network and Skip. A fresh document launch/reload plays the intro; bfcache restoration does not replay it.

V27.8 keeps the approved MP4 unchanged. A covered decoder warm-up, opening-frame snapshot, frame-presentation callback and bounded rewind reduce first-frame loss and native-video flicker. Physical mobile verification remains required. Order Entry adds recent tickers, compact trade label, planned option premium and stressed stop percentage; underlying invalidation retains the existing points semantics. All new trade fields use the existing draft/record paths.
