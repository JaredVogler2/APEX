# 0033. Read paper workouts on the device

**Status** Accepted

APEX must let athletes record a workout with a pen and log it later without a reliable
connection or an AI account. A scan is a draft. Only reviewed values belong in training history.

## Decision

- Ship a printable PDF and a small digit classifier with the app shell. Both work offline after
  a successful install. The browser decodes a local photo and scales its long side to at most
  2,200 pixels. A dedicated worker finds four dark squares and the small orientation mark,
  corrects perspective and samples the digit boxes and checkmarks. It terminates after one scan.
  Only the approved workout and optional weigh-in persist. No photo, extracted draft,
  consent change, remote OCR request or AI prompt is involved in saving a workout.
- Page 1 records one session. Page 2 gives permanent two-digit exercise codes and the load
  convention and count unit for each. A blank code repeats the previous exercise. Code 00
  asks the athlete to choose an exercise, including a custom one. Write notes, machine details
  and band names in the free space and type them during review. Free text is never classified.
- Version 2 adds a small square below the upper-right corner marker. Only when this square
  is present does the scanner read the body weight boxes. Older sheets use that area for
  the title. An athlete can enter or clear body weight during review on either version.
- The athlete checks each row against the photo. Weak predictions are highlighted, but
  confident errors are possible. They can correct, remove or insert sets and must confirm
  the results. Every edit clears confirmation. An unrecognized page still works as a visual
  reference for manual entry. Leaving the screen loses the unconfirmed draft.
- Save a completed freeform workout in one audited transaction using the device time zone.
  A live workout can continue unchanged. Refuse a second workout with the same start minute.
  The paper record does not advance a specific programmed day or verify a lift. See the
  [data dictionary](../DATA_DICTIONARY.md) for timing semantics.
- A body weight in the sheet's unit creates a weigh-in at the workout start in the same
  transaction. Reuse a matching reading on the same day (within 0.05 kg) and reject a
  conflicting reading in the same minute. The athlete can manage weigh-ins separately
  under **Progress → Body weight**, even after deleting the workout.

## Maintenance and limits

Keep `src/features/paper/codes.json` append-only. Keep the coordinates in `form.json` stable
for logs already printed. Regenerate with `python scripts/paper-form.py` and render both
PDFs after changes. The packet in `docs/` includes a worked example, the same reference
and ten copies of the log. The model can be rebuilt separately using `scripts/paper-digits.py`.
The browser test fixture is a raster of page 1 with synthetic values, without personal records.

Use flat, evenly lit pages, dark ink and separate digits. Blur, very small writing, glare,
curled sheets, partially obscured corners, light ink or marks crossing a box can change or
omit a reading. The model is for isolated digits. Synthetic scans and held-out digit tests
do not establish accuracy for an individual athlete's handwriting or camera.
