/*
 * AshaVaani parser + danger-sign rules + visit scheduling.
 * Turns one spoken home-visit note (Hindi in Devanagari, Hinglish or English)
 * into a structured visit record, checks it against danger-sign rules and
 * works out the next visit date (spoken, or suggested from risk + schedule).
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
    'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'पन्द्रह': 15, 'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20,
    'इक्कीस': 21, 'बाईस': 22, 'तेईस': 23, 'चौबीस': 24, 'पच्चीस': 25, 'छब्बीस': 26, 'सत्ताईस': 27, 'अट्ठाईस': 28, 'उनतीस': 29, 'तीस': 30, 'इकतीस': 31,
    'ek': 1, 'do': 2, 'teen': 3, 'char': 4, 'chaar': 4, 'paanch': 5, 'panch': 5, 'chhe': 6, 'che': 6, 'saat': 7, 'aath': 8, 'nau': 9, 'das': 10,
    'gyarah': 11, 'barah': 12, 'pandrah': 15, 'solah': 16, 'satrah': 17, 'bees': 20, 'pachis': 25, 'tees': 30,
    'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10
  };
  const TENS = { 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90 };
  const UNIT_WORDS = '(महीने|महीना|माह|mahine|mahina|months?|दिन|din|days?|किलो|kilo|kg|हफ्ते|हफ़्ते|हफ्ता|सप्ताह|hafte|hafta|weeks?|तारीख|tarikh|tareekh|सौ|sau|hundred)';

  function normalise(text) {
    let t = String(text || '').toLowerCase();
    t = t.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d]);
    t = t.replace(/[,،।]/g, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
    // "6 point 8" / "6 पॉइंट 8" -> 6.8
    t = t.replace(/(\d+)\s*(?:point|पॉइंट|पॉइन्ट|प्वाइंट|दशमलव)\s*(\d+)/g, '$1.$2');
    // "डेढ़" -> 1.5, "ढाई" -> 2.5 (common for weights and "डेढ़ सौ" = 150)
    t = t.replace(/(^|\s)(?:डेढ़|डेढ|dedh|derh)(?=\s|$)/g, '$11.5');
    t = t.replace(/(^|\s)(?:ढाई|dhai)(?=\s|$)/g, '$12.5');
    // tens words are unambiguous: "बटा अस्सी" -> "बटा 80"
    t = t.replace(new RegExp('(^|\\s)(' + Object.keys(TENS).join('|') + ')(?=\\s|$)', 'g'), (m, pre, w) => pre + TENS[w]);
    // number words only when followed by a unit (or after "सौ"), so "goli do" (give) is not read as 2
    const words = Object.keys(NUMBER_WORDS).join('|');
    t = t.replace(new RegExp('(^|\\s)(' + words + ')\\s+' + UNIT_WORDS, 'g'), (m, pre, w, unit) => pre + NUMBER_WORDS[w] + ' ' + unit);
    t = t.replace(new RegExp('(सौ|sau)\\s+(' + words + ')(?=\\s|$)', 'g'), (m, h, w) => h + ' ' + NUMBER_WORDS[w]);
    // "1 सौ 20" -> 120, "1.5 सौ" -> 150, "17 सौ" -> 1700, "सौ" -> 100
    t = t.replace(/(^|\s)(?:(\d+(?:\.\d+)?)\s+)?(?:सौ|sau)(?:\s+(\d{1,2})(?![\d.]))?(?=\s|$)/g,
      (m, pre, a, b) => pre + String(Math.round((a ? parseFloat(a) : 1) * 100) + (b ? parseInt(b, 10) : 0)));
    return t.replace(/\s+/g, ' ').trim();
  }

  // ---------- keyword tables ----------
  const KW = {
    pregnant: ['गर्भवती', 'प्रेग्नेंट', 'प्रेगनेंट', 'प्रेग्नेंसी', 'प्रेगनेंसी', 'pregnant', 'garbhvati', 'garbhwati', 'गर्भ', 'pregnancy'],
    newborn: ['नवजात', 'newborn', 'new born', 'शिशु', 'बच्चा', 'बच्चे', 'बच्ची', 'बेबी', 'बालक', 'बालिका', 'baby', 'bachcha', 'baccha', 'bachha', 'bacha', 'bachche', 'bachi', 'navjaat', 'shishu'],
    bp: ['बीपी', 'बी पी', 'ब्लड प्रेशर', 'प्रेशर', 'blood pressure', 'pressure', 'bp', 'b p'],
    hb: ['एचबी', 'एच बी', 'हीमोग्लोबिन', 'हिमोग्लोबिन', 'hemoglobin', 'haemoglobin', 'hb', 'h b'],
    weight: ['वजन', 'वज़न', 'वेट', 'वेइट', 'weight', 'wajan', 'vajan', 'wazan'],
    temp: ['बुखार', 'फीवर', 'तापमान', 'टेंपरेचर', 'टेम्परेचर', 'fever', 'temperature', 'temp', 'bukhar']
  };
  const SYMPTOMS = {
    bleeding: ['खून बह', 'खून आ', 'ब्लीडिंग', 'bleeding', 'khoon beh', 'khoon aa', 'रक्तस्राव'],
    headache: ['सिर दर्द', 'सिरदर्द', 'सर दर्द', 'headache', 'sir dard', 'sar dard'],
    blurredVision: ['धुंधला', 'धुँधला', 'blurred', 'blurry', 'dhundhla', 'kam dikh', 'कम दिख'],
    swelling: ['सूजन', 'स्वेलिंग', 'swelling', 'soojan', 'sujan'],
    convulsions: ['दौरा', 'दौरे', 'झटके', 'convulsion', 'fits', 'seizure', 'daura', 'jhatke'],
    notFeeding: ['दूध नहीं', 'दूध नही', 'not feeding', 'doodh nahi', 'feeding nahi', 'पी नहीं रहा', 'पी नहीं रही'],
    fastBreathing: ['तेज सांस', 'तेज़ सांस', 'तेज साँस', 'fast breathing', 'tez saans', 'saans tez', 'सांस तेज'],
    reducedMovement: ['हलचल कम', 'हलचल नहीं', 'movement kam', 'reduced movement', 'halchal kam', 'halchal nahi'],
    cold: ['ठंडा', 'thanda', 'cold to touch', 'body cold']
  };
  const GIVEN = {
    iron: ['आयरन', 'iron', 'ifa', 'आईएफए', 'लोहे की गोली', 'खून की गोली'],
    calcium: ['कैल्शियम', 'calcium'],
    vaccine: ['टीका', 'टीके', 'टीकाकरण', 'वैक्सीन', 'vaccine', 'tika', 'teeka', 'injection', 'इंजेक्शन', 'tt'],
    ors: ['ors', 'ओआरएस', 'घोल'],
    deworming: ['कीड़े की गोली', 'albendazole', 'deworming', 'keede ki goli']
  };
  // phrases that introduce the next visit date
  const NEXT_KW = ['अगली विज़िट', 'अगली विजिट', 'अगली विसिट', 'अगली बार', 'अगली मुलाकात', 'अगली तारीख', 'अगली जांच', 'अगली जाँच',
    'नेक्स्ट विजिट', 'नेक्स्ट विज़िट', 'agli visit', 'agli baar', 'agli bar', 'agli tarikh', 'agli jaanch', 'next visit', 'next checkup', 'follow up', 'follow-up',
    'फॉलो अप', 'फ़ॉलो अप', 'दोबारा', 'dobara', 'फिर से आना', 'फिर आना', 'फिर आऊंगी', 'फिर आऊँगी', 'phir aana', 'phir se aana', 'phir aaungi'];
  const NEGATIONS = ['नहीं', 'नही', 'nahi', 'nahin', 'no', 'not', 'नो'];
  const FIELD_STOP = [].concat(KW.hb, KW.weight, KW.temp, KW.pregnant, NEXT_KW, ...Object.values(GIVEN));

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

  // ---------- dates ----------
  const DAY_MS = 86400000;
  function startOfDay(d) { const x = d ? new Date(d) : new Date(); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); }
  function addDays(d, n) { const x = startOfDay(d); x.setDate(x.getDate() + Number(n)); return x; }
  function lastDay(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function addMonths(d, n) {
    const x = startOfDay(d); const day = x.getDate();
    x.setDate(1); x.setMonth(x.getMonth() + Number(n));
    x.setDate(Math.min(day, lastDay(x.getFullYear(), x.getMonth())));
    return x;
  }
  function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS); }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function fromYmd(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
  function dayOfMonth(today, n) {
    if (n < 1 || n > 31) return null;
    const y = today.getFullYear(), mo = today.getMonth();
    if (n > today.getDate() && n <= lastDay(y, mo)) return new Date(y, mo, n);
    const nm = new Date(y, mo + 1, 1);
    return new Date(nm.getFullYear(), nm.getMonth(), Math.min(n, lastDay(nm.getFullYear(), nm.getMonth())));
  }
  function nextWeekday(today, wd) { return addDays(today, ((wd - today.getDay() + 7) % 7) || 7); }

  const MONTHS = [['जनवरी', 'january', 'jan'], ['फरवरी', 'फ़रवरी', 'february', 'feb'], ['मार्च', 'march', 'mar'], ['अप्रैल', 'april', 'apr'],
    ['मई', 'may'], ['जून', 'june', 'jun'], ['जुलाई', 'july', 'jul'], ['अगस्त', 'august', 'aug'], ['सितंबर', 'सितम्बर', 'september', 'sept', 'sep'],
    ['अक्टूबर', 'अक्तूबर', 'october', 'oct'], ['नवंबर', 'नवम्बर', 'november', 'nov'], ['दिसंबर', 'दिसम्बर', 'december', 'dec']];
  const WEEKDAYS = [['रविवार', 'इतवार', 'ravivar', 'itvar', 'sunday'], ['सोमवार', 'somvar', 'monday'], ['मंगलवार', 'mangalvar', 'tuesday'],
    ['बुधवार', 'budhvar', 'wednesday'], ['गुरुवार', 'बृहस्पतिवार', 'वीरवार', 'guruvar', 'brihaspativar', 'veervar', 'thursday'],
    ['शुक्रवार', 'shukravar', 'friday'], ['शनिवार', 'shanivar', 'saturday']];
  const B = '(?=$|[^a-z\\u0900-\\u097f])';          // right word boundary
  const LB = '(?:^|[^a-z\\u0900-\\u097f])';          // left word boundary (consumes one char)
  const DAY_W = '(?:दिनों|दिन|din|days?)';
  const WEEK_W = '(?:हफ्तों|हफ्ते|हफ़्ते|हफ्ता|हफ़्ता|सप्ताह|hafton|hafte|hafta|weeks?)';
  const MONTH_W = '(?:महीनों|महीने|महीना|माह|mahine|mahina|months?)';
  const NEXT_W = '(?:अगले|अगला|अगली|agle|agla|agli|next)';
  const AFTER = '(?:बाद|baad|bad|later)';
  const alt = (list) => '(?:' + list.map(escapeRe).join('|') + ')';
  const R = (s) => new RegExp(s);

  // unambiguous anywhere in the note: "5 din baad", "agle hafte", "agle somvar"
  const STRICT = [
    [R('(\\d{1,3})\\s*' + DAY_W + '\\s*(?:बाद|में|मे|baad|bad|mein|me|later)' + B), (m, d) => addDays(d, m[1])],
    [R(LB + '(?:in|after)\\s+(\\d{1,3})\\s*days?' + B), (m, d) => addDays(d, m[1])],
    [R('(\\d{1,2})\\s*' + WEEK_W + '\\s*' + AFTER + B), (m, d) => addDays(d, 7 * m[1])],
    [R(LB + '(?:in|after)\\s+(\\d{1,2})\\s*weeks?' + B), (m, d) => addDays(d, 7 * m[1])],
    [R('(\\d{1,2})\\s*' + MONTH_W + '\\s*' + AFTER + B), (m, d) => addMonths(d, m[1])],
    [R(LB + NEXT_W + '\\s*' + WEEK_W + B), (m, d) => addDays(d, 7)],
    [R(LB + NEXT_W + '\\s*' + MONTH_W + B), (m, d) => addMonths(d, 1)]
  ].concat(WEEKDAYS.map((names, i) => [R(LB + NEXT_W + '\\s*' + alt(names) + B), (m, d) => nextWeekday(d, i)]));
  // only near a next-visit phrase: "15 tarikh", "5 दिसंबर" (could otherwise be a due date)
  const WINDOW = [[R('(\\d{1,2})\\s*(?:तारीख़|तारीख|tarikh|tareekh|tarik|date)' + B), (m, d) => dayOfMonth(d, +m[1])]]
    .concat(...MONTHS.map((names, i) => [
      [R('(\\d{1,2})\\s*' + alt(names) + B), (m, d) => monthDay(d, i, +m[1])],
      [R(LB + alt(names) + '\\s*(\\d{1,2})(?!\\d)'), (m, d) => monthDay(d, i, +m[1])]
    ]));
  // only right after a next-visit phrase: "agli visit kal", "agli visit 10 din", "agli visit somvar"
  const LOOSE_NEAR = [
    [R(LB + '(?:परसों|परसो|parson|parso)' + B), (m, d) => addDays(d, 2)],
    [R(LB + '(?:कल|kal|tomorrow)' + B), (m, d) => addDays(d, 1)]
  ];
  const LOOSE = LOOSE_NEAR.concat([
    [R('(\\d{1,3})\\s*' + DAY_W + B), (m, d) => addDays(d, m[1])],
    [R('(\\d{1,2})\\s*' + WEEK_W + B), (m, d) => addDays(d, 7 * m[1])],
    [R('(\\d{1,2})\\s*' + MONTH_W + B), (m, d) => addMonths(d, m[1])]
  ]).concat(WEEKDAYS.map((names, i) => [R(LB + alt(names) + B), (m, d) => nextWeekday(d, i)]));

  function monthDay(today, mo, day) {
    if (day < 1 || day > 31) return null;
    let y = today.getFullYear();
    let d = new Date(y, mo, Math.min(day, lastDay(y, mo)));
    if (d < today) { y += 1; d = new Date(y, mo, Math.min(day, lastDay(y, mo))); }
    return d;
  }
  function findDate(z, offset, patterns, today) {
    for (const [re, fn] of patterns) {
      const m = z.match(re);
      if (!m) continue;
      const d = fn(m, today);
      if (d) return { date: d, start: offset + m.index, end: offset + m.index + m[0].length };
    }
    return null;
  }
  // returns { date: 'YYYY-MM-DD', spans: [[start, end], ...] } so the phrase can be removed before other parsing
  function parseNextVisit(t, today) {
    const kw = findKw(t, NEXT_KW);
    let hit = findDate(t, 0, STRICT, today);
    if (!hit && kw) {
      const after = t.slice(kw.end, kw.end + 45);
      const bStart = Math.max(0, kw.index - 30);
      const before = t.slice(bStart, kw.index);
      hit = findDate(after, kw.end, WINDOW, today) || findDate(after, kw.end, LOOSE, today) ||
        findDate(before, bStart, WINDOW, today) || findDate(before, bStart, LOOSE_NEAR, today);
    }
    if (!hit) return null;
    const gap = daysBetween(today, hit.date);
    if (gap < 0 || gap > 366) return null;
    const spans = [[hit.start, hit.end]];
    if (kw) spans.push([kw.index, kw.end]);
    return { date: ymd(hit.date), spans };
  }
  function maskSpans(t, spans) {
    const c = t.split('');
    for (const [s, e] of spans) for (let i = s; i < e; i++) c[i] = ' ';
    return c.join('').replace(/\s+/g, ' ').trim();
  }

  // ---------- field extractors ----------
  // After the word "BP": any short joining word between the two numbers ("by", "बाय", "बाई", "बटा", "बटे", "/",
  // "के ऊपर"...), but never reaching into the next field ("bp 120 weight 52" is not a BP).
  // Without the word "BP": only an explicit "120/80" or "120 by 80".
  function extractBP(t) {
    const hit = findKw(t, KW.bp);
    let m;
    if (hit) {
      let zone = t.slice(hit.end, hit.end + 40);
      const stop = findKw(zone, FIELD_STOP);
      if (stop) zone = zone.slice(0, stop.index);
      m = zone.match(/(\d{2,3})(?!\d)\D{0,12}?(\d{2,3})(?!\d)/);
    } else {
      m = t.match(/(\d{2,3})\s*(?:\/|by|बाय|बाई|बटा|बटे|over|ओवर|upon)\s*(\d{2,3})(?!\d)/);
    }
    if (!m) return null;
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
    const sys = Math.max(a, b), dia = Math.min(a, b);
    if (sys < 60 || sys > 260 || dia < 30 || dia > 180) return null;
    return { systolic: sys, diastolic: dia };
  }
  const NORMAL_RE = /(नॉर्मल|नार्मल|normal|ठीक|theek|thik|सही|sahi)/;
  function bpSaidNormal(t) {
    const hit = findKw(t, KW.bp);
    if (!hit) return false;
    const z = t.slice(hit.end, hit.end + 25);
    return NORMAL_RE.test(z) && !/(नहीं|नही|nahi|nahin|not)/.test(z);
  }
  function extractHb(t) {
    const v = numberAfter(t, KW.hb, 20);
    return v !== null && v > 2 && v < 20 ? v : null;
  }
  function extractWeight(t) {
    const hit = findKw(t, KW.weight);
    if (!hit) return null;
    const zone = t.slice(hit.end, hit.end + 30);
    const kgg = zone.match(/(\d+)\s*(?:किलो|kilo|kg|केजी)\s*(\d{2,3})\s*(?:ग्राम|gram|grams|g)(?![a-z])/);
    if (kgg) return Math.round((parseInt(kgg[1], 10) + parseInt(kgg[2], 10) / 1000) * 100) / 100;
    const m = zone.match(/(\d+(?:\.\d+)?)\s*(ग्राम|gram|grams|g\b|किलो|kilo|kg|केजी)?/);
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

  const NAME_STOP = ['नाम', 'naam', 'name', 'मरीज', 'मरीज़', 'patient', 'visit', 'विजिट', 'मिलने', 'आज', 'aaj', 'की', 'का', 'ka', 'ki', 'है', 'hai', 'is', 'जी', 'ji', 'को', 'ko',
    'उसका', 'उनका', 'इसका', 'इनका', 'मेरा', 'uska', 'unka', 'iska', 'mera', 'my', 'her', 'his', 'the'];
  // name = words before the first number or keyword, or the words right after "नाम / naam / name"
  function extractName(t) {
    const nm = t.match(/(?:^|\s)(?:नाम|naam|name)\s+(.*)$/);
    if (nm) { const n = nameFrom(nm[1]); if (n) return n; }
    return nameFrom(t);
  }
  function nameFrom(z) {
    const all = [].concat(KW.pregnant, KW.newborn, KW.bp, KW.hb, KW.weight, KW.temp, NEXT_KW,
      ...Object.values(SYMPTOMS), ...Object.values(GIVEN));
    let cut = z.length;
    const d = z.search(/\d/);
    if (d >= 0) cut = Math.min(cut, d);
    const hit = findKw(z, all);
    if (hit) cut = Math.min(cut, hit.index);
    let words = z.slice(0, cut).split(' ').filter(Boolean);
    const named = words.findIndex((w) => w === 'नाम' || w === 'naam' || w === 'name');
    if (named >= 0 && named < words.length - 1) words = words.slice(named + 1);
    while (words.length && NAME_STOP.includes(words[0])) words.shift();
    while (words.length && NAME_STOP.includes(words[words.length - 1])) words.pop();
    words = words.slice(0, 4);
    if (!words.length) return null;
    return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  // ---------- main parse ----------
  function parseVisit(rawText, opts) {
    const today = startOfDay(opts && opts.today);
    const t0 = normalise(rawText);
    const nv = parseNextVisit(t0, today);
    const t = nv ? maskSpans(t0, nv.spans) : t0;   // remove "agli visit 5 din baad" before reading other fields
    const v = { raw: rawText, type: null, name: extractName(t), symptoms: [], given: [] };
    const months = extractMonths(t);
    const days = extractDays(t);
    if (hasKw(t, KW.pregnant, true) || (months && !hasKw(t, KW.newborn, true))) v.type = 'anc';
    else if (hasKw(t, KW.newborn, true)) v.type = 'newborn';
    if (months) v.monthsPregnant = months;
    if (v.type === 'newborn' && days !== null) v.babyAgeDays = days;
    const bp = extractBP(t); if (bp) v.bp = bp; else if (bpSaidNormal(t)) v.bpNormal = true;
    const hb = extractHb(t); if (hb !== null) v.hb = hb;
    const w = extractWeight(t); if (w !== null) v.weightKg = w;
    const temp = extractTemp(t); if (temp) v.temp = temp;
    for (const [key, list] of Object.entries(SYMPTOMS)) {
      if (hasKw(t, list, key === 'notFeeding')) v.symptoms.push(key);
    }
    for (const [key, list] of Object.entries(GIVEN)) if (hasKw(t, list)) v.given.push(key);
    if (nv) { v.nextVisit = nv.date; v.nextVisitSource = 'spoken'; }
    return v;
  }

  // "Sunita ki agli visit kal" - only a date for an existing patient, no visit data
  function isScheduleOnly(v) {
    return v.nextVisitSource === 'spoken' && !v.type && !v.bp && v.hb === undefined && v.weightKg === undefined &&
      !v.temp && !v.symptoms.length && !v.given.length && v.monthsPregnant === undefined;
  }

  // fields still needed before a record can be saved
  function missingFields(v) {
    const miss = [];
    if (!v.name) miss.push('name');
    if (!v.type) miss.push('type');
    if (v.type === 'anc' && !v.bp && !v.bpSkipped && !v.bpNormal) miss.push('bp');
    if (v.type === 'newborn' && v.weightKg === undefined && !v.weightSkipped) miss.push('weight');
    return miss;
  }

  // "नहीं लिया", "pata nahi", "machine nahi thi", "skip" -> the reading was not taken
  const SKIP_RE = /(नहीं|नही|nahi|nahin|^no(?=$|\s)|not|skip|छोड़|छोड|chhod|chod|पता नहीं|pata nahi|baad mein|बाद में|don'?t know)/;
  function isSkipAnswer(raw) { return SKIP_RE.test(normalise(raw)); }
  function skipField(v, field) {
    const out = Object.assign({}, v);
    if (field === 'bp') out.bpSkipped = true;
    if (field === 'weight') out.weightSkipped = true;
    return out;
  }

  // merge a short spoken answer to a follow-up question
  function applyAnswer(v, field, rawAnswer, opts) {
    const t = normalise(rawAnswer);
    const out = Object.assign({}, v);
    if (field === 'name') {
      const n = extractName(t) || rawAnswer.trim();
      if (n) out.name = n.charAt(0).toUpperCase() + n.slice(1);
    } else if (field === 'type') {
      if (hasKw(t, KW.newborn, true) || /बेटा|बेटी|लड़का|लड़की|child|beta|beti|ladka|ladki/.test(t)) out.type = 'newborn';
      else if (hasKw(t, KW.pregnant, true) || /महिला|औरत|पेट से|उम्मीद से|mahila|aurat|pet se|ummeed se|woman|mother|माँ|maa/.test(t)) out.type = 'anc';
    } else if (field === 'bp') {
      const bp = extractBP('bp ' + t);
      if (bp) { out.bp = bp; delete out.bpSkipped; delete out.bpNormal; }
      else if (isSkipAnswer(rawAnswer)) out.bpSkipped = true;
      else if (NORMAL_RE.test(t)) out.bpNormal = true;   // answer "normal tha" / "ठीक था"
    } else if (field === 'weight') {
      const w = extractWeight('weight ' + t);
      if (w !== null) { out.weightKg = w; delete out.weightSkipped; } else if (isSkipAnswer(rawAnswer)) out.weightSkipped = true;
    }
    // the answer may carry extra facts too ("150 by 100, aur sir dard bhi")
    const extra = parseVisit(rawAnswer, opts);
    for (const s of extra.symptoms) if (!out.symptoms.includes(s)) out.symptoms = out.symptoms.concat(s);
    for (const g of extra.given) if (!out.given.includes(g)) out.given = out.given.concat(g);
    if (extra.hb !== undefined && out.hb === undefined) out.hb = extra.hb;
    if (extra.nextVisit) { out.nextVisit = extra.nextVisit; out.nextVisitSource = 'spoken'; }
    return out;
  }

  // ---------- danger-sign rules ----------
  // Thresholds follow common ANC / HBNC danger-sign guidance used in ASHA training.
  // Output is a referral prompt for the ASHA, never a diagnosis.
  // `days` = when the ASHA should check on this person again.
  const LEVEL_RANK = { emergency: 3, urgent: 2, watch: 1 };
  function assessRisk(v) {
    const f = [];
    const add = (level, code, en, hi, days) => f.push({ level, code, en, hi, days });
    const sym = new Set(v.symptoms || []);
    if (v.type === 'anc') {
      if (sym.has('convulsions')) add('emergency', 'convulsions', 'Fits / convulsions in pregnancy - call 108 now', 'गर्भावस्था में दौरे - अभी 108 बुलाएँ', 1);
      if (sym.has('bleeding')) add('emergency', 'bleeding', 'Bleeding in pregnancy - call 108, go to FRU now', 'गर्भावस्था में खून बहना - अभी 108 बुलाएँ', 1);
      if (v.bp) {
        const { systolic: s, diastolic: d } = v.bp;
        if (s >= 160 || d >= 110) add('urgent', 'severe_bp', 'Very high BP (' + s + '/' + d + ') - refer to PHC today', 'बीपी बहुत ज़्यादा है - आज ही पीएचसी भेजें', 1);
        else if (s >= 140 || d >= 90) add('urgent', 'high_bp', 'High BP (' + s + '/' + d + ') - refer to PHC today', 'बीपी ज़्यादा है - आज ही पीएचसी भेजें', 1);
        if ((s >= 140 || d >= 90) && (sym.has('headache') || sym.has('blurredVision'))) {
          add('emergency', 'pre_eclampsia_signs', 'High BP with headache/blurred vision - urgent referral', 'बीपी ज़्यादा और सिरदर्द या धुंधला दिखना - तुरंत अस्पताल भेजें', 1);
        }
      }
      if (v.hb !== undefined) {
        if (v.hb < 7) add('urgent', 'severe_anaemia', 'Severe anaemia (Hb ' + v.hb + ') - refer to PHC', 'खून की बहुत कमी - पीएचसी भेजें', 1);
        else if (v.hb < 11) add('watch', 'anaemia', 'Anaemia (Hb ' + v.hb + ') - daily iron tablets, check in 2 weeks', 'खून की कमी - रोज़ आयरन की गोली, दो हफ्ते में फिर देखें', 14);
      }
      if (sym.has('swelling') && !(v.bp && (v.bp.systolic >= 140 || v.bp.diastolic >= 90))) add('watch', 'swelling', 'Swelling - recheck BP within 2 days', 'सूजन - दो दिन में बीपी दोबारा जाँचें', 2);
      if (sym.has('reducedMovement')) add('urgent', 'reduced_movement', 'Reduced baby movement - refer today', 'बच्चे की हलचल कम - आज ही भेजें', 1);
      if (v.temp && v.temp.fever) add('watch', 'fever', 'Fever - check for infection, follow up tomorrow', 'बुखार - कल फिर देखें', 1);
      if (!v.bp && v.bpSkipped) add('watch', 'bp_not_taken', 'BP not taken - get it checked at the VHND / PHC this week', 'बीपी नहीं लिया - इस हफ्ते वीएचएनडी या पीएचसी पर जाँच करवाएँ', 7);
    }
    if (v.type === 'newborn') {
      if (sym.has('convulsions')) add('emergency', 'nb_convulsions', 'Newborn fits - call 108 now', 'नवजात को दौरे - अभी 108 बुलाएँ', 1);
      if (sym.has('notFeeding')) add('urgent', 'nb_not_feeding', 'Not feeding well - refer today', 'बच्चा दूध नहीं पी रहा - आज ही भेजें', 1);
      if (sym.has('fastBreathing')) add('urgent', 'nb_fast_breathing', 'Fast breathing - refer today', 'तेज़ सांस - आज ही भेजें', 1);
      if (sym.has('cold')) add('urgent', 'nb_cold', 'Baby cold to touch - keep warm, refer', 'बच्चा ठंडा है - गर्म रखें, अस्पताल भेजें', 1);
      if (v.temp && v.temp.fever) add('urgent', 'nb_fever', 'Newborn fever - refer today', 'नवजात को बुखार - आज ही भेजें', 1);
      if (v.weightKg !== undefined) {
        if (v.weightKg < 1.8) add('urgent', 'nb_very_low_weight', 'Very low weight (' + v.weightKg + ' kg) - refer to SNCU', 'वज़न बहुत कम - एसएनसीयू भेजें', 1);
        else if (v.weightKg < 2.5) add('watch', 'nb_low_weight', 'Low birth weight (' + v.weightKg + ' kg) - extra home visits, keep warm', 'वज़न कम - ज़्यादा बार घर जाएँ, बच्चे को गर्म रखें', 2);
      }
      if (v.weightKg === undefined && v.weightSkipped) add('watch', 'weight_not_taken', 'Weight not taken - weigh the baby at the next visit', 'वज़न नहीं लिया - अगली विज़िट पर बच्चे का वज़न लें', 2);
    }
    f.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
    const level = f.length ? f[0].level : 'normal';
    return { level, flags: f };
  }

  // ---------- next visit suggestion ----------
  // Home-based newborn care visit days (institutional births): 3, 7, 14, 21, 28, 42.
  const HBNC_DAYS = [3, 7, 14, 21, 28, 42];
  function routineGap(v) {
    if (v.type === 'anc') {
      return v.monthsPregnant >= 9
        ? { days: 7, en: '9th month - weekly visit', hi: 'नौवाँ महीना - हर हफ्ते विज़िट' }
        : { days: 30, en: 'routine monthly pregnancy visit', hi: 'हर महीने की नियमित विज़िट' };
    }
    if (v.type === 'newborn') {
      if (v.babyAgeDays === undefined) return { days: 7, en: 'newborn weekly visit', hi: 'नवजात - हर हफ्ते विज़िट' };
      const next = HBNC_DAYS.find((d) => d > v.babyAgeDays);
      if (next) return { days: next - v.babyAgeDays, en: 'newborn care schedule: day ' + next + ' visit', hi: 'नवजात देखभाल: ' + next + 'वें दिन की विज़िट' };
      return { days: 30, en: 'monthly child visit', hi: 'हर महीने बच्चे की विज़िट' };
    }
    return { days: 30, en: 'routine visit', hi: 'नियमित विज़िट' };
  }
  function suggestNextVisit(v, risk, opts) {
    const today = startOfDay(opts && opts.today);
    let best = routineGap(v);
    for (const f of (risk || assessRisk(v)).flags) {
      if (f.days && f.days < best.days) best = { days: f.days, en: f.en, hi: f.hi };
    }
    return { date: ymd(addDays(today, best.days)), days: best.days, reason: { en: best.en, hi: best.hi } };
  }

  // ---------- dates for speech / UI ----------
  const HI_MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
  const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const HI_DAYS = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
  const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function formatDate(iso, lang, today) {
    const d = fromYmd(iso);
    const hi = lang !== 'en';
    const base = (hi ? HI_DAYS : EN_DAYS)[d.getDay()] + ', ' + d.getDate() + ' ' + (hi ? HI_MONTHS : EN_MONTHS)[d.getMonth()];
    const diff = daysBetween(startOfDay(today), d);
    let rel = null;
    if (diff === 0) rel = hi ? 'आज' : 'today';
    else if (diff === 1) rel = hi ? 'कल' : 'tomorrow';
    else if (diff === 2) rel = hi ? 'परसों' : 'day after tomorrow';
    else if (diff < 0) rel = hi ? (-diff) + ' दिन पहले' : (-diff) + ' days ago';
    return rel ? rel + ', ' + base : base;
  }

  // ---------- spoken read-back ----------
  const GIVEN_HI = { iron: 'आयरन की गोली', calcium: 'कैल्शियम', vaccine: 'टीका', ors: 'ओ आर एस', deworming: 'कीड़े की गोली' };
  const GIVEN_EN = { iron: 'iron tablets', calcium: 'calcium', vaccine: 'vaccine', ors: 'ORS', deworming: 'deworming tablet' };
  function readBack(v, risk, lang, opts) {
    const hi = lang !== 'en';
    const p = [];
    p.push(v.name || (hi ? 'नाम नहीं मिला' : 'no name'));
    if (v.type === 'anc') p.push(hi ? (v.monthsPregnant ? v.monthsPregnant + ' महीने की गर्भवती' : 'गर्भवती') : (v.monthsPregnant ? v.monthsPregnant + ' months pregnant' : 'pregnant'));
    if (v.type === 'newborn') p.push(hi ? 'नवजात शिशु' + (v.babyAgeDays !== undefined ? ', ' + v.babyAgeDays + ' दिन' : '') : 'newborn' + (v.babyAgeDays !== undefined ? ', ' + v.babyAgeDays + ' days old' : ''));
    if (v.bp) p.push((hi ? 'बीपी ' + v.bp.systolic + ' बटा ' : 'BP ' + v.bp.systolic + ' over ') + v.bp.diastolic);
    else if (v.bpNormal) p.push(hi ? 'बीपी नॉर्मल' : 'BP normal');
    else if (v.bpSkipped) p.push(hi ? 'बीपी नहीं लिया' : 'BP not taken');
    if (v.hb !== undefined) p.push((hi ? 'एचबी ' : 'Hb ') + v.hb);
    if (v.weightKg !== undefined) p.push((hi ? 'वज़न ' + v.weightKg + ' किलो' : 'weight ' + v.weightKg + ' kg'));
    else if (v.weightSkipped) p.push(hi ? 'वज़न नहीं लिया' : 'weight not taken');
    if (v.given && v.given.length) p.push((hi ? 'दिया: ' : 'given: ') + v.given.map((g) => (hi ? GIVEN_HI : GIVEN_EN)[g]).join(', '));
    let s = p.join(', ') + '. ';
    if (risk.flags.length) s += (hi ? 'खतरे के संकेत: ' : 'Danger signs: ') + risk.flags.map((x) => (hi ? x.hi : x.en)).join('. ') + '. ';
    else s += hi ? 'कोई खतरे का संकेत नहीं। ' : 'No danger signs. ';
    if (v.nextVisit) s += (hi ? 'अगली विज़िट: ' : 'Next visit: ') + formatDate(v.nextVisit, lang, opts && opts.today) + '. ';
    if (opts && opts.autoSave) s += hi ? 'सेव कर रही हूँ, रोकने के लिए नहीं बोलिए।' : 'Saving now. Say no to stop.';
    else s += hi ? 'सेव करूँ? हाँ या नहीं बोलिए।' : 'Shall I save? Say yes or no.';
    return s;
  }

  const QUESTIONS = {
    name: { hi: 'मरीज़ का नाम क्या है?', en: 'What is the patient\'s name?' },
    type: { hi: 'यह गर्भवती महिला की विज़िट है या नवजात शिशु की?', en: 'Is this a pregnant woman or a newborn visit?' },
    bp: { hi: 'बीपी कितना था? अगर नहीं लिया तो नहीं लिया बोलिए।', en: 'What was the BP? If it was not taken, say not taken.' },
    weight: { hi: 'बच्चे का वज़न कितना है? अगर नहीं लिया तो नहीं लिया बोलिए।', en: 'What is the baby\'s weight? If it was not taken, say not taken.' }
  };
  // asked again after an answer that could not be understood
  const RETRY = {
    name: { hi: 'नाम दोबारा बोलिए।', en: 'Please say the name again.' },
    type: { hi: 'समझ नहीं आया। सिर्फ़ गर्भवती या नवजात बोलिए।', en: 'Sorry. Just say pregnant or newborn.' },
    bp: { hi: 'बीपी समझ नहीं आया। जैसे 120 बटा 80 बोलिए, या नहीं लिया।', en: 'I did not get the BP. Say it like 120 by 80, or say not taken.' },
    weight: { hi: 'वज़न समझ नहीं आया। जैसे ढाई किलो बोलिए, या नहीं लिया।', en: 'I did not get the weight. Say it like 2.5 kilo, or say not taken.' }
  };

  // ---------- intents ----------
  function detectIntent(raw) {
    const t = normalise(raw);
    if (/(नहीं|नही|nahi|nahin|^no$|^no |galat|गलत|cancel|रद्द|रुको|रुकिए|ruko|^stop|दोबारा|dobara)/.test(t)) return 'no';
    if (/(हाँ|हां|^हा$|haan|^han$|^ha$|yes|save|सेव|ठीक|theek|okay|^ok|सही|sahi|कर दो|kar do)/.test(t)) return 'yes';
    if (/\d/.test(t)) return null; // anything with numbers is visit data, not a command
    if (/(किसके घर|kiske ghar|किससे मिलना|kisse milna|visits? due|due list|आज की विज़िट|आज की विजिट|aaj ki visit|कल की विज़िट|कल की विजिट|kal ki visit|schedule|शेड्यूल|upcoming)/.test(t)) return 'due';
    if (/(फॉलो|फ़ॉलो|follow|high risk|हाई रिस्क|खतरे वाले)/.test(t)) return 'followup';
    if (/(रिपोर्ट|report|summary|सारांश|हिसाब|hisaab)/.test(t)) return 'summary';
    return null;
  }

  return {
    normalise, parseVisit, isScheduleOnly, missingFields, applyAnswer, skipField, isSkipAnswer, assessRisk, suggestNextVisit, readBack, detectIntent,
    formatDate, ymd, fromYmd, daysBetween, addDays, QUESTIONS, RETRY, LEVEL_RANK
  };
});
