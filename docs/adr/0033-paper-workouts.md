# 0033. Read paper workouts on the device

**Status** Accepted

APEX must let athletes record a workout with a pen and log it later without a reliable
connection or an AI account. A scan is a draft. Only reviewed values belong in training history.

## Decision

- Ship a printable PDF and a small digit classifier with the app shell. Both work offline after
  a successful install. The browser decodes a local photo and scales its long side to at most
  2,200 pixels. A dedicated worker finds four dark squares and the small orientation mark,
  corrects perspective and samples the digit boxes and checkmarks. It terminates after one scan.
  The only persistent data is the workout the athlete approves. No photo, extracted draft,
  consent change, remote OCR request or AI prompt is involved in saving a workout.
- Page 1 records one session. Page 2 gives permanent two-digit exercise codes and the load
  convention and count unit for each. A blank code repeats the previous exercise. Code 00
  asks the athlete to choose an exercise, including a custom one. Write notes, machine details
  and band names in the free space and type them during review. Free text is never classified.
- The athlete checks each row against the photo. Weak predictions are highlighted, but
  confident errors are possible. They can correct, remove or insert sets and must confirm
  the results. Every edit clears confirmation. An unrecognized page still works as a visual
  reference for manual entry. Leaving the screen loses the unconfirmed draft.
- Save a completed freeform workout in one audited transaction using the device time zone.
  A live workout can continue unchanged. Refuse a second workout with the same start minute.
  The paper record does not advance a specific programmed day or verify a lift. See the
  [data dictionary](../DATA_DICTIONARY.md) for timing semantics.

## Maintenance and limits

Keep `src/features/paper/codes.json` append-only. Keep the coordinates in `form.json` stable
for logs already printed. Regenerate with `python scripts/paper-form.py` and render both
pages after changes. The model can be rebuilt separately using `scripts/paper-digits.py`.
The browser test fixture is a raster of page 1 with synthetic values, without personal records.

Use flat, evenly lit pages, dark ink and separate digits. Blur, very small writing, glare,
curled sheets, partially obscured corners, light ink or marks crossing a box can change or
omit a reading. The model is for isolated digits. Synthetic scans and held-out digit tests
do not establish accuracy for an individual athlete's handwriting or camera.
