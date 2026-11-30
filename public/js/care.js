/*
 * AshaVaani · care rules
 * Clinical knowledge only (no language parsing): danger signs and the next home-visit date.
 * Output is decision support for the ASHA. It tells her whom to refer and when to come back; it is never a diagnosis.
 *
 * Sources used for the schedule and thresholds:
 *  - Home Based Newborn Care (HBNC), MoHFW: ASHA home visits on days 3, 7, 14, 21, 28 and 42 after a facility birth,
 *    plus a visit within 24 hours of a home birth. Pre-term, low-birth-weight and sick babies get extra attention.
 *    https://hbnc-hbyc.mohfw.gov.in/about/hbnc
 *  - Home Based Care for Young Child (HBYC), MoHFW + MWCD: home visits at 3, 6, 9, 12 and 15 months.
 *    https://hbnc-hbyc.mohfw.gov.in/about/hbyc
 *  - Pregnancy: at least 4 ANC check-ups and regular ASHA home visits; high-risk pregnancies are referred and
 *    followed up until a healthy outcome (PMSMA). https://pmsma.mohfw.gov.in/about-scheme/
 *  - Thresholds: hypertension in pregnancy BP >= 140/90 (severe >= 160/110); severe anaemia Hb < 7 g/dL,
 *    anaemia Hb < 11 g/dL; newborn temperature >= 37.5 °C (fever) or < 35.5 °C (too cold); low birth weight < 2.5 kg.
 *
 * Works in the browser (window.AshaCare) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dates.js'));
  else root.AshaCare = factory(root.AshaDates);
})(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';

  const LEVEL_RANK = { emergency: 3, urgent: 2, watch: 1 };

  /**
   * Danger signs for one visit.
   * Each flag: { level: 'emergency'|'urgent'|'watch', code, en, hi, days } where `days` is how soon the ASHA
   * should see this person again for this reason.
   * @returns {{ level: 'emergency'|'urgent'|'watch'|'normal', flags: object[] }}
   */
  function assessRisk(v) {
    const f = [];
    const add = (level, code, en, hi, days) => f.push({ level, code, en, hi, days });
    const sym = new Set(v.symptoms || []);
    const t = v.temp || null;

    if (v.type === 'anc') {
      if (sym.has('convulsions')) add('emergency', 'convulsions', 'Fits / convulsions in pregnancy - call 108 now', 'गर्भावस्था में दौरे - अभी 108 बुलाएँ', 1);
      if (sym.has('bleeding')) add('emergency', 'bleeding', 'Bleeding in pregnancy - call 108, go to the hospital now', 'गर्भावस्था में खून बहना - अभी 108 बुलाएँ', 1);
      if (v.bp) {
        const { systolic: s, diastolic: d } = v.bp;
        const high = s >= 140 || d >= 90;
        if (s >= 160 || d >= 110) add('urgent', 'severe_bp', 'Very high BP (' + s + '/' + d + ') - refer to PHC today', 'बीपी बहुत ज़्यादा है - आज ही पीएचसी भेजें', 1);
        else if (high) add('urgent', 'high_bp', 'High BP (' + s + '/' + d + ') - refer to PHC today', 'बीपी ज़्यादा है - आज ही पीएचसी भेजें', 1);
        if (high && (sym.has('headache') || sym.has('blurredVision'))) {
          add('emergency', 'pre_eclampsia_signs', 'High BP with headache / blurred vision - urgent referral', 'बीपी ज़्यादा और सिरदर्द या धुंधला दिखना - तुरंत अस्पताल भेजें', 1);
        }
        if (sym.has('swelling') && !high) add('watch', 'swelling', 'Swelling - recheck BP within 2 days', 'सूजन - दो दिन में बीपी दोबारा जाँचें', 2);
      } else if (sym.has('swelling')) {
        add('watch', 'swelling', 'Swelling - get BP checked within 2 days', 'सूजन - दो दिन में बीपी जाँच करवाएँ', 2);
      }
      if (sym.has('waterLeak')) add('urgent', 'water_leak', 'Water leaking - take her to the hospital today', 'पानी आ रहा है - आज ही अस्पताल ले जाएँ', 1);
      if (sym.has('abdominalPain')) add('urgent', 'abdominal_pain', 'Severe abdominal pain - refer today', 'पेट में तेज़ दर्द - आज ही भेजें', 1);
      if (sym.has('breathless')) add('urgent', 'breathless', 'Difficulty breathing - refer today', 'सांस लेने में तकलीफ़ - आज ही भेजें', 1);
      if (sym.has('reducedMovement')) add('urgent', 'reduced_movement', 'Reduced baby movement - refer today', 'बच्चे की हलचल कम - आज ही भेजें', 1);
      if (v.hb !== undefined) {
        if (v.hb < 7) add('urgent', 'severe_anaemia', 'Severe anaemia (Hb ' + v.hb + ') - refer to PHC', 'खून की बहुत कमी - पीएचसी भेजें', 1);
        else if (v.hb < 11) add('watch', 'anaemia', 'Anaemia (Hb ' + v.hb + ') - iron tablets daily, check in 2 weeks', 'खून की कमी - रोज़ आयरन की गोली, दो हफ्ते में फिर देखें', 14);
      }
      if (t && t.fever) add('watch', 'fever', 'Fever in pregnancy - check for infection, see her tomorrow', 'बुखार - कल फिर देखें', 1);
      if (sym.has('twins')) add('watch', 'twins', 'Twins - high-risk pregnancy, ANC by a doctor and delivery in hospital', 'जुड़वां बच्चे - हाई रिस्क, डॉक्टर से जाँच और अस्पताल में डिलीवरी', 14);
      if (!v.bp && v.bpSkipped) add('watch', 'bp_not_taken', 'BP not taken - get it checked at the VHND / PHC this week', 'बीपी नहीं लिया - इस हफ्ते वीएचएनडी या पीएचसी पर जाँच करवाएँ', 7);
    }

    if (v.type === 'newborn') {
      if (sym.has('convulsions')) add('emergency', 'nb_convulsions', 'Newborn fits - call 108 now', 'नवजात को दौरे - अभी 108 बुलाएँ', 1);
      if (sym.has('notFeeding')) add('urgent', 'nb_not_feeding', 'Not feeding well - refer today', 'बच्चा दूध नहीं पी रहा - आज ही भेजें', 1);
      if (sym.has('fastBreathing') || sym.has('breathless')) add('urgent', 'nb_fast_breathing', 'Fast or difficult breathing - refer today', 'तेज़ सांस - आज ही भेजें', 1);
      if (sym.has('chestIndrawing')) add('urgent', 'nb_chest_indrawing', 'Chest indrawing - refer today', 'पसली चल रही है - आज ही भेजें', 1);
      if (sym.has('lethargy')) add('urgent', 'nb_lethargy', 'Baby is lethargic / not moving - refer today', 'बच्चा सुस्त है - आज ही भेजें', 1);
      if (sym.has('jaundice')) add('urgent', 'nb_jaundice', 'Yellow skin / eyes (jaundice) - refer for a check today', 'बच्चे को पीलिया - आज ही जाँच के लिए भेजें', 1);
      if ((t && t.celsius !== null && t.celsius < 35.5) || sym.has('cold')) add('urgent', 'nb_cold', 'Baby too cold - skin-to-skin warmth, refer', 'बच्चा ठंडा है - माँ से चिपकाकर गर्म रखें, अस्पताल भेजें', 1);
      else if (t && t.fever) add('urgent', 'nb_fever', 'Newborn fever - refer today', 'नवजात को बुखार - आज ही भेजें', 1);
      if (sym.has('cordInfection')) add('watch', 'nb_cord', 'Cord red or with pus - show the ANM, check again in 2 days', 'नाभि लाल या पस - एएनएम को दिखाएँ, दो दिन में फिर देखें', 2);
      if (sym.has('vomiting')) add('watch', 'nb_vomiting', 'Vomiting - check feeding, see the baby tomorrow', 'उल्टी - दूध पिलाना देखें, कल फिर देखें', 1);
      if (v.weightKg !== undefined) {
        if (v.weightKg < 1.8) add('urgent', 'nb_very_low_weight', 'Very low weight (' + v.weightKg + ' kg) - refer to SNCU', 'वज़न बहुत कम - एसएनसीयू भेजें', 1);
        else if (v.weightKg < 2.5) add('watch', 'nb_low_weight', 'Low birth weight (' + v.weightKg + ' kg) - extra home visits, keep warm', 'वज़न कम - ज़्यादा बार घर जाएँ, बच्चे को गर्म रखें', 2);
      } else if (v.weightSkipped) {
        add('watch', 'weight_not_taken', 'Weight not taken - weigh the baby at the next visit', 'वज़न नहीं लिया - अगली विज़िट पर बच्चे का वज़न लें', 2);
      }
    }

    f.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
    return { level: f.length ? f[0].level : 'normal', flags: f };
  }

  // ---------- routine schedule for a healthy mother or baby ----------
  const HBNC_FACILITY_DAYS = [3, 7, 14, 21, 28, 42];
  const HBNC_HOME_DAYS = [1, 3, 7, 14, 21, 28, 42];
  const HBYC_MONTHS = [3, 6, 9, 12, 15];
  const DAYS_PER_MONTH = 30.44;

  /** Days until the next routine ASHA visit, with the reason in English and Hindi. */
  function routineVisit(v) {
    if (v.type === 'anc') {
      if (v.monthsPregnant >= 9) return { days: 7, en: '9th month - weekly visit, birth preparedness', hi: 'नौवाँ महीना - हर हफ्ते विज़िट, डिलीवरी की तैयारी' };
      return { days: 30, en: 'routine monthly pregnancy visit', hi: 'हर महीने की नियमित विज़िट' };
    }
    if (v.type === 'newborn') {
      const age = v.babyAgeDays;
      if (age === undefined) return { days: 7, en: 'newborn visit in a week (age not known)', hi: 'नवजात - एक हफ्ते में विज़िट' };
      const plan = v.homeBirth ? HBNC_HOME_DAYS : HBNC_FACILITY_DAYS;
      const next = plan.find((d) => d > age);
      if (next) return { days: next - age, en: 'HBNC schedule: day ' + next + ' visit', hi: 'नवजात देखभाल: ' + next + 'वें दिन की विज़िट' };
      const nextMonth = HBYC_MONTHS.find((m) => Math.round(m * DAYS_PER_MONTH) > age);
      if (nextMonth) return { days: Math.round(nextMonth * DAYS_PER_MONTH) - age, en: 'HBYC schedule: ' + nextMonth + '-month visit', hi: 'बच्चे की ' + nextMonth + ' महीने वाली विज़िट' };
      return { days: 90, en: 'quarterly child visit', hi: 'हर तीन महीने की विज़िट' };
    }
    return { days: 30, en: 'routine visit', hi: 'नियमित विज़िट' };
  }

  /**
   * Plan the next home visit.
   *  - healthy (no flags): the routine schedule decides, nothing to ask.
   *  - not healthy: the ASHA decides; this returns the guideline suggestion (the sooner of the
   *    danger-sign follow-up and the routine visit) for her to accept or change.
   * @returns {{ date: string, days: number, reason: {en: string, hi: string}, healthy: boolean }}
   */
  function planNextVisit(v, risk, opts) {
    const today = D.startOfDay(opts && opts.today);
    const r = risk || assessRisk(v);
    let best = routineVisit(v);
    for (const flag of r.flags) {
      if (flag.days && flag.days < best.days) best = { days: flag.days, en: flag.en, hi: flag.hi };
    }
    return { date: D.ymd(D.addDays(today, best.days)), days: best.days, reason: { en: best.en, hi: best.hi }, healthy: r.flags.length === 0 };
  }

  return { LEVEL_RANK, assessRisk, routineVisit, planNextVisit, HBNC_FACILITY_DAYS, HBNC_HOME_DAYS, HBYC_MONTHS };
});
