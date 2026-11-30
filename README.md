# AshaVaani · आशा वाणी

**A voice-first visit register for ASHA health workers.**
The ASHA speaks the home visit in Hindi, Hinglish or English. AshaVaani fills in a structured record, asks out loud for anything missing, reads the record back, **saves it automatically**, flags danger signs such as high BP in pregnancy, severe anaemia or a newborn who is not feeding, and **sets the next visit date by voice**, so the right mother or baby is referred **today** and nobody is forgotten.

> Theme: **Healthcare access** · Scaler × Wispr Flow hackathon, "India Runs on Voice"
> Built by **Divyansh Choubey** (solo)

## Run it

```bash
docker compose up --build
```

Open **http://localhost:3000** in **Chrome or Edge** and allow the microphone.

- No API keys and no `.env` are needed. `.env.example` lists the optional settings.
- Without Docker: `node server.js` (Node 18+, no npm install needed).
- Tests: `node --test`

## Try it

1. Tap the mic and say:
   *"Sunita Devi, saat mahine pregnant, BP 150 by 100, Hb 6 point 8, iron ki goli di"*
2. AshaVaani reads back the record plus *"बीपी ज़्यादा है - आज ही पीएचसी भेजें… अगली विज़िट: कल"* and **saves automatically after 6 seconds**.
3. Say **"नहीं / ruko"** to stop, **"हाँ"** to save at once, or speak a correction: *"BP 140 by 90 tha"*, *"agli visit 15 tarikh"*.
4. Leave something out (for example the BP) and it asks: **"बीपी कितना था?"** Say the reading, or **"नहीं लिया"** if it was not measured. It never gets stuck: after 2 unclear answers it moves on and flags "BP not taken".
5. **Next visit:** for a healthy mother or baby it is set by the routine ASHA schedule. If there is any danger sign, AshaVaani suggests a date and **the ASHA decides**: *"अगली विज़िट कब करेंगी? सुझाव: कल"*. She answers *"कल"*, *"3 दिन बाद"*, *"सोमवार"* or *"ठीक है"*. She can also say a date in the note (*"agli visit 15 tarikh"*) or change it later (*"Sunita ki agli visit kal"*).
6. Say **"aaj kiske ghar jaana hai"** for today's visits, or **"aaj ki report"** for the day summary.

No microphone? Type in the box or use the sample buttons. The flow is the same.

## How it works

| Part | What it does |
|---|---|
| `public/js/dates.js` | Calendar-day helpers and spoken/printed dates ("कल, मंगलवार, 1 दिसंबर"). Dates are stored as `YYYY-MM-DD`, so they never shift with time zones. |
| `public/js/care.js` | **Clinical rules only**: danger signs for pregnancy and newborns, and the next-visit schedule, with sources. Kept separate from language so a health expert can review it alone. |
| `public/js/parser.js` | **Language only**: understands Devanagari, Hinglish and English exactly as Chrome writes it ("120 बाई 80", "बेबी का वेट 2 किलो 800 ग्राम", "डेढ़ सौ बटा सौ", "agli visit 15 tarikh"), with negation ("soojan nahi"). Builds the questions and the spoken read-back. |
| `public/js/app.js` | The voice loop: listen → ask for missing facts → next visit (routine, or asked) → read back → auto-save. Hands-free, never asks the same question three times, survives Chrome's speech quirks. |
| `server.js` | Plain Node HTTP server, no dependencies. Validates every field, **recomputes risk on the server**, stores visits in a JSON file (atomic writes) and exports CSV. |
| `test/` | **35 tests**: 28 for language and care rules (`parser.test.js`), 7 for the API (`api.test.js`). Run `node --test`. |

### Next visit: healthy vs. not healthy
- **Healthy mother or baby (no danger sign):** the routine ASHA schedule sets the date automatically.
  - Pregnancy: monthly home visit, weekly in the 9th month (birth preparedness).
  - Newborn, HBNC: days **3, 7, 14, 21, 28, 42** after a facility birth. A home birth adds **day 1**.
  - Young child, HBYC: **3, 6, 9, 12, 15 months**.
- **Not healthy (any danger sign):** the ASHA decides. AshaVaani suggests the guideline follow-up (danger sign or referral → tomorrow, swelling → 2 days, anaemia → 2 weeks…) and asks *"अगली विज़िट कब करेंगी?"*. She says a day or "ठीक है". If she can't be understood twice, the suggestion is used and she can change it later.

### Danger-sign rules (decision support, not diagnosis)
- **Pregnancy:** bleeding or fits → call 108. BP ≥ 140/90 → refer today (≥ 160/110 very high). High BP with headache or blurred vision → emergency. Water leaking, severe abdominal pain, difficulty breathing, reduced baby movement → refer today. Hb < 7 → severe anaemia, refer. Hb < 11 → anaemia, iron, check in 2 weeks. Swelling, fever, twins, BP not taken → watch.
- **Newborn:** fits → 108. Not feeding, fast or difficult breathing, chest indrawing, lethargy, jaundice, fever ≥ 37.5 °C, too cold (< 35.5 °C) → refer today. Weight < 1.8 kg → SNCU. Weight < 2.5 kg → low birth weight, extra visits. Cord red or pus, vomiting, weight not taken → watch.

### Sources
- Home Based Newborn Care (HBNC), MoHFW: https://hbnc-hbyc.mohfw.gov.in/about/hbnc
- Home Based Care for Young Child (HBYC), MoHFW + MWCD: https://hbnc-hbyc.mohfw.gov.in/about/hbyc
- PMSMA, high-risk pregnancy follow-up: https://pmsma.mohfw.gov.in/about-scheme/

### Date phrases understood
"agli visit 5 din baad", "15 tarikh", "agle somvar", "kal", "parson", "5 दिसंबर", "2 hafte baad", "एक हफ्ते बाद". **"Aaj kiske ghar jaana hai"** speaks today's and tomorrow's visits, and the register lists overdue visits first.

### Quality checks built in
1. **Read-back before save.** Every record is spoken back first. Auto-save waits 6 seconds and pauses while she is talking. "नहीं" stops it, and an unclear reply never auto-saves.
2. **Missing-field questions.** A pregnancy visit asks for BP, a newborn visit asks for weight. "नहीं लिया" records it as not taken and flags a check, so the flow never gets stuck.
3. **Sanity ranges.** Impossible values (for example BP 900/20) are rejected, both in the parser and on the server.
4. **Deterministic rules.** Risk comes from fixed, tested thresholds, not from a language model.

## API
`GET /api/visits` · `POST /api/visits` · `PATCH /api/visits/:id` (next visit date) · `DELETE /api/visits/:id` · `DELETE /api/visits` · `GET /api/export.csv` · `GET /api/health`

## License
MIT
