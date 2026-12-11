# Market State opening V2 — staged integration

This branch adds the first-paint launch overlay and waits for the existing Trade Lab initial layout to complete. It does not wait for cloud synchronization. The MP4 is deliberately not precached by the service worker: Safari video range requests use the normal HTTP stack, and a missing or offline clip must not cause the PWA install to fail.

**Asset included:** approved silent H.264 video `market-state-opening-v2.mp4` at repository root (1920×1080, 3.900 s, 2,860,552 bytes; SHA-256 b00a75fd32bd9057c3b08cbfe57a55deb602d536b38aa6819471f4d805dca9ef). No new AI generation is needed. If media is missing, fails, or autoplay is blocked, the splash falls back to a static wordmark and reveals the app when the layout is ready. There is a skip button and a 7-second hard timeout; slow startup cannot permanently trap the user. Reduced-motion settings bypass motion. Reopening an existing document does not replay it. A fresh document launch/reload does.

Test on the preview, including real iPad Safari/home-screen PWA in portrait and landscape, Android, desktop, low-power/reduced-motion, slow/offline network, and skip. Verify the initial dashboard scaling independently. The video is fitted without cropping or stretching. Existing data and authentication are untouched.
