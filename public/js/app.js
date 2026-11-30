/* AshaVaani front end: voice loop, follow-up questions, read-back, register. */
(function () {
  'use strict';
  const P = window.AshaParser;
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  const state = { mode: 'idle', draft: null, askField: null, visits: [], listening: false, rec: null };
  const lang = () => $('lang').value;               // hi-IN | en-IN
  const L = () => (lang() === 'en-IN' ? 'en' : 'hi');

  const MSG = {
    listening: { hi: 'सुन रही हूँ… बोलिए', en: 'Listening… speak now' },
    idle: { hi: 'माइक दबाकर विज़िट बोलिए', en: 'Tap the mic and speak the visit' },
    saved: { hi: 'सेव हो गया।', en: 'Saved.' },
    discarded: { hi: 'रद्द किया। दोबारा बोलिए।', en: 'Discarded. Please say the visit again.' },
    notUnderstood: { hi: 'समझ नहीं आया। हाँ या नहीं बोलिए, या सुधार बोलिए।', en: 'Sorry, say yes or no, or say the correction.' },
    didNotCatch: { hi: 'सुनाई नहीं दिया, दोबारा बोलिए।', en: 'I did not catch that, please repeat.' },
    remember: { hi: 'याद रखें: ', en: 'Remember: ' }
  };
  const m = (k) => MSG[k][L()];

  // ---------- speech out ----------
  function speak(text, then) {
    if (!('speechSynthesis' in window)) { if (then) then(); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang();
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang === lang()) ||
      window.speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang().slice(0, 2)));
    if (voice) u.voice = voice;
    u.rate = 0.95;
    $('mic').classList.add('speaking');
    let done = false;
    const finish = () => { if (done) return; done = true; $('mic').classList.remove('speaking'); if (then) then(); };
    u.onend = finish; u.onerror = finish;
    setTimeout(finish, 2500 + text.length * 120); // safety net if onend never fires
    window.speechSynthesis.speak(u);
  }
  // speak, then (in hands-free mode) open the mic for the answer
  function ask(text) {
    setStatus(text);
    speak(text, () => { if ($('autoListen').checked && SR) setTimeout(listen, 350); });
  }

  // ---------- speech in ----------
  function listen() {
    if (!SR) { $('nosupport').classList.remove('hidden'); return; }
    if (state.listening) { state.rec.stop(); return; }
    window.speechSynthesis && window.speechSynthesis.cancel();
    const rec = new SR();
    rec.lang = lang();
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onstart = () => { state.listening = true; $('mic').classList.add('on'); setStatus(m('listening')); };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' ';
        else interim += e.results[i][0].transcript;
      }
      $('transcript').innerHTML = esc(finalText) + '<span class="interim">' + esc(interim) + '</span>';
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        $('nosupport').textContent = 'Microphone permission was blocked. Allow it in the browser, or type below.';
        $('nosupport').classList.remove('hidden');
      }
    };
    rec.onend = () => {
      state.listening = false;
      $('mic').classList.remove('on');
      const text = finalText.trim();
      if (text) handleUtterance(text);
      else if (state.mode !== 'idle') setStatus(m('didNotCatch'));
      else setStatus(m('idle'));
    };
    state.rec = rec;
    rec.start();
  }

  // ---------- conversation state machine ----------
  function handleUtterance(text) {
    $('transcript').textContent = '“' + text + '”';
    if (state.mode === 'asking') return onAnswer(text);
    if (state.mode === 'confirm') return onConfirm(text);
    return onNote(text);
  }

  function onNote(text) {
    const intent = P.detectIntent(text);
    if (intent === 'summary') return speakSummary();
    if (intent === 'followup') return speakFollowup();
    state.draft = P.parseVisit(text);
    proceed();
  }

  function onAnswer(text) {
    state.draft = P.applyAnswer(state.draft, state.askField, text);
    proceed();
  }

  function onConfirm(text) {
    const intent = P.detectIntent(text);
    const looksLikeData = /\d/.test(P.normalise(text));
    if (intent === 'yes' && !looksLikeData) return save();
    if (intent === 'no' && !looksLikeData) return discard();
    // treat anything else with facts in it as a correction: "BP 140 by 90 tha"
    const fix = P.parseVisit(text);
    let changed = false;
    for (const k of ['bp', 'hb', 'weightKg', 'monthsPregnant', 'babyAgeDays', 'temp']) {
      if (fix[k] !== undefined) { state.draft[k] = fix[k]; changed = true; }
    }
    for (const s of fix.symptoms) if (!state.draft.symptoms.includes(s)) { state.draft.symptoms.push(s); changed = true; }
    for (const g of fix.given) if (!state.draft.given.includes(g)) { state.draft.given.push(g); changed = true; }
    if (fix.type && !state.draft.type) { state.draft.type = fix.type; changed = true; }
    if (changed) return proceed();
    ask(m('notUnderstood'));
  }

  function proceed() {
    const missing = P.missingFields(state.draft);
    renderDraft(missing);
    if (missing.length) {
      state.mode = 'asking';
      state.askField = missing[0];
      const q = P.QUESTIONS[state.askField][L()];
      $('question').textContent = '❓ ' + q;
      $('question').classList.remove('hidden');
      $('saveBtn').disabled = true;
      return ask(q);
    }
    state.mode = 'confirm';
    state.askField = null;
    $('question').classList.add('hidden');
    $('saveBtn').disabled = false;
    ask(P.readBack(state.draft, P.assessRisk(state.draft), L()));
  }

  async function save() {
    if (!state.draft || P.missingFields(state.draft).length) return;
    const res = await fetch('/api/visits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.draft) });
    if (!res.ok) { setStatus('Could not save: ' + (await res.json()).error); return; }
    const saved = await res.json();
    resetDraft();
    await loadVisits();
    const top = saved.risk.flags.filter((f) => f.level !== 'watch')[0];
    const msg = m('saved') + (top ? ' ' + m('remember') + top[L()] : '');
    setStatus('✔ ' + msg);
    speak(msg);
  }

  function discard() {
    resetDraft();
    ask(m('discarded'));
  }

  function resetDraft() {
    state.mode = 'idle'; state.draft = null; state.askField = null;
    $('draftCard').classList.add('hidden');
  }

  // ---------- rendering ----------
  const TYPE_LABEL = { anc: 'Pregnant woman (ANC) · गर्भवती', newborn: 'Newborn · नवजात' };
  const SYM_LABEL = { bleeding: 'bleeding', headache: 'headache', blurredVision: 'blurred vision', swelling: 'swelling', convulsions: 'fits', notFeeding: 'not feeding', fastBreathing: 'fast breathing', reducedMovement: 'less movement', cold: 'cold to touch' };

  function fieldChips(v, missing, compact) {
    const c = [];
    const chip = (label, val) => c.push('<span class="chip"><b>' + label + '</b>' + esc(String(val)) + '</span>');
    (missing || []).forEach((f) => c.push('<span class="chip missing">needs ' + f + '</span>'));
    if (v.name && !compact) chip('Name', v.name);
    if (v.type && !compact) chip('Visit', TYPE_LABEL[v.type]);
    if (v.monthsPregnant) chip('Month', v.monthsPregnant);
    if (v.babyAgeDays !== undefined) chip('Age', v.babyAgeDays + ' days');
    if (v.bp) chip('BP', v.bp.systolic + '/' + v.bp.diastolic);
    if (v.hb !== undefined) chip('Hb', v.hb + ' g/dL');
    if (v.weightKg !== undefined) chip('Weight', v.weightKg + ' kg');
    if (v.temp) chip('Temp', v.temp.celsius ? v.temp.celsius + ' °C' : 'fever');
    if (v.symptoms && v.symptoms.length) chip('Symptoms', v.symptoms.map((s) => SYM_LABEL[s] || s).join(', '));
    if (v.given && v.given.length) chip('Given', v.given.join(', '));
    return '<div class="fields">' + c.join('') + '</div>';
  }
  function flagsHtml(risk) {
    if (!risk.flags.length) return '<div class="flag normal">✓ No danger signs · कोई खतरे का संकेत नहीं</div>';
    return risk.flags.map((f) => '<div class="flag ' + f.level + '">' + (f.level === 'emergency' ? '🚨 ' : f.level === 'urgent' ? '⚠️ ' : '• ') +
      esc(f.en) + '<small>' + esc(f.hi) + '</small></div>').join('');
  }
  function renderDraft(missing) {
    const wasHidden = $('draftCard').classList.contains('hidden');
    $('draftCard').classList.remove('hidden');
    if (wasHidden && window.innerWidth < 700) $('draftCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('draft').innerHTML = fieldChips(state.draft, missing) + (missing.length ? '' : flagsHtml(P.assessRisk(state.draft)));
  }

  function isToday(iso) { return new Date(iso).toDateString() === new Date().toDateString(); }
  function renderVisits() {
    const today = state.visits.filter((v) => isToday(v.createdAt));
    const count = (lvl) => today.filter((v) => v.risk.level === lvl).length;
    $('stats').innerHTML = [
      ['', today.length, 'visits today'], ['red', count('emergency'), 'emergency'], ['orange', count('urgent'), 'refer today'], ['', count('watch'), 'watch']
    ].map(([cls, n, l]) => '<div class="stat ' + cls + '"><div class="n">' + n + '</div><div class="l">' + l + '</div></div>').join('');

    const fu = state.visits.filter((v) => v.risk.level !== 'normal')
      .sort((a, b) => P.LEVEL_RANK[b.risk.level] - P.LEVEL_RANK[a.risk.level]);
    $('followup').innerHTML = fu.length ? fu.map(visitHtml).join('') : '<p class="empty">No one flagged yet.</p>';
    $('visits').innerHTML = state.visits.length ? state.visits.map(visitHtml).join('') : '<p class="empty">No visits yet. Tap the mic or try a sample above.</p>';
  }
  function visitHtml(v) {
    const time = new Date(v.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const flags = v.risk.flags.map((f) => esc(f.en)).join(' · ') || 'No danger signs';
    return '<div class="visit"><span class="dot ' + v.risk.level + '"></span><div class="body"><b>' + esc(v.name) + '</b> — ' +
      (v.type === 'anc' ? 'ANC' : 'Newborn') + ' <span class="meta">' + time + '</span>' + fieldChips(v, null, true) +
      '<div class="meta">' + flags + '</div></div><button class="del" data-del="' + v.id + '" title="Delete">✕</button></div>';
  }

  async function loadVisits() {
    try { state.visits = await (await fetch('/api/visits')).json(); } catch { state.visits = []; }
    renderVisits();
  }

  // ---------- spoken summaries ----------
  function speakSummary() {
    const today = state.visits.filter((v) => isToday(v.createdAt));
    const high = today.filter((v) => v.risk.level === 'emergency' || v.risk.level === 'urgent');
    const hi = L() === 'hi';
    let s = hi ? 'आज ' + today.length + ' विज़िट हुईं। ' : today.length + ' visits today. ';
    if (high.length) {
      s += hi ? high.length + ' मरीज़ों को आज ही रेफ़र करना है: ' : high.length + ' to refer today: ';
      s += high.map((v) => v.name + ', ' + v.risk.flags[0][L()]).join('. ');
    } else s += hi ? 'कोई हाई रिस्क मरीज़ नहीं।' : 'No high-risk patients.';
    setStatus(s); speak(s);
  }
  function speakFollowup() {
    const fu = state.visits.filter((v) => v.risk.level !== 'normal')
      .sort((a, b) => P.LEVEL_RANK[b.risk.level] - P.LEVEL_RANK[a.risk.level]).slice(0, 5);
    const hi = L() === 'hi';
    const s = fu.length ? (hi ? 'पहले इनसे मिलें: ' : 'Visit these first: ') + fu.map((v) => v.name + ', ' + v.risk.flags[0][L()]).join('. ')
      : (hi ? 'किसी का फ़ॉलो-अप बाकी नहीं।' : 'No follow-ups pending.');
    setStatus(s); speak(s);
  }

  // ---------- helpers & wiring ----------
  function setStatus(t) { $('status').textContent = t; }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  $('mic').addEventListener('click', listen);
  $('typeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('typeInput').value.trim();
    if (t) { $('typeInput').value = ''; handleUtterance(t); }
  });
  document.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => { resetDraft(); handleUtterance(b.dataset.sample); }));
  $('saveBtn').addEventListener('click', save);
  $('discardBtn').addEventListener('click', discard);
  $('speakSummary').addEventListener('click', speakSummary);
  $('clearAll').addEventListener('click', async () => {
    if (!confirm('Delete all visits?')) return;
    await fetch('/api/visits', { method: 'DELETE' }); loadVisits();
  });
  $('visits').addEventListener('click', delHandler);
  $('followup').addEventListener('click', delHandler);
  async function delHandler(e) {
    const id = e.target.dataset && e.target.dataset.del;
    if (!id) return;
    await fetch('/api/visits/' + id, { method: 'DELETE' }); loadVisits();
  }
  $('lang').addEventListener('change', () => setStatus(m('idle')));

  if (!SR) $('nosupport').classList.remove('hidden');
  if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = () => {};
  loadVisits();
})();
