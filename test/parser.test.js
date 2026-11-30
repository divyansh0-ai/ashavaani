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
