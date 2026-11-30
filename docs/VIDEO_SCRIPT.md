# AshaVaani: 3-minute demo video script

**Setup:** Chrome on a laptop, microphone allowed, app at http://localhost:3000 (or your live link). Click "Clear demo data" first. Record with OBS, Loom or the Windows Game Bar (Win+Alt+R) **with system audio on**, so the app's spoken replies are heard. Upload to YouTube as **Unlisted**.

---

**0:00–0:25 · Problem (talk over the app's home screen)**
> "India has about 10 lakh ASHA workers. They visit pregnant women and newborns at home, take the BP, check haemoglobin and weigh babies. All of it goes into paper registers, usually written up at night. So a dangerous BP reading can sit in a notebook instead of getting the mother referred the same day. AshaVaani lets the ASHA just speak the visit."

**0:25–1:15 · Main demo: high-risk pregnancy (live voice)**
1. Click the mic and say clearly:
   *"Sunita Devi, saat mahine pregnant, BP 150 by 100, Hb 6 point 8, iron ki goli di."*
2. Let the app speak its read-back with the danger signs, ending in "सेव करूँ?".
3. Say **"हाँ"** (hands-free mode opens the mic automatically).
> "It understood Hinglish, pulled out every reading, flagged high BP and severe anaemia, and saved only after I confirmed."

**1:15–1:50 · Missing information plus a correction**
1. Mic: *"Anita, paanch mahine pregnant, iron di."*
2. App asks: **"बीपी कितना था?"**. Answer: *"150 by 100, aur sir dard bhi hai."*
3. Show the 🚨 emergency flag (high BP with headache). Say **"हाँ"**.
> "If something essential is missing, it asks out loud instead of saving an incomplete record."

**1:50–2:20 · Newborn visit in Hindi**
1. Switch the language to Hindi if needed. Mic: *"पूजा का बच्चा पाँच दिन का, वज़न सत्रह सौ ग्राम, दूध नहीं पी रहा।"*
   (If recognition stumbles, click the "Newborn" sample button and say so. That's fine.)
2. Show "not feeding → refer today" and "very low weight → SNCU". Say **"हाँ"**.

**2:20–2:45 · Day summary**
1. Mic: *"Aaj ki report."* The app speaks the visit count and who to refer first.
2. Scroll to "Follow up first" and show the ranked list and the CSV button.

**2:45–3:00 · Close**
> "Everything runs with one command, docker compose up, with no API keys. The danger signs come from fixed, tested thresholds, not guesses, and nothing is saved without a spoken yes. AshaVaani: she speaks once, the register fills itself, and no danger sign waits until tonight."

---

**Tips:** Speak a little slower than normal and say numbers clearly ("one fifty by hundred" also works). Do one practice run before recording. Keep the whole video under 3:00.
