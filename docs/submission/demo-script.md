# MotorPrint demo video script (target 2:45, hard max 3:00)

Record at 1080p, browser zoom 125% so text is readable. Use the deployed HTTPS site (or localhost). Before
recording: open `<api>/api/health` (wakes the server), seed the demo patient on `/demo`, and do one practice take.

**Rules for every shot**
- Any screen that shows the demo patient must show the on-screen label **"Synthetic demo data"** (the app shows it
  on the dashboard and report; also add it as a lower-third caption in the edit for those shots).
- The live tapping shots are real (a teammate). If you show deliberately slowed tapping, caption it
  "Simulated slowing by a healthy teammate".
- Keep the disclaimer on screen at the end: "MotorPrint measures movement. It does not diagnose or give medication
  advice. Share results with your clinician."
- Only say numbers that are on screen at that moment or in `docs/submission/devpost.md` "Numbers and sources".

| Time | Shot (what is on screen) | Voice-over (plain words) |
| --- | --- | --- |
| 0:00-0:15 | Title card "MotorPrint", then a hand tapping in front of a laptop webcam. | "For many people with Parkinson's, each dose works for a few hours and then wears off. Today they track that on paper, from memory. MotorPrint measures it with a camera." |
| 0:15-0:50 | **Live tap test** on `/test`: camera permission, framing guide turns green (quality gate), 3-2-1 countdown, landmarks over the hand, live graph and live tap counter, result card (tap count, speed, size, slowing). | "This is a 10-second finger-tapping test. The hand is tracked right here in the browser. It counts every tap live and measures speed, size and rhythm. If the light or distance is wrong, it tells you before the take counts." |
| 0:50-1:05 | **Full exam glimpse** on `/exam`: quick cuts (2-3 s each) of open-close, palm turning, tremor with its frequency, and "pa-ta-ka" voice. Show the language switch (EN/ES/HI) for one second. | "The full exam takes about three minutes: hand opening, palm turns, tremor, and a short speech test. Instructions are spoken, in English, Spanish or Hindi." |
| 1:05-1:45 | **Dashboard** `/patients/<id>` for the seeded patient. Caption: **"Synthetic demo data"**. Show the dose-response chart (band, "on" and wearing-off markers), then the change flags and the dose-matching note. Zoom on: tap speed dips are not flagged; the right-hand tap size flag is. | "This is an invented patient, two weeks of checks and doses. Tap speed drops every time a dose wears off. That's medication timing, not decline, so MotorPrint doesn't flag it: it compares checks taken at a similar time after a dose. The real change is smaller taps in the right hand. It's larger than the test's own noise, and it holds over two weeks, so that's the one flag." |
| 1:45-2:10 | **Report** `/patients/<id>/report`: plain-language summary, the claims panel with **"N of N claims verified"** (expected "25 of 25" on the seeded patient; read the number on screen), then open the PDF for a second and the FHIR download button. Caption: **"Synthetic demo data"**. | "The clinician report is written by AI, but nothing is shown until code checks every number and every 'faster' or 'slower' against the measurements. All claims verified. It exports as a PDF and as FHIR for clinic systems." |
| 2:10-2:25 | **Offline and privacy:** DevTools Network tab during a take shows no video upload; then airplane mode on a phone, reload `/test`, run a take, save it, and show the offline queue message (it sends when back online). | "Video and audio never leave the device. Only the measurements are saved. And it works offline as an installed app." |
| 2:25-2:45 | **Validation page** `/validation`: accuracy by frame rate (0 error at 30 and 60 fps, undercount at 15 fps, "not allowed"), slow-motion comparison and test-retest cards. Caption on the synthetic part: **"Synthetic demo data"**. | "We test what we can prove: on our synthetic benchmark, counts are exact at 30 and 60 frames a second, so the app refuses slower cameras. We also check against 240 fps slow-motion video and repeat tests [say the real numbers only if the cards show them]." |
| 2:45-3:00 | End card: logo, live URL, repo URL, and the disclaimer text in full. | "MotorPrint. No wearable, any phone, any country. MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician." |

## Shot list (record these clips, then edit)
1. Teammate tapping, side angle (B-roll for the intro). 5 s.
2. `/test` full take, screen capture + face-cam corner. 40 s; record 3 takes, keep the best.
3. `/exam` each task once. 2 min raw, cut to 15 s.
4. Language switch EN -> ES -> HI. 3 s.
5. Dashboard of the seeded patient, slow scroll; then zoom on dose-response chart and flags. 45 s raw.
6. Report page: claims panel close-up; PDF open; FHIR button. 30 s raw.
7. DevTools Network during a take (filter "media"/size) and phone in airplane mode doing a take. 30 s raw.
8. `/validation` page scroll. 20 s raw.
9. End card with disclaimer (make in the editor).

## Checks before export
- [ ] "Synthetic demo data" visible in every demo-patient shot (dashboard, report, PDF, validation benchmark).
- [ ] Disclaimer visible and spoken at the end.
- [ ] No diagnosis words, no rating-scale score, no medication advice in voice-over or captions.
- [ ] Every number said matches the screen or the Devpost "Numbers and sources" table.
- [ ] Length 2:30-3:00; captions burned in; music low.
