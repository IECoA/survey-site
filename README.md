# Internal Mobile Design Screening Survey

Zero-build, mobile-first static web app for running the internal office screening survey at true 390 px native phone scale, backed directly by your private Google Sheet in Google Drive (`02 Sources and Research`).

## What's Built In
- **Desktop → Phone QR guardrail:** Anyone opening the link on a laptop (`> 560 px`) sees a clean QR code (*«Откройте опрос на телефоне»*) with a fallback that locks desktop viewing inside a 390 px mobile frame.
- **Balanced 7-way Williams Latin-square rotation (14 sequences):** Automatically assigns balanced display orders via Google Apps Script (`GET ?action=next_slot`), so across 7–14 colleagues every variant `01`–`07` gets equal first-screen exposure for Q2 and balanced neighbor order.
- **Blind neutral numbering (`1`–`7`):** Respondents see sequential labels `1`–`7` in their assigned order while Google Sheets records the real Figma IDs (`01`–`07`) plus a display-number decoding legend for Q5 comments.
- **True(-ish) 8-second first-impression test (Q2):** Preloads and decodes Screen #1 before starting the 8-second timer, allows scrolling during the 8s reveal, then hides the screen before asking what the store sells.
- **Full-width browsing + validated voting (Q3–Q5):** Requires viewing all 7 screens before voting, enforces exactly 2 picks in Q3, disables Q3 picks in Q4, includes full-screen zoom modals on every card, and reminds respondents of their Top-2 / Weakest-1 picks right above the Q5 comment box.
- **Privacy & instant tallying:** Raw responses stay strictly in your Google Sheet (`raw_responses`), and `anonymized_summary` auto-rebuilds on every submission with Designers vs. General Staff splits ready to paste into your research notes.

---

## 1. Local Preview (Optional)
No Node.js or build step required. Run Python's built-in static server from this folder:

```powershell
python -m http.server 8000
```

Then open `http://localhost:8000` in your browser.
Helpful testing URL flags:
- `?desktop=1` — skip the QR screen and open directly inside the 390 px desktop frame
- `?reset=1` — clear local draft / "already submitted" lock for repeat testing
- `?slot=0` … `?slot=13` — test any specific Latin-square order

While `appsScriptUrl` in `config.js` is empty, submitting runs in **local dry-run mode** and prints the exact JSON payload to the browser console.

---

## 2. Connect Google Sheets (`02 Sources and Research`)
1. Open your Google Drive folder **`02 Sources and Research`** and create a new Google Sheet (e.g. `V3 Office Screening Survey — Responses`).
2. In the Sheet menu, click **Extensions → Apps Script**.
3. Delete any default code, paste the entire contents of `apps-script/Code.gs`, and press **Ctrl+S** to save.
4. In the Apps Script toolbar, select `setupSheets` from the function dropdown and click **Run** (approve Google's permission prompt once). This creates `raw_responses` and `anonymized_summary`.
5. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy** and copy the **Web app URL** (ends with `/exec`).
6. Open `config.js` in this folder and paste that URL into `appsScriptUrl`:
   ```js
   appsScriptUrl: 'https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec',
   ```

---

## 3. Publish on GitHub Pages (~2 Minutes)
1. Create a new GitHub repository (e.g. `retail-internal-survey`) — **Public** (or Private if your GitHub plan supports private Pages).
2. Push this folder to the `main` branch:
   ```powershell
   git init
   git add .
   git commit -m "Initial internal mobile screening survey"
   git branch -M main
   git remote add origin https://github.com/<your-username>/retail-internal-survey.git
   git push -u origin main
   ```
3. In GitHub, open **Settings → Pages**:
   - Source: **Deploy from a branch**
   - Branch: **`main`** / **`/(root)`**
   - Click **Save**.
4. Within ~1 minute your live survey URL will be ready at:
   `https://<your-username>.github.io/retail-internal-survey/`

---

## 4. Quick Pre-Launch QA Checklist
1. Open the live URL on a **laptop** → verify the QR code scans with your phone camera.
2. Complete one full run on an **iPhone (Safari)** and one on an **Android (Chrome)** (use `?reset=1` if testing twice on the same phone).
3. Verify both rows appear in `raw_responses` and aggregate cleanly in `anonymized_summary`.
4. Before sending to colleagues:
   - Delete your test rows from `raw_responses` (keep row 1 headers).
   - In Apps Script, run **`resetSlotCounter`** and **`rebuildSummary`** once so respondent #1 starts cleanly at Latin-square slot 0.

---

## Reusing for Stage 2.3
1. Replace PNGs in `variants/`.
2. Update `surveyId` (e.g. `stage-2.3-finalists`), `variants`, `latinSquareOrders`, and copy in `config.js`.
3. Update `VARIANT_IDS` in `apps-script/Code.gs` if the number of variants changes (and re-deploy a new version in Apps Script).
