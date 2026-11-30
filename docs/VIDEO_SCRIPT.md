# AshaVaani: 3-minute demo video script

**Setup:** Chrome, microphone allowed, the app open (your Render link, or http://localhost:3000). Click "Clear demo data" first and leave both checkboxes ticked (Hands-free, Auto-save). Record with OBS, Loom or the Windows Game Bar (Win+Alt+R) **with system audio on**, so the app's spoken replies are heard. Upload to YouTube as **Unlisted**.

---

**0:00–0:20 · Problem (talk over the home screen)**
> "India has about 10 lakh ASHA workers. They visit pregnant women and newborns at home and record everything in paper registers, usually at night. A dangerous BP reading can sit in a notebook, and follow-up visits get forgotten. AshaVaani lets the ASHA just speak the visit."

**0:20–1:05 · High-risk pregnancy: speak, read back, auto-save (live voice)**
1. Tap the mic and say:
   *"Sunita Devi, saat mahine pregnant, BP 150 by 100, Hb 6 point 8, iron ki goli di."*
2. Because she is **not healthy**, the app asks: *"बीपी ज़्यादा है… अगली विज़िट कब करेंगी? सुझाव: कल"*. Answer: **"कल"**.
3. It reads back the danger signs and the date. **Say nothing**, and let the green countdown save it by itself.
> "It understood Hinglish and flagged high BP and severe anaemia. Because she's not healthy, the ASHA decides the next visit, and the app suggests tomorrow from the guidelines. A healthy mother or baby is scheduled automatically from the official ASHA schedule."

**1:05–1:40 · Missing BP, without getting stuck**
1. Mic: *"Anita, paanch mahine pregnant, iron di."*
2. The app asks: **"बीपी कितना था?"**. Answer: **"नहीं लिया"** (not taken).
3. "BP not taken" is flagged, so the app asks when she'll visit next. Say **"ठीक है"** to accept the suggestion. It auto-saves.
> "If a reading wasn't taken, it doesn't get stuck. It notes it and reminds her to get it checked."

**1:40–2:10 · Next visit by voice, and a correction**
1. Mic: *"रीना कुमारी, सात महीने की गर्भवती, बीपी 120 बाय 80, अगली विज़िट 15 तारीख।"*
2. While the countdown runs, say: *"agli visit kal"*. The date changes and it reads back again. Say **"हाँ"**.
3. Mic: *"Sunita ki agli visit parson."* The date updates for an existing patient.

**2:10–2:40 · The day plan**
1. Mic: *"Aaj kiske ghar jaana hai?"* It speaks today's and tomorrow's visits.
2. Mic: *"Aaj ki report."* It speaks the day summary and who to refer.
3. Scroll to **Upcoming visits** and **Follow up first**.

**2:40–3:00 · Close**
> "It runs with one command, docker compose up, with no API keys. The danger signs and visit schedule come from fixed, tested rules, not guesses, and every record is read back before it's saved. AshaVaani: she speaks once, the register fills itself, and no mother or baby is forgotten."

---

**Tips:** Speak a little slower than normal and say numbers clearly. If voice stumbles on a line, use the sample buttons and keep going. Do one practice run, and keep the video under 3:00.
