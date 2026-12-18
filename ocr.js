/* Acid-base OCR parser: turns OCR lines (text + bounding boxes) from photos of Epic lab
   screens into calculator inputs. Pure functions; used by the page and by node tests.
   Only allowlisted lab labels are kept. Everything else on the photo (names, MRN, dates,
   other labs) has no matching label and is discarded. */
(function (root) {
  'use strict';

  // Calculator input ids, units (index 0 is the default), conversion factors to unit 0 and
  // plausible range in unit 0. Factors and ranges mirror CV and LIM in index.html.
  const FIELDS = {
    ph:    { label: 'pH', u: [''], f: [1], lim: [6, 8] },
    pco2:  { label: 'PCO2', u: ['mmHg'], f: [1], lim: [5, 200] },
    hco3g: { label: 'HCO3 (gas)', u: ['mEq/L'], f: [1], lim: [1, 70] },
    be:    { label: 'Base excess', u: ['mEq/L'], f: [1], lim: [-40, 40] },
    na:    { label: 'Na', u: ['mEq/L'], f: [1], lim: [90, 200] },
    k:     { label: 'K', u: ['mEq/L'], f: [1], lim: [1, 10] },
    cl:    { label: 'Cl', u: ['mEq/L'], f: [1], lim: [50, 150] },
    tco2:  { label: 'Total CO2 (chem)', u: ['mEq/L'], f: [1], lim: [1, 70] },
    glu:   { label: 'Glucose', u: ['mg/dL', 'mmol/L'], f: [1, 18.016], lim: [10, 3000] },
    bun:   { label: 'BUN', u: ['mg/dL', 'urea mmol/L'], f: [1, 2.801], lim: [1, 300] },
    alb:   { label: 'Albumin', u: ['g/dL', 'g/L'], f: [1, 0.1], lim: [0.5, 7] },
    tp:    { label: 'Total protein', u: ['g/dL', 'g/L'], f: [1, 0.1], lim: [2, 15] },
    phos:  { label: 'Phosphate', u: ['mg/dL', 'mmol/L'], f: [1, 3.097], lim: [0.3, 18.6] },
    ica:   { label: 'Ionized Ca', u: ['mmol/L', 'mg/dL'], f: [1, 0.2495], lim: [0.3, 3] },
    mg:    { label: 'Mg', u: ['mg/dL', 'mmol/L', 'mEq/L'], f: [1, 2.431, 1.215], lim: [0.24, 12.2] },
    lac:   { label: 'Lactate', u: ['mmol/L', 'mg/dL'], f: [1, 0.111], lim: [0, 40] },
    bhb:   { label: 'Beta-hydroxybutyrate', u: ['mmol/L'], f: [1], lim: [0, 25] },
    osm:   { label: 'Measured osmolality', u: ['mOsm/kg'], f: [1], lim: [200, 500] },
    etoh:  { label: 'Ethanol', u: ['mg/dL', 'mmol/L'], f: [1, 4.607], lim: [0, 1500] }
  };

  // Decimal places Epic reports for these results. A whole number read for one of them almost
  // always means OCR missed the decimal point on a photographed monitor ("MAGNESIUM 23" for 2.3,
  // "LACTIC A... 120" for 12.0), so the point is put back and the value is tagged for review.
  const DEC = { ph: 3, pco2: 1, hco3g: 1, be: 1, k: 1, alb: 1, tp: 1, phos: 1, mg: 1, lac: 1, ica: 2, bhb: 2 };

  // Label rules, tested against a normalized label (lowercase, 0 read as o, punctuation as
  // spaces). Lower pri wins when the same field is read twice on one page.
  const RULES = [
    { k: 'pco2', re: /^p ?c ?o2\b|\bpco2\b/ },
    { k: 'ph', re: /^ph\b(?! ?(urine|ur|fluid))/ },
    { k: 'hco3g', re: /^hco3\b|^bicarbonate (art|ven|arterial|venous|poc)\b/ },
    { k: 'be', re: /^base ex|^be ?(ecf|b|ven|art|arterial|venous)?$|^(abe|sbe|cbase)\b/ },
    { k: 'be', re: /^base def/, neg: true },
    { k: 'na', re: /^(sodium|na)\b/ },
    { k: 'k', re: /^(potassium|k)\b/ },
    { k: 'cl', re: /^(chloride|cl)\b/ },
    { k: 'tco2', re: /^carbon di|^t?co2\b|^total co2\b|^co2 total\b|^bicarb/, chem: true },
    { k: 'glu', re: /^(glucose|gluc|glu)\b|^glucose/ },
    { k: 'glu', re: /^(poc|fingerstick|fs|meter) ?gluc|^glucose (poc|meter|fingerstick)/, pri: 2 },
    { k: 'bun', re: /^(bun|urea nitrogen|blood urea)\b/ },
    { k: 'alb', re: /^albumin\b|^alb\b/ },
    { k: 'tp', re: /^total prot|^protein total|^prot(ein)? tot|^tp\b/ },
    { k: 'phos', re: /^phosph|^phos\b/ },
    { k: 'ica', re: /^ionized ca|^ica\b|^ca ion|^calcium ion|^ca\+\+|^ion(ized)? calcium/ },
    { k: 'mg', re: /^magnes|^mg\b/ },
    { k: 'lac', re: /^lact(ic|ate)?\b|^lact a/ },
    { k: 'bhb', re: /hydroxybut|hydroxy but|^bhb\b|^beta hb\b|^b ?ohb\b/ },
    { k: 'osm', re: /^osmo|^serum osm|^measured osm/ },
    { k: 'etoh', re: /^(ethanol|etoh|ethyl alcohol|alcohol)\b/ }
  ];
  // Any label containing these is not the serum value the calculator wants.
  const EXCLUDE = /\b(urine|ur|csf|fluid|pleural|ascites|stool|24 ?h|calc|calculated|ratio|corrected|adj|gap|percent|excretion|clearance|creat|hours?|hr|reflex|panel|screen|delta)\b|%/;
  const GAS_SUFFIX = /\b(art|arterial|ven|venous|vbg|abg|cap|capillary|mixed|poc|gas)\b/;
  const HEADER_NEXT = /final result|collected|in process|needs to be|ordered|preliminary|resulted|edited result/i;
  const UNIT_RE = /^(mmol\/?l|meq\/?l|mg\/?dl|g\/?dl|g\/?l|mmhg|mosm\/?kg|mosm|umol\/?l|units?|%|iu\/?l)$/i;
  const FLAG_RE = /^[\^vV⌃⌄˄˅▲▼↑↓*!#人AaHLhlEe=≡()|«»<>~-]{1,3}$/;
  const NUMTOK_RE = /^([<>≤≥]?)(-?\d+(?:[.,]\d+)?)([\^vV⌃⌄˄˅▲▼↑↓*!#人AHL]{0,3})$/;

  function normLabel(s) {
    return s.toLowerCase()
      .replace(/0/g, 'o')
      .replace(/[β]/g, 'beta ')
      .replace(/[…]/g, ' ')
      .replace(/[^a-z0-9+%]+/g, ' ')
      .replace(/\b(o2|co2|hco3)\b/g, ' $1 ')
      .replace(/\s+/g, ' ')
      .trim()
      // a stray icon read as one letter before the real label: "o phosphorus"
      .replace(/^[a-z] (?=[a-z]{4})/, '');
  }

  function parseNumTok(tok) {
    const t = tok.replace(/[−–—]/g, '-');
    const m = NUMTOK_RE.exec(t);
    if (!m) return null;
    let s = m[2];
    if (/^-?\d{1,2},\d{3}$/.test(s)) s = s.replace(',', ''); else s = s.replace(',', '.');
    return { n: parseFloat(s), s, qual: m[1] || '' };
  }

  /** Split one OCR line into a label and the first number that follows it.
      "pH, Ven 7.389 7.260 v" -> label "pH, Ven", value 7.389 (first column = newest). */
  function splitLine(text) {
    const toks = String(text || '').replace(/[−–—]/g, '-').trim().split(/\s+/).filter(Boolean);
    let i = 0;
    for (; i < toks.length; i++) {
      if (!parseNumTok(toks[i])) continue;
      // every later token must be a number, a flag or a unit
      if (toks.slice(i + 1).every(t => parseNumTok(t) || FLAG_RE.test(t) || UNIT_RE.test(t))) break;
    }
    const label = toks.slice(0, i).join(' ');
    const rest = toks.slice(i);
    const first = rest.length ? parseNumTok(rest[0]) : null;
    const unitTok = rest.find(t => UNIT_RE.test(t));
    const junkOnly = !first && toks.length > 0 && toks.every(t => FLAG_RE.test(t));
    return { label, num: first, unit: unitTok || '', junkOnly };
  }

  function matchLabel(label) {
    const n = normLabel(label);
    if (!n || n.length > 40) return null;
    if (EXCLUDE.test(n)) return null;
    for (const r of RULES) {
      if (!r.re.test(n)) continue;
      // chemistry total CO2 written with a gas suffix is the analyzer's calculated value: skip
      if (r.chem && GAS_SUFFIX.test(n)) return null;
      return { k: r.k, pri: r.pri || 1, neg: !!r.neg, norm: n };
    }
    return null;
  }

  function median(a) {
    if (!a.length) return 0;
    const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  /** Pick the unit index and check the value is plausible. Returns null when implausible. */
  function fit(k, num, unitText, s) {
    const f = FIELDS[k];
    let u = 0, assumed = false;
    const ut = (unitText || '').toLowerCase().replace(/\s/g, '');
    const whole = s != null && !/\./.test(s);
    if (whole && /^-?0\d/.test(s) && !DEC[k]) return null; // "09" is never a whole-number result
    if (whole && DEC[k] && !ut) {
      num = num / Math.pow(10, DEC[k]); assumed = true;
    }
    if (ut) {
      const i = f.u.findIndex(x => x.toLowerCase().replace(/\s|urea/g, '') === ut);
      if (i >= 0) u = i;
    } else if (k === 'alb' && num > 10) u = 1;
    else if (k === 'tp' && num > 20) u = 1;
    else if (k === 'ica' && num > 3) u = 1;
    let v = num;
    let base = v * f.f[u];
    if (!(base >= f.lim[0] && base <= f.lim[1])) return null;
    return { v, u, assumed };
  }

  /**
   * pages: [{ lines: [{ t, x, y, w, h, a }] }] as sent by the Android app (ML Kit lines).
   * Returns { values: { id: { v, u, raw, assumed, alt } }, sample: 'v' | 'a' | null, skipped: [] }
   */
  function parse(pages) {
    const values = {}; const skipped = []; const debug = []; let ven = 0, art = 0;
    for (const page of pages) {
      const lines = (page.lines || []).filter(l => l && l.t && String(l.t).trim());
      const ang = median(lines.map(l => Number(l.a) || 0)) * Math.PI / 180;
      const cs = Math.cos(ang), sn = Math.sin(ang);
      const L = lines.map(l => {
        const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
        const rx = cs * cx + sn * cy, ry = -sn * cx + cs * cy;
        const sp = splitLine(l.t);
        return { raw: String(l.t).trim(), c: typeof l.c === 'number' ? l.c : null, box: [l.x, l.y, l.w, l.h].map(Math.round), h: l.h, w: l.w, rx, ry, left: rx - l.w / 2, top: ry - l.h / 2, sp,
          m: sp.label ? matchLabel(sp.label) : null, used: false };
      });
      for (const a of L) {
        const n = normLabel(a.raw);
        if (/\bblood gas|\bgas\b|\bph\b|\bpco2\b|\bhco3\b|base ex/.test(n)) {
          if (/\b(ven|venous|vbg)\b/.test(n)) ven++;
          if (/\b(art|arterial|abg)\b/.test(n)) art++;
        }
      }
      // A panel title ("Magnesium", "Lactic acid 2 / Hours") is followed, below it, by title
      // continuation lines and then "Final result | Collected ...". A data row is not.
      const isHeader = a => {
        const below = L.filter(b => b !== a && b.top > a.top + 0.3 * a.h && Math.abs(b.left - a.left) < 4 * a.h)
          .sort((p, q) => p.top - q.top);
        let prev = a;
        for (const b of below.slice(0, 4)) {
          if (b.top - (prev.top + prev.h) > 1.5 * a.h) return false;
          if (HEADER_NEXT.test(b.raw)) return true;
          if (b.m || b.sp.num) return false;
          prev = b;
        }
        return false;
      };
      // For every label without its own number: the nearest value on the same row to the right.
      // In multi-column views (Haiku, Historical Data, Results Review) the nearest column is the newest.
      for (const a of L) {
        if (!a.sp.label || a.sp.num) continue;
        const row = L.filter(b => b !== a && b.rx > a.rx &&
          Math.abs(b.ry - a.ry) < 0.6 * Math.max(a.h, b.h) && b.left - (a.left + a.w) < 20 * a.h)
          .sort((p, q) => p.rx - q.rx);
        for (const b of row) {
          if (b.sp.junkOnly) continue;
          if (!b.sp.label && b.sp.num) a.hit = b;
          break;
        }
      }
      for (const a of L) {
        if (!a.m) continue;
        // Debug record: only rows whose label is on the allowlist, with their value text and boxes.
        const dbg = { label: a.raw, box: a.box, c: a.c };
        if (a.hit) { dbg.value = a.hit.raw; dbg.vbox = a.hit.box; dbg.vc = a.hit.c; }
        debug.push(dbg);
        if (isHeader(a)) { dbg.out = 'panel title'; continue; }
        let num = a.sp.num, unit = a.sp.unit, raw = a.raw, conf = a.c;
        if (!num) {
          const hit = a.hit;
          if (!hit) { dbg.out = 'no value on row'; continue; }
          // Column check: rows of the same table (labels left-aligned with this one) show where the
          // first value column is. A hit further right means this row's newest cell was not read,
          // so the value found would be an older result.
          const sibs = L.filter(c => c !== a && c.hit && Math.abs(c.left - a.left) < 2 * a.h);
          if (sibs.length >= 2) {
            const col1 = median(sibs.map(c => c.hit.left));
            if (hit.left > col1 + 3 * a.h) { skipped.push(a.raw + ' (newest result not read; older column ignored)'); dbg.out = 'older column'; continue; }
          }
          num = hit.sp.num; unit = unit || hit.sp.unit; raw = a.raw + '  ' + hit.raw;
          if (hit.c != null) conf = conf == null ? hit.c : Math.min(conf, hit.c);
        }
        if (num.qual) { skipped.push(raw + ' (not a numeric result)'); dbg.out = 'qualified'; continue; }
        let n = num.n;
        if (a.m.neg) n = -Math.abs(n);
        const fv = fit(a.m.k, n, unit, num.s);
        if (!fv) { skipped.push(raw + ' (outside plausible range)'); dbg.out = 'implausible'; continue; }
        dbg.out = a.m.k + '=' + fv.v;
        const cand = { v: fv.v, u: fv.u, raw, assumed: fv.assumed, conf, pri: a.m.pri, alt: [] };
        const cur = values[a.m.k];
        if (!cur || cand.pri < cur.pri) {
          if (cur && cur.v !== cand.v) cand.alt = [cur.v].concat(cur.alt);
          values[a.m.k] = cand;
        } else if (cur.v !== cand.v && cand.pri === cur.pri && !cur.alt.includes(cand.v)) cur.alt.push(cand.v);
      }
    }
    for (const k in values) delete values[k].pri;
    const sample = ven && !art ? 'v' : art && !ven ? 'a' : null;
    return { values, sample, skipped, debug };
  }

  const api = { FIELDS, parse, splitLine, matchLabel, normLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AbgOcr = api;
})(typeof self !== 'undefined' ? self : this);
