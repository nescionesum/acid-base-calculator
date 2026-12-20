# Acid-Base Calculator

Single-page acid-base workup: traditional (Henderson-Hasselbalch, Winter's, anion gap, delta-delta) and Stewart (SIDa, SIDe, SIG, Fencl-Stewart base excess partitioning), with osmolar gap and 2024 consensus DKA criteria.

- **Web page** (repository root, GitHub Pages): https://nescionesum.github.io/acid-base-calculator/. Nothing typed is stored. Settings (passphrase) are kept in the browser's local storage.
- **Android app** (`android/`): the same page in a WebView. Take a photo of an Epic lab screen, pick screenshots, or share images to Acid-Base from any app's share sheet (Haiku, gallery). On-device OCR (ML Kit, bundled model, offline) fills the form after a review sheet; "Apply and post" fills and sends in one tap. 64-bit ARM phones only.
- **PC**: open the web page and set the passphrase in Settings. A newer posted case loads automatically when the tab is opened or brought to the front (checked at most every 10 s; unchanged checks use ETags and do not count against GitHub's rate limit). If you have edited the form since the last load, it is not overwritten: a notice says a newer case exists and "Load latest" (Alt+L) replaces it.
- Version 3.6, 20 Dec 2026.

Decision support for clinicians, not a validated diagnostic device.

## Photo reading

Screens tested by layout: Epic Workup "Labs" by Type (panels side by side), Haiku result grid, and the "Historical Data" popup.

- Only allowlisted lab labels are read (`RULES` in `ocr.js`): pH, PCO2, HCO3, base excess/deficit, Na, K, Cl, CO2/carbon dioxide, glucose, BUN, albumin, total protein, phosphorus, ionized Ca, Mg, lactate, beta-hydroxybutyrate, osmolality, ethanol. Names, MRN, dates, vitals and other labs have no matching label and are discarded.
- Multi-column views: the column nearest the label (newest in Epic) is used. If the newest cell for a row is not read, the row is skipped rather than taking an older column.
- Panel titles ("Magnesium" above "Final result | Collected") are not read as values. Lab glucose is preferred over POC glucose.
- Urine, calculated, corrected and ratio variants are excluded. "CO2" with a gas suffix (analyzer-calculated) is ignored.
- Missed decimal points: results Epic reports with decimals (pH 3 places; PCO2, HCO3, BE, K, Mg, phosphorus, albumin, total protein, lactate 1; ionized Ca, BHB 2) that OCR returns as whole numbers get the point restored ("MAGNESIUM 23" -> 2.3) and are tagged "Decimal point inserted" in the review. Values still outside the calculator's plausible range are skipped.
- Photos are read at up to 4096 px on the long side, so small decimal points survive. Fill the frame with the panel and avoid glare.
- OCR confidence: values whose ML Kit line confidence is below 0.7 are tagged "Low OCR confidence"; below 0.4 they start unchecked. Thresholds are initial guesses.
- "Copy OCR debug" in the review sheet copies the allowlisted lab rows only (label text, value text, boxes, confidence) for tuning the parser. Check it before sending.
- Gas sample type is set from the labels (", Ven" / "Venous" vs ", Art" / "Arterial") when the review row is left checked.
- Several photos merge into one case (gas screen plus chemistry screen). A second, different reading of the same lab is shown as "Also read ...".
- Filled fields are marked with an amber edge until edited. "Gas and chemistry drawn together" and BE type are not set from photos.

Tests: `node tests/ocr.test.js` (synthetic fixtures, no patient data).

## Privacy

- Photos are deleted from the app cache right after OCR and are never uploaded.
- The phone keeps the current case in app storage until Clear. Nothing is sent until Post.
- The GitHub token and passphrase are stored encrypted with an AES key held in the Android Keystore (hardware-backed where available), not in the page's storage. Values saved by v1.0 move there on first launch.
- Posted data is AES-256-GCM encrypted on the phone with a key derived from your passphrase (PBKDF2-SHA256, 310k iterations). The passphrase never leaves the device. The file lives at `data/<slot>.enc.json` on the `data` branch (created on first post). Each post is a new commit with no parent, force-written to the branch, so older encrypted cases are not kept in the branch history (GitHub may hold unreferenced commits for a while before garbage collection). The repository is public, so the ciphertext is publicly readable; the passphrase is the protection.

## Setup

1. Signing: add repository secrets `KEYSTORE_B64` (base64 of the release keystore) and `KEYSTORE_PASSWORD`. Key alias defaults to `acidbase`; set secret `KEY_ALIAS` for a keystore with another alias. Keep a backup of the keystore: APKs signed with a different key will not install over the app. Without these secrets, CI builds with a throwaway key and publishes no release.
2. Install `AcidBase.apk` from the latest Release.
3. Token: GitHub > Settings > Developer settings > Fine-grained tokens. Repository access: only `acid-base-calculator`. Permissions: Contents = Read and write. Paste it in the app's Settings with a passphrase.
4. PC: open the web page, Settings, same passphrase (no token needed).

## Age-specific reference ranges

The Age setting (years, months or days) replaces Adult/Pediatric. Blank or 19 years and over uses the adult values. Bands are in `ages.js`.

- Phosphate (CALIPER, Colantonio 2012, mg/dL): 0-14 d 5.6-10.5; 15 d-<1 y 4.8-8.4; 1-<5 y 4.3-6.8; 5-<13 y 4.1-5.9; 13-<16 y F 3.2-5.5 / M 3.5-6.2; 16-<19 y 2.9-5.0. Adult 2.5-4.5.
- Uses: assumed phosphate (band midpoint) for teaching mode and the CMP SIG estimate; hyperphosphatemia finding (band upper limit); Fencl-Stewart phosphate reference (adult 1.16 mmol/L per Figge, band midpoint in children).
- Albumin lower limit for the hypoalbuminemia finding (CALIPER BCG, g/dL): 0-14 d 3.3; 15 d-<1 y 2.8; 1-<8 y 3.8; 8-<15 y 4.1; 15-<19 y 4.0. Adult 3.5. AG correction and the Fencl albumin term keep the adult reference (4.0 g/dL, 42 g/L).
- DKA: under 18 years, ISPAD 2022 criteria (glucose > 200 mg/dL, venous pH < 7.3 or HCO3 < 18, BHB >= 3 or ketonuria >= 2+) and severity (mild, moderate pH < 7.2 or HCO3 < 10, severe pH < 7.1 or HCO3 < 5). 18 and over, 2024 adult consensus.

Uncertain cut-offs:
- Pediatric phosphate intervals differ between sources: Mayo Clinic Laboratories gives lower upper limits (for example 1-4 y 4.3-5.4 mg/dL) and none under 12 months. Intervals are analyzer-specific; CALIPER used Abbott Architect.
- Sex-partitioned bands (13-<16 y phosphate, 15-<19 y albumin) use the narrower limits because there is no sex input.
- Using the age-band phosphate midpoint as the Fencl-Stewart reference in children is an extension, not validated in pediatric studies.
- Gas, bicarbonate and anion gap thresholds stay adult; infants under 1 year have lower normal HCO3 and PCO2 (flagged in the output).

Tests: `node tests/ages.test.js`.

Created by Dr. Vamsi Balakrishnan, MD
