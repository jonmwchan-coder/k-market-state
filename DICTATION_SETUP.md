# AI dictation setup
Adds inline recording to daily journal, trade-specific entry notes, and follow-up notes. Turbo is the default; Accuracy selects Whisper Large v3. Audio is sent to Groq only when recording stops. No transcription or audio is stored by the proxy. The existing journal input events preserve local saving, revisions, and cloud sync.
## Required Vercel environment variables
- GROQ_API_KEY: create a key at https://console.groq.com/keys and add it directly to Vercel as a sensitive server-side variable. Do not put it in GitHub or browser code.
- GROQ_ALLOWED_EMAIL: the verified email of your existing Market State cloud account (not necessarily your Groq login).
Set both for Preview and Production. Redeploy after adding or modifying variables. Sign into the cloud account in the app and allow microphone permission. Preview uses a different origin, so cloud sign-in and local state may need to be initialized there separately.
## Test
1. Without cloud sign-in, tap the microphone: it should explain sign-in is required. Unauthorized API requests must fail.
2. Sign into the authorized cloud account on iPad Chrome. Record 5-10 seconds, stop, and verify exact text/numbers appear at end of the selected notes field.
3. Check daily journal save/revision behavior and follow-up save; confirm no existing text is overwritten. Change the journal date or record mid-request and verify transcript is retained separately.
4. Try Fast and Accuracy; review numerical prices and AOI levels manually. The model is not guaranteed error-free.
5. Verify the microphone releases on stop, error, and navigation. Confirm API credentials are not in client assets.
