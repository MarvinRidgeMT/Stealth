# Real-world validation (slow-motion reference + test-retest)

Two short recording sessions give the two numbers the synthetic benchmark cannot: how close the app's tap count is
to the truth on a real hand and webcam, and how much a person's own scores move from take to take.

## A. Slow-motion reference (about 30 min, 2 people)

You need: the laptop running MotorPrint `/test` (webcam), a phone that records 240 fps slow motion
(iPhone: Camera -> Slo-Mo, set 240 fps in Settings -> Camera; Android: "Slow motion", pick 240 fps if offered).

1. Put the phone on a stand next to the laptop so it sees the tapping hand from the side, close up.
2. Person 1 sits for the webcam as usual. Person 2 runs the phone.
3. For each take:
   1. Start phone slow-mo recording.
   2. Start the `/test` take on the laptop.
   3. Clap once in view of both cameras (this marks the same moment in both, so you can line them up).
   4. Tap thumb and index finger for the full 10 seconds.
   5. When the app shows the result, click **Export recording JSON**. Stop the phone recording.
   6. Write down the exported file name next to the take number.
4. Do **at least 10 takes**, mixed: 4 normal speed, 2 slow and deliberate, 2 small taps (fingers barely open),
   1 fast as you can, 1 irregular (pause a few times). Both hands if you have time.
5. Counting: play each slow-mo video, start at the clap, count every time the fingertips touch until the 10 s
   window ends (the app's window starts at its countdown "go", about when you clapped). Count twice; if the two
   counts differ, count a third time and use the two that agree.
6. Make `manual.csv` in the same folder as the JSON files:

   ```csv
   file,manual_taps,notes
   motorprint-tap-right-2026-12-12T13-05-11-000Z.json,31,normal
   motorprint-tap-right-2026-12-12T13-06-40-000Z.json,14,slow
   ```

7. Run (from the repo root):

   ```bash
   python scripts/validation/slowmo_compare.py --recordings ~/slowmo --manual ~/slowmo/manual.csv \
       --out backend/validation/slowmo.json
   ```

   It re-counts each take with the app's exact tap math and writes n, MAE, bias, Bland-Altman limits and max error.
   Commit `backend/validation/slowmo.json`: `/api/validation` and the `/validation` page show it.
   Takes where the app said the video quality was not OK are kept and marked `quality_ok: false`; report them.

Self-test (no camera): `python scripts/validation/test_slowmo_compare.py` -> `SLOWMO_SCRIPT_OK`.

## B. Test-retest (about 10 min per person)

1. In the app, create one patient per teammate (use first names or "Teammate A").
2. Each person does **5 tap takes with the right hand and 5 with the left** on `/test`, same chair, same light,
   same distance, a short rest between takes. After each take click **Export recording JSON**. Put each person's
   10 files in their own folder. (The app UI has no "save as retest" button yet; the upload script does it.)
3. Upload and summarize per person:

   ```bash
   python scripts/validation/upload_retest.py --api http://localhost:8000 --patient <id> --recordings ~/retest/<name>
   python scripts/validation/retest_summary.py --api http://localhost:8000 --patient <id>
   ```

   It prints ICC(3,1), SD, SEM and MDC95 per feature using the backend's own formulas. With one person you get
   2 groups (left, right of the same day), which is the minimum; the pooled numbers over all teammates are on
   `GET /api/validation` -> `test_retest`, and those are the ones to quote.
4. ICC near 1 = stable measure. MDC95 = the smallest change that is more than take-to-take noise; the change
   detector uses it in place of the built-in placeholder once that patient has their own retest data (other
   patients' retest sessions are never pooled into a patient's flags). Patient ids are random 32-character
   strings: copy it from the app URL (`/patients/<id>`) or from the `POST /api/patients` response.

Do not change or round the numbers by hand: copy them from the script output into the Devpost "Numbers and sources"
table.
