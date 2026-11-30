/* AshaVaani front end: voice loop, follow-up questions, read-back, auto-save, visit schedule. */
(function () {
  'use strict';
  const P = window.AshaParser;
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const AUTO_SAVE_SECONDS = 6;

  const state = {
    mode: 'idle', draft: null, askField: null, visits: [], listening: false, rec: null,
    heard: false, dropNextResult: false, countdown: null, saving: false, lastSaved: null, tries: {}
  };
  const lang = () => $('lang').value;               // hi-IN | en-IN
  const L = () => (lang() === 'en-IN' ? 'en' : 'hi');
  const handsFree = () => $('autoListen').checked && !!SR;
  const autoSave = () => $('autoSave').checked;

  const MSG = {
    listening: { hi: 'सुन रही हूँ… बोलिए', en: 'Listening… speak now' },
    idle: { hi: 'माइक दबाकर विज़िट बोलिए', en: 'Tap the mic and speak the visit' },
    saved: { hi: 'सेव हो गया।', en: 'Saved.' },
    discarded: { hi: 'रद्द किया। दोबारा बोलिए।', en: 'Discarded. Please say the visit again.' },
    notUnderstood: { hi: 'समझ नहीं आया। हाँ या नहीं बोलिए, या सुधार बोलिए।', en: 'Sorry, say yes or no, or say the correction.' },
    didNotCatch: { hi: 'सुनाई नहीं दिया, दोबारा बोलिए।', en: 'I did not catch that, please repeat.' },
    remember: { hi: 'याद रखें: ', en: 'Remember: ' },
    nextVisit: { hi: 'अगली विज़िट ', en: 'Next visit ' },
    noPatient: { hi: 'यह मरीज़ रजिस्टर में नहीं मिला।', en: 'I could not find this patient in the register.' }
  };
  const m = (k) => MSG[k][L()];

  // ---------- speech out ----------
  let speakSeq = 0;   // only the latest utterance may run its "then" callback
  function speak(text, then) {
    const id = ++speakSeq;
    if (!('speechSynthesis' in window)) { if (then) then(); return; }
    const synth = window.speechSynthesis;
    synth.cancel();
    synth.resume();
    const voices = synth.getVoices();
    const voice = voices.find((v) => v.lang === lang()) || voices.find((v) => v.lang.startsWith(lang().slice(0, 2)));
    // Chrome's online voices stop after ~15 s and never fire "end", so speak sentence by sentence
    const parts = String(text).split(/(?<=[.।?!])\s+/).filter((x) => x.trim());
    $('mic').classList.add('speaking');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (id !== speakSeq) return;
      $('mic').classList.remove('speaking');
      if (then) then();
    };
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = lang();
      if (voice) u.voice = voice;
      u.rate = 0.95;
      if (i === parts.length - 1) { u.onend = finish; u.onerror = finish; }
      synth.speak(u);
    });
    if (!parts.length) finish();
    setTimeout(finish, 2500 + text.length * 90); // safety net if the voice never reports "end"
  }
  // speak; then run `after` and (in hands-free mode) open the mic for the answer
  function ask(text, after) {
    setStatus(text);
    speak(text, () => {
      if (after) after();
      if (handsFree()) setTimeout(() => { if (!state.listening) listen(); }, 350);
    });
  }

  // ---------- speech in ----------
  function listen() {
    if (!SR) { $('nosupport').classList.remove('hidden'); return; }
    if (state.listening) {                 // tapping while the mic is open: finish only if she already spoke
      if (state.heard) stopListening(false);
      return;
    }
    speakSeq++;
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    $('mic').classList.remove('speaking');
    const rec = new SR();
    rec.lang = lang();
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    let interimText = '';
    rec.onstart = () => { state.listening = true; $('mic').classList.add('on'); if (!state.countdown) setStatus(m('listening')); };
    rec.onresult = (e) => {
      state.heard = true;   // pauses the auto-save countdown while she is talking
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' ';
        else interim += e.results[i][0].transcript;
      }
      interimText = interim;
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
      state.heard = false;
      $('mic').classList.remove('on');
      if (state.dropNextResult) { state.dropNextResult = false; return; }
      // some phones never mark the last words as final: use what was heard
      const text = finalText.trim() || interimText.trim();
      if (text) return handleUtterance(text);
      if (state.countdown) return renderCountdown();             // silence during auto-save is fine
      if (state.mode === 'asking') {
        if (handsFree() && !state.relistened) {                  // ask once more and reopen the mic
          state.relistened = true;
          return ask(m('didNotCatch'));
        }
        return setStatus(m('didNotCatch') + ' 🎤');
      }
      if (state.mode === 'idle') setStatus(state.lastResult || m('idle'));   // keep the last result on screen
    };
    state.rec = rec;
    try { rec.start(); } catch (e) { state.listening = false; }
  }
  function stopListening(drop) {
    if (!state.listening || !state.rec) return;
    if (drop) state.dropNextResult = true;
    try { if (drop) state.rec.abort(); else state.rec.stop(); } catch (e) { /* already stopped */ }
  }

  // ---------- conversation state machine ----------
  function handleUtterance(text) {
    stopCountdown();
    state.lastResult = null;
    $('transcript').textContent = '“' + text + '”';
    if (state.mode === 'asking') return onAnswer(text);
    if (state.mode === 'confirm') return onConfirm(text);
    return onNote(text);
  }

  function onNote(text) {
    const intent = P.detectIntent(text);
    if (intent === 'summary') return speakSummary();
    if (intent === 'followup') return speakFollowup();
    if (intent === 'due') return speakDue();
    const v = P.parseVisit(text);
    if (P.isScheduleOnly(v)) {
      // "Sunita ki agli visit kal" -> change the date of an existing patient,
      // or, with no name, of the visit that was just saved
      const target = v.name ? findPatient(v.name) : recentSave();
      if (target) return setNextVisit(target, v.nextVisit);
      if (!v.name) return ask(m('noPatient'));
    }
    state.draft = v;
    state.tries = {};
    proceed();
  }

  // answer to a follow-up question; never loop forever on the same question
  function onAnswer(text) {
    const field = state.askField;
    state.lastHeard = text;
    state.draft = P.applyAnswer(state.draft, field, text);
    if (!P.isAnswered(state.draft, field)) {
      state.tries[field] = (state.tries[field] || 0) + 1;
      if (state.tries[field] >= 2) {
        // never ask the same thing a third time:
        // BP / weight may simply not have been measured -> mark "not taken" (flagged for a check);
        // next visit -> use the guideline suggestion (she can still change it by voice)
        if (field === 'bp' || field === 'weight') state.draft = P.skipField(state.draft, field);
        if (field === 'nextVisit') state.draft = P.acceptSuggestion(state.draft, 'suggested');
      }
    }
    proceed();
  }

  // apply facts spoken during confirmation ("BP 140 by 90 tha", "agli visit 15 tarikh")
  function applyCorrection(text) {
    const fix = P.parseVisit(text);
    const d = state.draft;
    let changed = false;
    for (const k of ['bp', 'hb', 'weightKg', 'monthsPregnant', 'babyAgeDays', 'temp']) {
      if (fix[k] !== undefined) { d[k] = fix[k]; changed = true; }
    }
    if (fix.bp) delete d.bpSkipped;
    if (fix.weightKg !== undefined) delete d.weightSkipped;
    for (const s of fix.symptoms) if (!d.symptoms.includes(s)) { d.symptoms.push(s); changed = true; }
    for (const g of fix.given) if (!d.given.includes(g)) { d.given.push(g); changed = true; }
    if (fix.type && !d.type) { d.type = fix.type; changed = true; }
    if (fix.nextVisit) { d.nextVisit = fix.nextVisit; d.nextVisitSource = 'spoken'; delete d.nextVisitReason; changed = true; }
    return changed;
  }

  function onConfirm(text) {
    const intent = P.detectIntent(text);
    const changed = applyCorrection(text);
    if (intent === 'yes') return save();          // "haan, agli visit kal" saves with the new date
    if (intent === 'no' && !changed) return discard();
    if (changed) return proceed();                // read the corrected record back again
    ask(m('notUnderstood'));                      // unclear answer: never auto-save on a guess
  }

  // The conversation: ask for missing facts, then the next visit (healthy -> routine schedule,
  // not healthy -> the ASHA decides), then read back and save.
  function proceed() {
    stopCountdown();
    const missing = P.missingFields(state.draft);
    if (missing.length) return askField(missing[0], missing);
    const plan = P.scheduleNextVisit(state.draft);
    state.draft = plan.visit;
    if (plan.askAsha) return askField('nextVisit', []);
    renderDraft([]);
    state.mode = 'confirm';
    state.askField = null;
    $('question').classList.add('hidden');
    $('saveBtn').disabled = false;
    ask(P.readBack(state.draft, P.assessRisk(state.draft), L(), { autoSave: autoSave() }), startCountdown);
  }
  function askField(field, missing) {
    state.mode = 'asking';
    state.askField = field;
    state.relistened = false;
    const retry = !!state.tries[field];
    const q = field === 'nextVisit' ? P.nextVisitQuestion(state.draft, L(), retry) : (retry ? P.RETRY : P.QUESTIONS)[field][L()];
    renderDraft(missing);
    renderQuestion(field, q);
    $('saveBtn').disabled = true;
    ask(q);
  }

  // ---------- auto-save countdown ----------
  function startCountdown() {
    stopCountdown();
    if (!autoSave() || state.mode !== 'confirm') return;
    state.countdown = { left: AUTO_SAVE_SECONDS };
    renderCountdown();
    state.countdown.timer = setInterval(() => {
      const c = state.countdown;
      if (!c || state.mode !== 'confirm') return stopCountdown();
      if (state.listening && state.heard) return;      // she is talking: wait for her
      c.left -= 1;
      if (c.left <= 0) { stopCountdown(); stopListening(true); save(); return; }
      renderCountdown();
    }, 1000);
  }
  function stopCountdown() {
    if (state.countdown) clearInterval(state.countdown.timer);
    state.countdown = null;
    renderCountdown();
  }
  function renderCountdown() {
    const c = state.countdown;
    $('countdown').classList.toggle('hidden', !c);
    $('saveBtn').textContent = c ? '✔ Save now · हाँ (' + c.left + ')' : '✔ Save · हाँ';
    if (!c) return;
    $('countdownFill').style.width = (100 * c.left / AUTO_SAVE_SECONDS) + '%';
    $('countdownText').textContent = L() === 'hi'
      ? c.left + ' सेकंड में अपने आप सेव होगा · रोकने के लिए “नहीं” या “रुको” बोलिए'
      : 'Auto-saving in ' + c.left + ' s · say “no” or “stop” to stop';
  }

  async function save() {
    stopCountdown();
    if (state.saving || !state.draft || P.missingFields(state.draft).length) return;
    state.saving = true;
    let saved;
    try {
      const res = await fetch('/api/visits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.draft) });
      if (!res.ok) { setStatus('Could not save: ' + (await res.json()).error); return; }
      saved = await res.json();
    } catch (e) {
      setStatus('Could not save: ' + e.message);
      return;
    } finally {
      state.saving = false;
    }
    resetDraft();
    state.lastSaved = { id: saved.id, at: Date.now() };
    await loadVisits();
    const top = saved.risk.flags.filter((f) => f.level !== 'watch')[0];
    let msg = m('saved');
    if (saved.nextVisit) msg += ' ' + m('nextVisit') + P.formatDate(saved.nextVisit, L()) + '.';
    if (top) msg += ' ' + m('remember') + top[L()];
    setStatus('✔ ' + msg);
    state.lastResult = '✔ ' + msg;
    // hands-free: listen once more for the next visit, a new date, or a command
    speak(msg, () => { if (handsFree()) setTimeout(() => { if (!state.listening && state.mode === 'idle') listen(); }, 350); });
  }

  // the question box also offers tap answers, so nobody gets stuck on one question
  const QUICK = {
    type: [['गर्भवती', 'Pregnant · गर्भवती'], ['नवजात', 'Newborn · नवजात']],
    bp: [['नहीं लिया', 'BP not taken · नहीं लिया']],
    weight: [['नहीं लिया', 'Weight not taken · नहीं लिया']],
    nextVisit: [['ठीक है', '✓ Suggested · ठीक है'], ['कल', 'Tomorrow · कल'], ['3 दिन बाद', 'In 3 days · 3 दिन बाद'], ['1 हफ्ते बाद', 'In a week · 1 हफ्ते बाद']]
  };
  function renderQuestion(field, q) {
    const heard = state.tries[field] && state.lastHeard ? '<div class="heard">🎤 सुना / heard: “' + esc(state.lastHeard) + '”</div>' : '';
    $('question').innerHTML = '❓ ' + esc(q) + heard + (QUICK[field] ? '<div class="quick">' +
      QUICK[field].map(([say, label]) => '<button data-say="' + esc(say) + '">' + esc(label) + '</button>').join('') + '</div>' : '');
    $('question').classList.remove('hidden');
  }

  function discard() {
    resetDraft();
    ask(m('discarded'));
  }

  function resetDraft() {
    stopCountdown();
    state.mode = 'idle'; state.draft = null; state.askField = null; state.tries = {};
    $('draftCard').classList.add('hidden');
  }

  // ---------- schedule by voice ----------
  function findPatient(name) {
    const n = name.toLowerCase().trim();
    const first = n.split(' ')[0];
    return state.visits.find((x) => x.name.toLowerCase() === n) ||
      state.visits.find((x) => x.name.toLowerCase().split(' ')[0] === first) || null;
  }
  function recentSave() {
    if (!state.lastSaved || Date.now() - state.lastSaved.at > 10 * 60 * 1000) return null;
    return state.visits.find((x) => x.id === state.lastSaved.id) || null;
  }
  async function setNextVisit(visit, date) {
    const res = await fetch('/api/visits/' + visit.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nextVisit: date }) });
    if (!res.ok) { setStatus('Could not update: ' + (await res.json()).error); return; }
    await loadVisits();
    const when = P.formatDate(date, L());
    const msg = L() === 'hi' ? visit.name + ' की अगली विज़िट ' + when + ' को रखी गई।' : 'Next visit for ' + visit.name + ' set to ' + when + '.';
    setStatus('📅 ' + msg);
    state.lastResult = '📅 ' + msg;
    speak(msg);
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
    else if (v.bpNormal) chip('BP', 'normal');
    else if (v.bpSkipped) chip('BP', 'not taken');
    if (v.hb !== undefined) chip('Hb', v.hb + ' g/dL');
    if (v.weightKg !== undefined) chip('Weight', v.weightKg + ' kg');
    else if (v.weightSkipped) chip('Weight', 'not taken');
    if (v.temp) chip('Temp', v.temp.celsius ? v.temp.celsius + ' °C' : 'fever');
    if (v.symptoms && v.symptoms.length) chip('Symptoms', v.symptoms.map((s) => SYM_LABEL[s] || s).join(', '));
    if (v.given && v.given.length) chip('Given', v.given.join(', '));
    if (v.nextVisit && compact) c.push('<span class="chip next"><b>Next visit</b>' + esc(P.formatDate(v.nextVisit, 'en')) + '</span>');
    return '<div class="fields">' + c.join('') + '</div>';
  }
  function flagsHtml(risk) {
    if (!risk.flags.length) return '<div class="flag normal">✓ No danger signs · कोई खतरे का संकेत नहीं</div>';
    return risk.flags.map((f) => '<div class="flag ' + f.level + '">' + (f.level === 'emergency' ? '🚨 ' : f.level === 'urgent' ? '⚠️ ' : '• ') +
      esc(f.en) + '<small>' + esc(f.hi) + '</small></div>').join('');
  }
  function howDecided(v) {
    const why = v.nextVisitReason && v.nextVisitReason.en;
    if (v.nextVisitSource === 'schedule') return 'routine schedule' + (why ? ': ' + why : '');
    if (v.nextVisitSource === 'suggested') return 'guideline suggestion' + (why ? ': ' + why : '');
    return 'decided by ASHA';
  }
  function nextVisitHtml(v) {
    if (!v.nextVisit && v.nextVisitSuggestion) {
      return '<div class="nextline ask">📅 Not healthy, so the ASHA decides the next visit. Suggested: <b>' +
        esc(P.formatDate(v.nextVisitSuggestion.date, 'en')) + '</b> <small>(' + esc(v.nextVisitSuggestion.reason.en) + ')</small></div>';
    }
    if (!v.nextVisit) return '';
    return '<div class="nextline">📅 Next visit: <b>' + esc(P.formatDate(v.nextVisit, 'en')) + '</b> <small>(' + esc(howDecided(v)) +
      ') · change it by saying “agli visit 15 tarikh”</small></div>';
  }
  function renderDraft(missing) {
    const wasHidden = $('draftCard').classList.contains('hidden');
    $('draftCard').classList.remove('hidden');
    if (wasHidden && window.innerWidth < 700) $('draftCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('draft').innerHTML = fieldChips(state.draft, missing) +
      (missing && missing.length ? '' : flagsHtml(P.assessRisk(state.draft)) + nextVisitHtml(state.draft));
  }

  function isToday(iso) { return new Date(iso).toDateString() === new Date().toDateString(); }
  // latest visit per patient that has a next visit date, soonest first
  function dueList() {
    const seen = new Set();
    const out = [];
    for (const v of state.visits) {
      const k = v.name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      if (v.nextVisit) out.push({ v, diff: P.daysBetween(new Date(), P.fromYmd(v.nextVisit)) });
    }
    return out.sort((a, b) => a.diff - b.diff || P.LEVEL_RANK[b.v.risk.level] - P.LEVEL_RANK[a.v.risk.level]);
  }
  function dueBadge(diff) {
    if (diff < 0) return '<span class="badge late">Overdue ' + (-diff) + 'd · छूटी</span>';
    if (diff === 0) return '<span class="badge today">Today · आज</span>';
    if (diff === 1) return '<span class="badge soon">Tomorrow · कल</span>';
    return '<span class="badge">in ' + diff + ' days</span>';
  }

  function renderVisits() {
    const today = state.visits.filter((v) => isToday(v.createdAt));
    const count = (lvl) => today.filter((v) => v.risk.level === lvl).length;
    const due = dueList();
    $('stats').innerHTML = [
      ['', today.length, 'visits today'], ['red', count('emergency'), 'emergency'], ['orange', count('urgent'), 'refer today'],
      ['blue', due.filter((x) => x.diff <= 0).length, 'visits due today']
    ].map(([cls, n, l]) => '<div class="stat ' + cls + '"><div class="n">' + n + '</div><div class="l">' + l + '</div></div>').join('');

    $('upcoming').innerHTML = due.length ? due.slice(0, 12).map(({ v, diff }) =>
      '<div class="due"><span class="dot ' + v.risk.level + '"></span><b>' + esc(v.name) + '</b> ' + dueBadge(diff) +
      '<span class="meta">' + esc(P.formatDate(v.nextVisit, 'en')) + ' · ' +
      esc(howDecided(v)) + '</span></div>').join('')
      : '<p class="empty">No visits scheduled yet.</p>';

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
    try { state.visits = await (await fetch('/api/visits')).json(); } catch (e) { state.visits = []; }
    renderVisits();
  }

  // ---------- spoken summaries ----------
  function speakSummary() {
    const today = state.visits.filter((v) => isToday(v.createdAt));
    const high = today.filter((v) => v.risk.level === 'emergency' || v.risk.level === 'urgent');
    const dueToday = dueList().filter((x) => x.diff <= 0).length;
    const hi = L() === 'hi';
    let s = hi ? 'आज ' + today.length + ' विज़िट हुईं। ' : today.length + ' visits today. ';
    if (high.length) {
      s += hi ? high.length + ' मरीज़ों को आज ही रेफ़र करना है: ' : high.length + ' to refer today: ';
      s += high.map((v) => v.name + ', ' + v.risk.flags[0][L()]).join('. ') + '. ';
    } else s += hi ? 'कोई हाई रिस्क मरीज़ नहीं। ' : 'No high-risk patients. ';
    if (dueToday) s += hi ? dueToday + ' विज़िट आज बाकी हैं।' : dueToday + ' visits still due today.';
    setStatus(s); state.lastResult = s; speak(s);
  }
  function speakFollowup() {
    const fu = state.visits.filter((v) => v.risk.level !== 'normal')
      .sort((a, b) => P.LEVEL_RANK[b.risk.level] - P.LEVEL_RANK[a.risk.level]).slice(0, 5);
    const hi = L() === 'hi';
    const s = fu.length ? (hi ? 'पहले इनसे मिलें: ' : 'Visit these first: ') + fu.map((v) => v.name + ', ' + v.risk.flags[0][L()]).join('. ')
      : (hi ? 'किसी का फ़ॉलो-अप बाकी नहीं।' : 'No follow-ups pending.');
    setStatus(s); state.lastResult = s; speak(s);
  }
  function speakDue() {
    const list = dueList();
    const hi = L() === 'hi';
    const todays = list.filter((x) => x.diff <= 0);
    const tomorrow = list.filter((x) => x.diff === 1);
    let s;
    if (!list.length) s = hi ? 'अभी कोई विज़िट तय नहीं है।' : 'No visits scheduled yet.';
    else {
      s = todays.length
        ? (hi ? 'आज इनके घर जाना है: ' : 'Visit today: ') + todays.map((x) => x.v.name + (x.diff < 0 ? (hi ? ', छूटी हुई' : ', overdue') : '')).join('. ') + '. '
        : (hi ? 'आज कोई विज़िट तय नहीं। ' : 'No visits due today. ');
      if (tomorrow.length) s += (hi ? 'कल: ' : 'Tomorrow: ') + tomorrow.map((x) => x.v.name).join(', ') + '.';
    }
    setStatus(s); state.lastResult = s; speak(s);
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
  document.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => {
    if (state.mode !== 'idle') resetDraft();
    handleUtterance(b.dataset.sample);
  }));
  $('saveBtn').addEventListener('click', () => { stopListening(true); save(); });
  $('discardBtn').addEventListener('click', () => { stopListening(true); discard(); });
  $('speakSummary').addEventListener('click', speakSummary);
  $('speakDue').addEventListener('click', speakDue);
  $('autoSave').addEventListener('change', () => { if (!autoSave()) stopCountdown(); });
  $('clearAll').addEventListener('click', async () => {
    if (!confirm('Delete all visits?')) return;
    await fetch('/api/visits', { method: 'DELETE' }); loadVisits();
  });
  ['visits', 'followup'].forEach((id) => $(id).addEventListener('click', async (e) => {
    const del = e.target.dataset && e.target.dataset.del;
    if (!del) return;
    await fetch('/api/visits/' + del, { method: 'DELETE' }); loadVisits();
  }));
  $('question').addEventListener('click', (e) => {
    const say = e.target.dataset && e.target.dataset.say;
    if (say) { stopListening(true); handleUtterance(say); }
  });
  $('lang').addEventListener('change', () => setStatus(m('idle')));

  if (!SR) $('nosupport').classList.remove('hidden');
  if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = () => {};
  loadVisits();
})();
