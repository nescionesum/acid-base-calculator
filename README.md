# Acid-Base Calculator

Single-page acid-base workup: traditional (Henderson-Hasselbalch, Winter's, anion gap, delta-delta) and Stewart (SIDa, SIDe, SIG, Fencl-Stewart base excess partitioning), with osmolar gap and 2024 consensus DKA criteria.

- **Web page** (repository root, GitHub Pages): https://nescionesum.github.io/acid-base-calculator/. Nothing typed is stored. Settings (passphrase) are kept in the browser's local storage.
- **Android app** (`android/`): the same page in a WebView. Take a photo of an Epic lab screen, pick screenshots, or share images to Acid-Base from any app's share sheet (Haiku, gallery). On-device OCR (ML Kit, bundled model, offline) fills the form after a review sheet; "Apply and post" fills and sends in one tap. 64-bit ARM phones only.
- **PC**: open the web page and set the passphrase in Settings. A newer posted case loads automatically when the tab is opened or brought to the front (checked at most every 10 s; unchanged checks use ETags and do not count against GitHub's rate limit). If you have edited the form since the last load, it is not overwritten: a notice says a newer case exists and "Load latest" (Alt+L) replaces it.
- Version 3.5, 18 Dec 2026.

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

## Future work

- Patient age block: replace the Adult/Pediatric setting with an age input and use it to select age-specific reference bands for labs (phosphate default, hyperphosphatemia cutoff, Fencl-Stewart phosphate reference, others as applicable). Pediatric bands not yet researched.

Created by Dr. Vamsi Balakrishnan, MD
