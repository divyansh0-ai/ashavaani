/*
 * AshaVaani parser + danger-sign rules.
 * Turns one spoken home-visit note (Hindi in Devanagari, Hinglish or English)
 * into a structured visit record, then checks it against danger-sign rules.
 * Works in the browser (window.AshaParser) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AshaParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- normalisation ----------
  const DEVANAGARI_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
  const NUMBER_WORDS = {
    'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छे': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
    'ek': 1, 'do': 2, 'teen': 3, 'char': 4, 'chaar': 4, 'paanch': 5, 'panch': 5, 'chhe': 6, 'che': 6, 'saat': 7, 'aath': 8, 'nau': 9, 'das': 10,
    'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10
  };
  const UNIT_WORDS = '(महीने|महीना|माह|mahine|mahina|months?|दिन|din|days?|किलो|kilo|kg)';

  function normalise(text) {
    let t = String(text || '').toLowerCase();
    t = t.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d]);
    t = t.replace(/[,،।]/g, ' ');
    // "6 point 8" / "6 पॉइंट 8" -> 6.8
    t = t.replace(/(\d+)\s*(?:point|पॉइंट|पॉइन्ट|प्वाइंट|दशमलव)\s*(\d+)/g, '$1.$2');
    // number words only when followed by a unit, so "goli do" (give) is not read as 2
    const wordRe = new RegExp('(^|\\s)(' + Object.keys(NUMBER_WORDS).join('|') + ')\\s+' + UNIT_WORDS, 'g');
    t = t.replace(wordRe, (m, pre, w, unit) => pre + NUMBER_WORDS[w] + ' ' + unit);
    return t.replace(/\s+/g, ' ').trim();
  }

  // ---------- keyword tables ----------
  const KW = {
    pregnant: ['गर्भवती', 'प्रेग्नेंट', 'प्रेगनेंट', 'pregnant', 'garbhvati', 'garbhwati', 'गर्भ', 'pregnancy'],
    newborn: ['नवजात', 'newborn', 'new born', 'शिशु', 'बच्चा', 'बच्चे', 'बच्ची', 'baby', 'bachcha', 'baccha', 'bachha', 'bacha', 'bachche', 'bachi', 'navjaat', 'shishu'],
    bp: ['बीपी', 'बी पी', 'ब्लड प्रेशर', 'blood pressure', 'bp', 'b p'],
    hb: ['एचबी', 'एच बी', 'हीमोग्लोबिन', 'हिमोग्लोबिन', 'hemoglobin', 'haemoglobin', 'hb', 'h b'],
    weight: ['वजन', 'वज़न', 'weight', 'wajan', 'vajan', 'wazan'],
    temp: ['बुखार', 'तापमान', 'टेंपरेचर', 'टेम्परेचर', 'fever', 'temperature', 'temp', 'bukhar']
  };
  const SYMPTOMS = {
    bleeding: ['खून बह', 'खून आ', 'ब्लीडिंग', 'bleeding', 'khoon beh', 'khoon aa', 'रक्तस्राव'],
    headache: ['सिर दर्द', 'सिरदर्द', 'सर दर्द', 'headache', 'sir dard', 'sar dard'],
    blurredVision: ['धुंधला', 'धुँधला', 'blurred', 'blurry', 'dhundhla', 'kam dikh', 'कम दिख'],
    swelling: ['सूजन', 'swelling', 'soojan', 'sujan'],
    convulsions: ['दौरा', 'दौरे', 'झटके', 'convulsion', 'fits', 'seizure', 'daura', 'jhatke'],
    notFeeding: ['दूध नहीं', 'दूध नही', 'not feeding', 'doodh nahi', 'feeding nahi', 'पी नहीं रहा', 'पी नहीं रही'],
    fastBreathing: ['तेज सांस', 'तेज़ सांस', 'तेज साँस', 'fast breathing', 'tez saans', 'saans tez', 'सांस तेज'],
    reducedMovement: ['हलचल कम', 'हलचल नहीं', 'movement kam', 'reduced movement', 'halchal kam', 'halchal nahi'],
    cold: ['ठंडा', 'thanda', 'cold to touch', 'body cold']
  };
  const GIVEN = {
    iron: ['आयरन', 'iron', 'ifa', 'आईएफए', 'लोहे की गोली', 'खून की गोली'],
    calcium: ['कैल्शियम', 'calcium'],
    vaccine: ['टीका', 'टीके', 'टीकाकरण', 'vaccine', 'tika', 'teeka', 'injection', 'इंजेक्शन', 'tt'],
    ors: ['ors', 'ओआरएस', 'घोल'],
    deworming: ['कीड़े की गोली', 'albendazole', 'deworming', 'keede ki goli']
  };
  const NEGATIONS = ['नहीं', 'नही', 'nahi', 'nahin', 'no', 'not', 'नो'];

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function kwRegex(list) {
    // word-ish boundary that also works for Devanagari (JS \b does not)
    return new RegExp('(^|[^a-z\\u0900-\\u097f])(' + list.map(escapeRe).join('|') + ')(?=$|[^a-z\\u0900-\\u097f])', 'g');
  }
  function findKw(t, list) {
    const re = kwRegex(list);
    const m = re.exec(t);
    return m ? { index: m.index + m[1].length, end: m.index + m[0].length, word: m[2] } : null;
  }
  function hasKw(t, list, allowNegation) {
    const re = kwRegex(list);
    let m;
    while ((m = re.exec(t)) !== null) {
      if (allowNegation) return true;
      const before = t.slice(Math.max(0, m.index - 4), m.index + m[1].length);
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 10);
      const negAfter = NEGATIONS.some((n) => new RegExp('^\\s*' + escapeRe(n) + '(?=$|[^a-z\\u0900-\\u097f])').test(after));
      const negBefore = /(^|\s)(no|not|बिना)\s*$/.test(before);
      if (!negAfter && !negBefore) return true;
    }
    return false;
  }
  function numberAfter(t, kw, maxGap) {
    const hit = findKw(t, kw);
    if (!hit) return null;
    const m = t.slice(hit.end, hit.end + (maxGap || 25)).match(/(\d+(?:\.\d+)?)/);
    return m ? parseFloat(m[1]) : null;
  }

  // ---------- field extractors ----------
  function extractBP(t) {
    const hit = findKw(t, KW.bp);
    const zone = hit ? t.slice(hit.end, hit.end + 30) : t;
    const re = hit
      ? /(\d{2,3})\s*(?:\/|by|बाय|बटा|over|ओवर|पर|on|के|upon|and|-)?\s*(?:ऊपर\s*)?(\d{2,3})/
      : /(\d{2,3})\s*(?:\/|by|बाय|बटा|over|ओवर)\s*(\d{2,3})/;
    const m = zone.match(re);
    if (!m) return null;
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
    const sys = Math.max(a, b), dia = Math.min(a, b);
    if (sys < 60 || sys > 260 || dia < 30 || dia > 180) return null;
    return { systolic: sys, diastolic: dia };
  }
  function extractHb(t) {
    const v = numberAfter(t, KW.hb, 20);
    return v !== null && v > 2 && v < 20 ? v : null;
  }
  function extractWeight(t) {
    const hit = findKw(t, KW.weight);
    if (!hit) return null;
    const m = t.slice(hit.end, hit.end + 30).match(/(\d+(?:\.\d+)?)\s*(ग्राम|gram|grams|g\b|किलो|kilo|kg|केजी)?/);
    if (!m) return null;
    let v = parseFloat(m[1]);
    if ((m[2] && /ग्राम|gram|^g$/.test(m[2])) || v > 300) v = v / 1000; // grams -> kg
    return v > 0.3 && v < 150 ? Math.round(v * 100) / 100 : null;
  }
  function extractTemp(t) {
    if (!hasKw(t, KW.temp)) return null;
    const v = numberAfter(t, KW.temp, 20);
    if (v === null) return { fever: true, celsius: null };
    const c = v > 45 ? Math.round(((v - 32) * 5 / 9) * 10) / 10 : v; // °F -> °C
    if (c < 30 || c > 44) return { fever: true, celsius: null };
    return { fever: c >= 37.5, celsius: c };
  }
  function extractMonths(t) {
    const m = t.match(/(\d{1,2})\s*(?:महीने|महीना|माह|mahine|mahina|months?|month)/);
    if (!m) return null;
    const v = parseInt(m[1], 10);
    return v >= 1 && v <= 10 ? v : null;
  }
  function extractDays(t) {
    const m = t.match(/(\d{1,2})\s*(?:दिन|din|days?)\s*(?:का|की|के|ka|ki|ke|old)?/);
    return m ? parseInt(m[1], 10) : null;
  }

  const NAME_STOP = ['नाम', 'naam', 'name', 'मरीज', 'patient', 'visit', 'विजिट', 'मिलने', 'आज', 'aaj', 'की', 'ka', 'ki', 'है', 'hai', 'is', 'जी', 'ji'];
  function extractName(raw, t) {
    // name = words before the first number or known keyword
    const all = [].concat(KW.pregnant, KW.newborn, KW.bp, KW.hb, KW.weight, KW.temp,
      ...Object.values(SYMPTOMS), ...Object.values(GIVEN));
    let cut = t.length;
    const d = t.search(/\d/);
    if (d >= 0) cut = Math.min(cut, d);
    const hit = findKw(t, all);
    if (hit) cut = Math.min(cut, hit.index);
    let words = t.slice(0, cut).split(' ').filter(Boolean);
    while (words.length && NAME_STOP.includes(words[0])) words.shift();
    while (words.length && NAME_STOP.includes(words[words.length - 1])) words.pop();
    words = words.slice(0, 4);
    if (!words.length) return null;
    return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  // ---------- main parse ----------
  function parseVisit(rawText) {
    const t = normalise(rawText);
    const v = { raw: rawText, type: null, name: extractName(rawText, t), symptoms: [], given: [] };
    const months = extractMonths(t);
    const days = extractDays(t);
    if (hasKw(t, KW.pregnant, true) || (months && !hasKw(t, KW.newborn, true))) v.type = 'anc';
    else if (hasKw(t, KW.newborn, true)) v.type = 'newborn';
    if (months) v.monthsPregnant = months;
    if (v.type === 'newborn' && days !== null) v.babyAgeDays = days;
    const bp = extractBP(t); if (bp) v.bp = bp;
    const hb = extractHb(t); if (hb !== null) v.hb = hb;
    const w = extractWeight(t); if (w !== null) v.weightKg = w;
    const temp = extractTemp(t); if (temp) v.temp = temp;
    for (const [key, list] of Object.entries(SYMPTOMS)) {
      if (hasKw(t, list, key === 'notFeeding')) v.symptoms.push(key);
    }
    for (const [key, list] of Object.entries(GIVEN)) if (hasKw(t, list)) v.given.push(key);
    return v;
  }

  // fields still needed before a record can be saved
  function missingFields(v) {
    const miss = [];
    if (!v.name) miss.push('name');
    if (!v.type) miss.push('type');
    if (v.type === 'anc' && !v.bp) miss.push('bp');
    if (v.type === 'newborn' && v.weightKg === undefined) miss.push('weight');
    return miss;
  }

  // merge a short spoken answer to a follow-up question
  function applyAnswer(v, field, rawAnswer) {
    const t = normalise(rawAnswer);
    const out = Object.assign({}, v);
    if (field === 'name') {
      const n = extractName(rawAnswer, t) || rawAnswer.trim();
      if (n) out.name = n.charAt(0).toUpperCase() + n.slice(1);
    } else if (field === 'type') {
      if (hasKw(t, KW.newborn, true)) out.type = 'newborn';
      else if (hasKw(t, KW.pregnant, true) || /महिला|mahila|woman|mother|माँ|maa/.test(t)) out.type = 'anc';
    } else if (field === 'bp') {
      const bp = extractBP('bp ' + t);
      if (bp) out.bp = bp;
    } else if (field === 'weight') {
      const w = extractWeight('weight ' + t);
      if (w !== null) out.weightKg = w;
    }
    // the answer may carry extra facts too ("150 by 100, aur sir dard bhi")
    const extra = parseVisit(rawAnswer);
    for (const s of extra.symptoms) if (!out.symptoms.includes(s)) out.symptoms = out.symptoms.concat(s);
    for (const g of extra.given) if (!out.given.includes(g)) out.given = out.given.concat(g);
    if (extra.hb !== undefined && out.hb === undefined) out.hb = extra.hb;
    return out;
  }

  // ---------- danger-sign rules ----------
  // Thresholds follow common ANC / HBNC danger-sign guidance used in ASHA training.
  // Output is a referral prompt for the ASHA, never a diagnosis.
  const LEVEL_RANK = { emergency: 3, urgent: 2, watch: 1 };
  function assessRisk(v) {
    const f = [];
    const add = (level, code, en, hi) => f.push({ level, code, en, hi });
    const sym = new Set(v.symptoms || []);
    if (v.type === 'anc') {
      if (sym.has('convulsions')) add('emergency', 'convulsions', 'Fits / convulsions in pregnancy - call 108 now', 'गर्भावस्था में दौरे - अभी 108 बुलाएँ');
      if (sym.has('bleeding')) add('emergency', 'bleeding', 'Bleeding in pregnancy - call 108, go to FRU now', 'गर्भावस्था में खून बहना - अभी 108 बुलाएँ');
      if (v.bp) {
        const { systolic: s, diastolic: d } = v.bp;
        if (s >= 160 || d >= 110) add('urgent', 'severe_bp', 'Very high BP (' + s + '/' + d + ') - refer to PHC today', 'बीपी बहुत ज़्यादा है - आज ही पीएचसी भेजें');
        else if (s >= 140 || d >= 90) add('urgent', 'high_bp', 'High BP (' + s + '/' + d + ') - refer to PHC today', 'बीपी ज़्यादा है - आज ही पीएचसी भेजें');
        if ((s >= 140 || d >= 90) && (sym.has('headache') || sym.has('blurredVision'))) {
          add('emergency', 'pre_eclampsia_signs', 'High BP with headache/blurred vision - urgent referral', 'बीपी ज़्यादा और सिरदर्द या धुंधला दिखना - तुरंत अस्पताल भेजें');
        }
      }
      if (v.hb !== undefined) {
        if (v.hb < 7) add('urgent', 'severe_anaemia', 'Severe anaemia (Hb ' + v.hb + ') - refer to PHC', 'खून की बहुत कमी - पीएचसी भेजें');
        else if (v.hb < 11) add('watch', 'anaemia', 'Anaemia (Hb ' + v.hb + ') - daily iron tablets, recheck in 1 month', 'खून की कमी - रोज़ आयरन की गोली, एक महीने में दोबारा जाँच');
      }
      if (sym.has('swelling') && !(v.bp && (v.bp.systolic >= 140 || v.bp.diastolic >= 90))) add('watch', 'swelling', 'Swelling - recheck BP within 2 days', 'सूजन - दो दिन में बीपी दोबारा जाँचें');
      if (sym.has('reducedMovement')) add('urgent', 'reduced_movement', 'Reduced baby movement - refer today', 'बच्चे की हलचल कम - आज ही भेजें');
      if (v.temp && v.temp.fever) add('watch', 'fever', 'Fever - check for infection, follow up tomorrow', 'बुखार - कल फिर देखें');
    }
    if (v.type === 'newborn') {
      if (sym.has('convulsions')) add('emergency', 'nb_convulsions', 'Newborn fits - call 108 now', 'नवजात को दौरे - अभी 108 बुलाएँ');
      if (sym.has('notFeeding')) add('urgent', 'nb_not_feeding', 'Not feeding well - refer today', 'बच्चा दूध नहीं पी रहा - आज ही भेजें');
      if (sym.has('fastBreathing')) add('urgent', 'nb_fast_breathing', 'Fast breathing - refer today', 'तेज़ सांस - आज ही भेजें');
      if (sym.has('cold')) add('urgent', 'nb_cold', 'Baby cold to touch - keep warm, refer', 'बच्चा ठंडा है - गर्म रखें, अस्पताल भेजें');
      if (v.temp && v.temp.fever) add('urgent', 'nb_fever', 'Newborn fever - refer today', 'नवजात को बुखार - आज ही भेजें');
      if (v.weightKg !== undefined) {
        if (v.weightKg < 1.8) add('urgent', 'nb_very_low_weight', 'Very low weight (' + v.weightKg + ' kg) - refer to SNCU', 'वज़न बहुत कम - एसएनसीयू भेजें');
        else if (v.weightKg < 2.5) add('watch', 'nb_low_weight', 'Low birth weight (' + v.weightKg + ' kg) - extra home visits, keep warm', 'वज़न कम - ज़्यादा बार घर जाएँ, बच्चे को गर्म रखें');
      }
    }
    f.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
    const level = f.length ? f[0].level : 'normal';
    return { level, flags: f };
  }

  // ---------- spoken read-back ----------
  const GIVEN_HI = { iron: 'आयरन की गोली', calcium: 'कैल्शियम', vaccine: 'टीका', ors: 'ओ आर एस', deworming: 'कीड़े की गोली' };
  const GIVEN_EN = { iron: 'iron tablets', calcium: 'calcium', vaccine: 'vaccine', ors: 'ORS', deworming: 'deworming tablet' };
  function readBack(v, risk, lang) {
    const hi = lang !== 'en';
    const p = [];
    p.push(v.name || (hi ? 'नाम नहीं मिला' : 'no name'));
    if (v.type === 'anc') p.push(hi ? (v.monthsPregnant ? v.monthsPregnant + ' महीने की गर्भवती' : 'गर्भवती') : (v.monthsPregnant ? v.monthsPregnant + ' months pregnant' : 'pregnant'));
    if (v.type === 'newborn') p.push(hi ? 'नवजात शिशु' + (v.babyAgeDays !== undefined ? ', ' + v.babyAgeDays + ' दिन' : '') : 'newborn' + (v.babyAgeDays !== undefined ? ', ' + v.babyAgeDays + ' days old' : ''));
    if (v.bp) p.push((hi ? 'बीपी ' + v.bp.systolic + ' बटा ' : 'BP ' + v.bp.systolic + ' over ') + v.bp.diastolic);
    if (v.hb !== undefined) p.push((hi ? 'एचबी ' : 'Hb ') + v.hb);
    if (v.weightKg !== undefined) p.push((hi ? 'वज़न ' + v.weightKg + ' किलो' : 'weight ' + v.weightKg + ' kg'));
    if (v.given && v.given.length) p.push((hi ? 'दिया: ' : 'given: ') + v.given.map((g) => (hi ? GIVEN_HI : GIVEN_EN)[g]).join(', '));
    let s = p.join(', ') + '. ';
    if (risk.flags.length) s += (hi ? 'खतरे के संकेत: ' : 'Danger signs: ') + risk.flags.map((x) => (hi ? x.hi : x.en)).join('. ') + '. ';
    else s += hi ? 'कोई खतरे का संकेत नहीं। ' : 'No danger signs. ';
    s += hi ? 'सेव करूँ? हाँ या नहीं बोलिए।' : 'Shall I save? Say yes or no.';
    return s;
  }

  const QUESTIONS = {
    name: { hi: 'मरीज़ का नाम क्या है?', en: 'What is the patient\'s name?' },
    type: { hi: 'यह गर्भवती महिला की विज़िट है या नवजात शिशु की?', en: 'Is this a pregnant woman or a newborn visit?' },
    bp: { hi: 'बीपी कितना था?', en: 'What was the BP?' },
    weight: { hi: 'बच्चे का वज़न कितना है?', en: 'What is the baby\'s weight?' }
  };

  // ---------- intents for the idle state ----------
  function detectIntent(raw) {
    const t = normalise(raw);
    if (/(नहीं|नही|nahi|nahin|^no$|^no |galat|गलत|cancel|रद्द|दोबारा|dobara)/.test(t)) return 'no';
    if (/(हाँ|हां|^हा$|haan|^han$|^ha$|yes|save|सेव|ठीक|theek|okay|^ok|सही|sahi|कर दो|kar do)/.test(t)) return 'yes';
    if (/(फॉलो|फ़ॉलो|follow|किससे मिलना|kisse milna|high risk|हाई रिस्क|खतरे वाले)/.test(t)) return 'followup';
    if (/(रिपोर्ट|report|summary|सारांश|आज का हिसाब|aaj ka hisaab|आज की|aaj ki)/.test(t)) return 'summary';
    return null;
  }

  return { normalise, parseVisit, missingFields, applyAnswer, assessRisk, readBack, detectIntent, QUESTIONS, LEVEL_RANK };
});
