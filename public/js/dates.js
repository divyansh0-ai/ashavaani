/*
 * AshaVaani · dates
 * Calendar-day helpers (local time, no time-of-day) and date formats for speech and screen.
 * Dates are stored as 'YYYY-MM-DD' strings so they never shift with time zones.
 * Works in the browser (window.AshaDates) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AshaDates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_MS = 86400000;

  /** Midnight (local) of the given date, or of today. */
  function startOfDay(d) {
    const x = d ? new Date(d) : new Date();
    return new Date(x.getFullYear(), x.getMonth(), x.getDate());
  }
  function addDays(d, n) {
    const x = startOfDay(d);
    x.setDate(x.getDate() + Number(n));
    return x;
  }
  function lastDay(year, month) { return new Date(year, month + 1, 0).getDate(); }
  /** Same day of month, n months later (31 Jan + 1 month = 28/29 Feb). */
  function addMonths(d, n) {
    const x = startOfDay(d);
    const day = x.getDate();
    x.setDate(1);
    x.setMonth(x.getMonth() + Number(n));
    x.setDate(Math.min(day, lastDay(x.getFullYear(), x.getMonth())));
    return x;
  }
  /** Whole calendar days from a to b (negative if b is earlier). */
  function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS); }
  function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fromYmd(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  /** True for a real calendar date written as 'YYYY-MM-DD'. */
  function isValidYmd(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(fromYmd(s)) === s;
  }

  const HI_MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
  const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const HI_DAYS = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
  const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  /** "कल, मंगलवार, 1 दिसंबर" / "tomorrow, Tuesday, 1 December". */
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

  return { DAY_MS, startOfDay, addDays, addMonths, lastDay, daysBetween, ymd, fromYmd, isValidYmd, formatDate };
});
