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
5. Say the next visit in the note (*"agli visit 5 din baad / 15 tarikh / agle somvar / kal"*) or let AshaVaani set it from the risk and visit schedule. Change it later: *"Sunita ki agli visit kal"*.
6. Say **"aaj kiske ghar jaana hai"** for today's visits, or **"aaj ki report"** for the day summary.

No microphone? Type in the box or use the sample buttons. The flow is the same.

## How it works

| Part | What it does |
|---|---|
| `public/js/app.js` | Voice loop: browser speech recognition (`hi-IN` / `en-IN`) → parse → spoken follow-up questions → spoken read-back → auto-save countdown (stop / correct / save now by voice). Hands-free mode reopens the mic after each prompt. Upcoming-visits list and spoken "who to visit today". |
| `public/js/parser.js` | Turns Devanagari, Hinglish or English speech into fields: name, visit type, pregnancy month, BP, Hb, weight (g/kg, "ढाई किलो", "सत्रह सौ ग्राम"), temperature (°C/°F), symptoms with negation ("soojan nahi"), medicines given, and the **next visit date** ("5 din baad", "15 tarikh", "agle somvar", "5 दिसंबर"). Also holds the danger-sign rules, the next-visit schedule and the read-back text. |
| `server.js` | Plain Node HTTP server. Stores visits in a JSON file in a Docker volume, **recomputes risk on the server** so stored flags always match the rules, and exports CSV. |
| `test/parser.test.js` | 22 tests covering Hindi/Hinglish parsing, negation, spoken numbers, dates, next-visit scheduling, skipped readings, follow-up merging and risk levels. |

### Danger-sign rules (decision support, not diagnosis)
- **Pregnancy:** BP ≥ 140/90 → refer today. ≥ 160/110 → very high. High BP with headache or blurred vision → emergency. Hb < 7 → severe anaemia, refer. Hb < 11 → anaemia, iron and recheck. Bleeding or fits → call 108. Reduced fetal movement → refer.
- **Newborn:** not feeding, fast breathing, fever, cold to touch → refer today. Fits → 108. Weight < 1.8 kg → SNCU. Weight < 2.5 kg → low birth weight, extra visits.

### Next visit date
- **Spoken:** "agli visit 5 din baad", "15 tarikh", "agle somvar", "kal", "5 दिसंबर", "2 hafte baad".
- **Automatic if not spoken:** danger sign → tomorrow (check the referral happened). Swelling → 2 days. Anaemia → 2 weeks. Routine pregnancy → monthly (weekly in the 9th month). Newborn → next home-based newborn care day (3, 7, 14, 21, 28, 42).
- **"Aaj kiske ghar jaana hai"** speaks today's and tomorrow's visits. The register shows overdue visits first.

### Quality checks built in
1. **Read-back before save.** Every record is spoken back first. Auto-save waits 6 seconds and pauses while she is talking. "नहीं" stops it, and an unclear reply never auto-saves.
2. **Missing-field questions.** A pregnancy visit asks for BP, a newborn visit asks for weight. "नहीं लिया" records it as not taken and flags a check, so the flow never gets stuck.
3. **Sanity ranges.** Impossible values (for example BP 900/20) are rejected, both in the parser and on the server.
4. **Deterministic rules.** Risk comes from fixed, tested thresholds, not from a language model.

## API
`GET /api/visits` · `POST /api/visits` · `PATCH /api/visits/:id` (next visit date) · `DELETE /api/visits/:id` · `DELETE /api/visits` · `GET /api/export.csv` · `GET /api/health`

## License
MIT
