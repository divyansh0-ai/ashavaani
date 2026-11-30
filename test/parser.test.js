// Run with: node --test   (no dependencies)
const test = require('node:test');
const assert = require('node:assert');
const P = require('../public/js/parser.js');

test('Hinglish ANC visit with high BP and severe anaemia', () => {
  const v = P.parseVisit('Sunita Devi, 7 mahine pregnant, BP 150 by 100, Hb 6 point 8, iron ki goli di');
  assert.strictEqual(v.name, 'Sunita Devi');
  assert.strictEqual(v.type, 'anc');
  assert.strictEqual(v.monthsPregnant, 7);
  assert.deepStrictEqual(v.bp, { systolic: 150, diastolic: 100 });
  assert.strictEqual(v.hb, 6.8);
  assert.ok(v.given.includes('iron'));
  const r = P.assessRisk(v);
  assert.strictEqual(r.level, 'urgent');
  assert.ok(r.flags.some((f) => f.code === 'high_bp'));
  assert.ok(r.flags.some((f) => f.code === 'severe_anaemia'));
});

test('Devanagari ANC visit (as Chrome hi-IN returns it)', () => {
  const v = P.parseVisit('रीना कुमारी सात महीने की गर्भवती बीपी 120 बाय 80 एचबी 11.5 आयरन की गोली दी');
  assert.strictEqual(v.name, 'रीना कुमारी');
  assert.strictEqual(v.type, 'anc');
  assert.strictEqual(v.monthsPregnant, 7);
  assert.deepStrictEqual(v.bp, { systolic: 120, diastolic: 80 });
  assert.strictEqual(v.hb, 11.5);
  assert.strictEqual(P.assessRisk(v).level, 'normal');
});

test('Pre-eclampsia warning signs become an emergency', () => {
  const v = P.parseVisit('Geeta 8 months pregnant BP 145/95 sir dard aur dhundhla dikh raha hai');
  const r = P.assessRisk(v);
  assert.strictEqual(r.level, 'emergency');
  assert.ok(r.flags.some((f) => f.code === 'pre_eclampsia_signs'));
});

test('Newborn visit: weight in grams, not feeding, negated fever', () => {
  const v = P.parseVisit('Pooja ka baccha 5 din ka, wajan 1700 gram, doodh nahi pi raha, bukhar nahi');
  assert.strictEqual(v.type, 'newborn');
  assert.strictEqual(v.babyAgeDays, 5);
  assert.strictEqual(v.weightKg, 1.7);
  assert.ok(v.symptoms.includes('notFeeding'));
  const r = P.assessRisk(v);
  assert.ok(r.flags.some((f) => f.code === 'nb_very_low_weight'));
  assert.ok(r.flags.some((f) => f.code === 'nb_not_feeding'));
});

test('Negation: "soojan nahi" is not recorded as swelling', () => {
  const v = P.parseVisit('Kamla 6 mahine pregnant bp 118 by 76 soojan nahi');
  assert.ok(!v.symptoms.includes('swelling'));
});

test('"goli do" is not read as the number 2', () => {
  assert.ok(!/2/.test(P.normalise('iron ki goli do')));
});

test('Missing BP triggers a follow-up question and the answer is merged', () => {
  const v = P.parseVisit('Anita 5 mahine pregnant iron di');
  assert.deepStrictEqual(P.missingFields(v), ['bp']);
  const v2 = P.applyAnswer(v, 'bp', '150 100 aur sir dard bhi');
  assert.deepStrictEqual(v2.bp, { systolic: 150, diastolic: 100 });
  assert.ok(v2.symptoms.includes('headache'));
  assert.deepStrictEqual(P.missingFields(v2), []);
});

test('Unknown visit type asks the type question', () => {
  const v = P.parseVisit('Lakshmi BP 130 by 85');
  assert.ok(P.missingFields(v).includes('type'));
  assert.strictEqual(P.applyAnswer(v, 'type', 'garbhvati mahila').type, 'anc');
});

test('Read-back contains the facts and asks for confirmation', () => {
  const v = P.parseVisit('Sunita 7 mahine pregnant BP 150 by 100');
  const s = P.readBack(v, P.assessRisk(v), 'hi');
  assert.ok(s.includes('150') && s.includes('100'));
  assert.ok(s.includes('सेव करूँ'));
});

test('Intent detection for confirmation and commands', () => {
  assert.strictEqual(P.detectIntent('हाँ'), 'yes');
  assert.strictEqual(P.detectIntent('haan save karo'), 'yes');
  assert.strictEqual(P.detectIntent('nahi'), 'no');
  assert.strictEqual(P.detectIntent('aaj ki report sunao'), 'summary');
  assert.strictEqual(P.detectIntent('follow up list'), 'followup');
});

// ---------- next visit dates (fixed "today" = Monday 30 Nov 2026) ----------
const TODAY = { today: new Date(2026, 10, 30) };

test('Spoken next visit: "5 din baad" inside a full visit note', () => {
  const v = P.parseVisit('Sunita Devi 7 mahine pregnant BP 150 by 100 agli visit 5 din baad', TODAY);
  assert.strictEqual(v.nextVisit, '2026-12-05');
  assert.strictEqual(v.nextVisitSource, 'spoken');
  assert.strictEqual(v.name, 'Sunita Devi');
  assert.strictEqual(v.monthsPregnant, 7);
  assert.deepStrictEqual(v.bp, { systolic: 150, diastolic: 100 });
});

test('Spoken next visit in Hindi: "अगली विज़िट 15 तारीख"', () => {
  const v = P.parseVisit('रीना कुमारी सात महीने की गर्भवती बीपी 120 बाय 80 अगली विज़िट 15 तारीख', TODAY);
  assert.strictEqual(v.nextVisit, '2026-12-15');
  assert.strictEqual(v.monthsPregnant, 7);
  assert.strictEqual(v.name, 'रीना कुमारी');
});

test('Other date phrases', () => {
  const d = (s) => P.parseVisit(s, TODAY).nextVisit;
  assert.strictEqual(d('Kamla 6 mahine pregnant bp 118 by 76 agle hafte'), '2026-12-07');
  assert.strictEqual(d('Anita ki agli visit shukravar ko'), '2026-12-04');
  assert.strictEqual(d('agli visit somvar'), '2026-12-07');
  assert.strictEqual(d('अगली विज़िट 5 दिसंबर'), '2026-12-05');
  assert.strictEqual(d('next visit 3 January'), '2027-01-03');
  assert.strictEqual(d('agli visit do hafte baad'), '2026-12-14');
  assert.strictEqual(d('agli visit parson'), '2026-12-02');
});

test('No false next-visit dates', () => {
  const a = P.parseVisit('Pooja ka baccha 5 din ka, kal se bukhar hai', TODAY);
  assert.strictEqual(a.nextVisit, undefined);
  assert.strictEqual(a.babyAgeDays, 5);
  assert.strictEqual(P.parseVisit('Sita 6 mahine pregnant, delivery 7 March', TODAY).nextVisit, undefined);
});

test('"2 mahine baad" is a date, not the pregnancy month', () => {
  const v = P.parseVisit('Pooja 2 mahine baad agli visit', TODAY);
  assert.strictEqual(v.nextVisit, '2027-01-30');
  assert.strictEqual(v.monthsPregnant, undefined);
  assert.strictEqual(v.type, null);
});

test('Schedule-only command for an existing patient', () => {
  const v = P.parseVisit('Geeta ki agli visit kal', TODAY);
  assert.strictEqual(v.name, 'Geeta');
  assert.strictEqual(v.nextVisit, '2026-12-01');
  assert.ok(P.isScheduleOnly(v));
  assert.ok(!P.isScheduleOnly(P.parseVisit('Geeta 7 mahine pregnant agli visit kal', TODAY)));
});

test('Guideline schedule for a healthy mother or baby', () => {
  const plan = (s) => { const v = P.parseVisit(s, TODAY); return P.planNextVisit(v, P.assessRisk(v), TODAY); };
  // pregnancy: monthly home visit, weekly in the 9th month
  assert.strictEqual(plan('Reena 7 mahine pregnant BP 120 by 80 Hb 12').date, '2026-12-30');
  assert.strictEqual(plan('Meena 9 mahine pregnant BP 118 by 78 Hb 11.5').date, '2026-12-07');
  // newborn, facility birth: HBNC days 3, 7, 14, 21, 28, 42
  assert.strictEqual(plan('Pooja ka baccha 5 din ka wajan 2.8 kilo').date, '2026-12-02');      // day 7
  assert.strictEqual(plan('Pooja ka baccha 2 din ka wajan 2.8 kilo').date, '2026-12-01');      // day 3
  assert.strictEqual(plan('Pooja ka baccha 30 din ka wajan 3.4 kilo').date, '2026-12-12');     // day 42 = 12 days later
  // home birth adds the day-1 visit
  assert.strictEqual(plan('baccha ghar par hua, aaj hi paida hua 0 din ka wajan 3 kilo').date, '2026-12-01');
  // after 42 days: HBYC visit at 3 months (91 days)
  assert.strictEqual(plan('Pooja ka baccha 60 din ka wajan 4.5 kilo').date, P.ymd(P.addDays(TODAY.today, 31)));
  assert.ok(plan('Reena 7 mahine pregnant BP 120 by 80 Hb 12').healthy);
});

test('Healthy: next visit set by the routine schedule, nothing asked', () => {
  const v = P.parseVisit('Reena 7 mahine pregnant BP 120 by 80 Hb 12', TODAY);
  const s = P.scheduleNextVisit(v, TODAY);
  assert.strictEqual(s.askAsha, false);
  assert.strictEqual(s.visit.nextVisit, '2026-12-30');
  assert.strictEqual(s.visit.nextVisitSource, 'schedule');
  assert.ok(P.readBack(s.visit, P.assessRisk(s.visit), 'hi', { today: TODAY.today }).includes('नियमित अगली विज़िट'));
});

test('Not healthy: the ASHA decides the next visit, with a guideline suggestion', () => {
  const v = P.parseVisit('Sunita 7 mahine pregnant BP 150 by 100', TODAY);
  const s = P.scheduleNextVisit(v, TODAY);
  assert.strictEqual(s.askAsha, true);
  assert.strictEqual(s.visit.nextVisit, undefined);
  assert.strictEqual(s.visit.nextVisitSuggestion.date, '2026-12-01');               // referral -> check tomorrow
  const q = P.nextVisitQuestion(s.visit, 'hi', false, TODAY);
  assert.ok(q.includes('बीपी ज़्यादा है') && q.includes('अगली विज़िट कब करेंगी') && q.includes('कल'));
  // she names a day
  const a = P.applyAnswer(s.visit, 'nextVisit', '3 दिन बाद', TODAY);
  assert.strictEqual(a.nextVisit, '2026-12-03');
  assert.strictEqual(a.nextVisitSource, 'asha');
  assert.ok(P.isAnswered(a, 'nextVisit'));
  // she agrees with the suggestion
  const b = P.applyAnswer(s.visit, 'nextVisit', 'ठीक है', TODAY);
  assert.strictEqual(b.nextVisit, '2026-12-01');
  // other ways of saying a day
  assert.strictEqual(P.applyAnswer(s.visit, 'nextVisit', 'कल', TODAY).nextVisit, '2026-12-01');
  assert.strictEqual(P.applyAnswer(s.visit, 'nextVisit', 'सोमवार', TODAY).nextVisit, '2026-12-07');
  assert.strictEqual(P.applyAnswer(s.visit, 'nextVisit', 'एक हफ्ते बाद', TODAY).nextVisit, '2026-12-07');
  // unclear: not answered (the app retries, then uses the suggestion)
  const c = P.applyAnswer(s.visit, 'nextVisit', 'kuch bhi', TODAY);
  assert.ok(!P.isAnswered(c, 'nextVisit'));
  assert.strictEqual(P.acceptSuggestion(c, 'suggested').nextVisit, '2026-12-01');
  // a date she already said in the note is never asked again
  const said = P.scheduleNextVisit(P.parseVisit('Sunita 7 mahine pregnant BP 150 by 100 agli visit parson', TODAY), TODAY);
  assert.strictEqual(said.askAsha, false);
  assert.strictEqual(said.visit.nextVisit, '2026-12-02');
});

test('Sick newborn: danger signs, and the ASHA is asked', () => {
  const v = P.parseVisit('बेबी का नाम पूजा, 5 दिन का, वेट 2 किलो 800 ग्राम, दूध नहीं पी रहा, पीलिया है', TODAY);
  const codes = P.assessRisk(v).flags.map((f) => f.code);
  assert.ok(codes.includes('nb_not_feeding') && codes.includes('nb_jaundice'));
  const s = P.scheduleNextVisit(v, TODAY);
  assert.strictEqual(s.askAsha, true);
  assert.strictEqual(s.visit.nextVisitSuggestion.date, '2026-12-01');
});

test('More danger signs from the ASHA modules', () => {
  const codes = (s) => P.assessRisk(P.parseVisit(s)).flags.map((f) => f.code);
  assert.ok(codes('Kamla 8 mahine pregnant bp 120 by 80 paani aa raha hai').includes('water_leak'));
  assert.ok(codes('Kamla 8 mahine pregnant bp 120 by 80 pet mein dard').includes('abdominal_pain'));
  assert.ok(codes('Kamla 6 mahine pregnant bp 120 by 80 judwa bachche').includes('twins'));
  assert.ok(codes('Pooja ka baccha 4 din ka wajan 3 kilo bahut sust hai').includes('nb_lethargy'));
  assert.ok(codes('Pooja ka baccha 4 din ka wajan 3 kilo pasli chal rahi').includes('nb_chest_indrawing'));
  assert.ok(codes('Pooja ka baccha 4 din ka wajan 3 kilo temperature 35 degree').includes('nb_cold'));
  assert.ok(!codes('Pooja ka baccha 4 din ka wajan 3 kilo peeliya nahi').includes('nb_jaundice'));
});

test('Read-back speaks the next visit and the auto-save prompt', () => {
  const v = P.parseVisit('Sunita 7 mahine pregnant BP 120 by 80 agli visit kal', TODAY);
  const s = P.readBack(v, P.assessRisk(v), 'hi', { autoSave: true, today: TODAY.today });
  assert.ok(s.includes('अगली विज़िट: कल, मंगलवार, 1 दिसंबर'));
  assert.ok(s.includes('रोकने के लिए नहीं बोलिए'));
});

// ---------- never stuck on the BP question ----------
test('"नहीं लिया" skips BP and flags it', () => {
  let v = P.parseVisit('Sunita pregnant hai');
  assert.deepStrictEqual(P.missingFields(v), ['bp']);
  v = P.applyAnswer(v, 'bp', 'random kuch bhi');
  assert.deepStrictEqual(P.missingFields(v), ['bp']);       // app moves on after 2 such answers
  v = P.applyAnswer(v, 'bp', 'नहीं लिया');
  assert.deepStrictEqual(P.missingFields(v), []);
  assert.ok(P.assessRisk(v).flags.some((f) => f.code === 'bp_not_taken'));
  assert.ok(P.readBack(v, P.assessRisk(v), 'hi').includes('बीपी नहीं लिया'));
  assert.deepStrictEqual(P.missingFields(P.skipField(P.parseVisit('Kamla pregnant'), 'bp')), []);
});

test('Spoken number words: "डेढ़ सौ बटा सौ", "एक सौ बीस बटा अस्सी", "सत्रह सौ ग्राम"', () => {
  const v = P.parseVisit('Sunita pregnant hai');
  assert.deepStrictEqual(P.applyAnswer(v, 'bp', 'डेढ़ सौ बटा सौ').bp, { systolic: 150, diastolic: 100 });
  assert.deepStrictEqual(P.applyAnswer(v, 'bp', 'एक सौ बीस बटा अस्सी').bp, { systolic: 120, diastolic: 80 });
  assert.strictEqual(P.parseVisit('पूजा का बच्चा वज़न सत्रह सौ ग्राम').weightKg, 1.7);
  assert.strictEqual(P.parseVisit('पूजा का बच्चा वज़न ढाई किलो').weightKg, 2.5);
});

test('Name and type answers in natural speech', () => {
  const v = P.parseVisit('7 mahine pregnant BP 120 by 80');
  assert.strictEqual(P.applyAnswer(v, 'name', 'उसका नाम सुनीता देवी है').name, 'सुनीता देवी');
  const u = P.parseVisit('Lakshmi BP 130 by 85');
  assert.strictEqual(P.applyAnswer(u, 'type', 'पेट से है').type, 'anc');
  assert.strictEqual(P.applyAnswer(u, 'type', 'beta hua hai').type, 'newborn');
});

test('Voice commands for the schedule', () => {
  assert.strictEqual(P.detectIntent('aaj kiske ghar jaana hai'), 'due');
  assert.strictEqual(P.detectIntent('ruko'), 'no');
  assert.strictEqual(P.detectIntent('Sunita ka follow up 5 din baad'), null);   // data, not the follow-up list
});

// ---------- how Chrome hi-IN actually writes things ----------
test('BP written with "बाई", "बटे", dots, words, or "normal"', () => {
  const ans = (s) => P.applyAnswer(P.parseVisit('Sunita pregnant hai'), 'bp', s);
  assert.deepStrictEqual(ans('120 बाई 80').bp, { systolic: 120, diastolic: 80 });
  assert.deepStrictEqual(ans('बीपी 120 बटे 80').bp, { systolic: 120, diastolic: 80 });
  assert.deepStrictEqual(ans('b.p. 120/80').bp, { systolic: 120, diastolic: 80 });
  assert.deepStrictEqual(ans('एक सौ चालीस बाई नब्बे').bp, { systolic: 140, diastolic: 90 });
  assert.ok(ans('नॉर्मल था').bpNormal);
  assert.deepStrictEqual(P.missingFields(ans('नॉर्मल था')), []);
  const v = P.parseVisit('सुनीता देवी सात महीने की प्रेग्नेंट है बीपी 120 बाई 80');
  assert.deepStrictEqual(v.bp, { systolic: 120, diastolic: 80 });
  assert.deepStrictEqual(P.missingFields(v), []);
  assert.strictEqual(P.parseVisit('Kamla pregnant bp 120 weight 52 kg').bp, undefined);   // never crosses into weight
});

test('Newborn written as "बेबी", weight as "वेट 2 किलो 800 ग्राम"', () => {
  const v = P.parseVisit('बेबी का नाम पूजा, 5 दिन का, वेट 2 किलो 800 ग्राम');
  assert.strictEqual(v.type, 'newborn');
  assert.strictEqual(v.name, 'पूजा');
  assert.strictEqual(v.babyAgeDays, 5);
  assert.strictEqual(v.weightKg, 2.8);
  assert.deepStrictEqual(P.missingFields(v), []);
  assert.strictEqual(P.applyAnswer(P.parseVisit('पूजा का बेबी'), 'weight', '2 किलो 800 ग्राम').weightKg, 2.8);
});
