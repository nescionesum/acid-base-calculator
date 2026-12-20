/* Age-specific reference bands. Pure functions; used by the page and by node tests.
   Pediatric bands: CALIPER (Colantonio DA, et al. Clin Chem. 2012;58:854-68), healthy
   community children, Abbott Architect. Phosphate lower and upper limits, albumin (BCG)
   lower limit. Adult values are the calculator's existing defaults (age 19 and over,
   or age blank). DKA criteria: ISPAD 2022 below 18 years, 2024 adult consensus otherwise. */
(function (root) {
  'use strict';

  const DAY = { y: 365.25, m: 30.4375, d: 1 };
  const MAX_DAYS = 120 * 365.25;

  // Phosphate, mg/dL. Upper bound of each band is exclusive, in days.
  // def is the assumed normal (band midpoint, rounded to 0.1). 13 to <16 y is sex-partitioned
  // in CALIPER (F 3.2-5.5, M 3.5-6.2); with no sex input the lower female limit and the lower
  // (female) upper limit are used, and def is the mean of the two midpoints.
  const PHOS = [
    { to: 15, label: '0 to 14 days', lo: 5.6, hi: 10.5, def: 8.0 },
    { to: 365.25, label: '15 days to <1 year', lo: 4.8, hi: 8.4, def: 6.6 },
    { to: 5 * 365.25, label: '1 to <5 years', lo: 4.3, hi: 6.8, def: 5.5 },
    { to: 13 * 365.25, label: '5 to <13 years', lo: 4.1, hi: 5.9, def: 5.0 },
    { to: 16 * 365.25, label: '13 to <16 years', lo: 3.2, hi: 5.5, def: 4.6, sex: true },
    { to: 19 * 365.25, label: '16 to <19 years', lo: 2.9, hi: 5.0, def: 4.0 }
  ];
  // Albumin (BCG) lower limit, g/dL. 15 to <19 y: F 4.0, M 4.1; the lower is used.
  const ALB = [
    { to: 15, lo: 3.3 },
    { to: 365.25, lo: 2.8 },
    { to: 8 * 365.25, lo: 3.8 },
    { to: 15 * 365.25, lo: 4.1 },
    { to: 19 * 365.25, lo: 4.0, sex: true }
  ];
  const ADULT = { peds: false, label: 'Adult', phos: { lo: 2.5, hi: 4.5, def: 3.5, hiM: 1.45, refM: 1.16 }, albLo: 3.5, dka: 'adult', infant: false };
  const MG = 0.3229; // phosphate mg/dL to mmol/L

  // Returns {s:'missing'|'invalid'|'ok', days, msg}
  function parseAge(raw, unit) {
    const t = String(raw == null ? '' : raw).trim();
    if (!t) return { s: 'missing', days: null };
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return { s: 'invalid', days: null, msg: 'not a number' };
    const f = DAY[unit] || DAY.y, days = parseFloat(t) * f;
    if (days > MAX_DAYS) return { s: 'invalid', days: null, msg: 'above 120 years' };
    return { s: 'ok', days };
  }

  function band(days) {
    if (days == null || !isFinite(days) || days >= 19 * 365.25)
      return Object.assign({}, ADULT, { phos: Object.assign({}, ADULT.phos) });
    const p = PHOS.find(b => days < b.to), al = ALB.find(b => days < b.to);
    return {
      peds: true,
      label: p.label,
      phos: { lo: p.lo, hi: p.hi, def: p.def, hiM: +(p.hi * MG).toFixed(2), refM: +(p.def * MG).toFixed(2) },
      albLo: al.lo,
      sexPartitioned: !!(p.sex || al.sex),
      dka: days < 18 * 365.25 ? 'ispad' : 'adult',
      infant: days < 365.25
    };
  }

  // ISPAD 2022 severity from venous pH and bicarbonate (either may be null).
  function ispadSeverity(ph, hco3) {
    const okN = x => typeof x === 'number' && isFinite(x);
    if (!okN(ph) && !okN(hco3)) return null;
    if ((okN(ph) && ph < 7.1) || (okN(hco3) && hco3 < 5)) return 'Severe';
    if ((okN(ph) && ph < 7.2) || (okN(hco3) && hco3 < 10)) return 'Moderate';
    if ((okN(ph) && ph < 7.3) || (okN(hco3) && hco3 < 18)) return 'Mild';
    return null;
  }

  const api = { parseAge, band, ispadSeverity, PHOS, ALB, ADULT, MG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AbgAge = api;
})(typeof self !== 'undefined' ? self : this);
