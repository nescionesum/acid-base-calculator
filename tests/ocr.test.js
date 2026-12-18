/* OCR parser tests. Fixtures are synthetic: layouts modeled on Epic screens, values invented,
   no patient data. Run: node tests/ocr.test.js */
'use strict';
const assert = require('assert');
const O = require('../ocr.js');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + e.message); }
}
const L = (t, x, y, h = 50, w) => ({ t, x, y, w: w || Math.max(20, t.length * h * 0.45), h, a: 0 });
const vals = r => Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k, v.v]));

// ---- splitLine ----
t('split: label then several columns takes the first', () => {
  const s = O.splitLine('pH, Ven 7.389 7.260 v');
  assert.strictEqual(s.label, 'pH, Ven'); assert.strictEqual(s.num.n, 7.389);
});
t('split: number inside a label is not a value', () => {
  assert.strictEqual(O.splitLine('Lactic acid 2 Hours').num, null);
  assert.strictEqual(O.splitLine('HCO3').num, null);
  assert.strictEqual(O.splitLine('HCO3, Ven').num, null);
});
t('split: flags and units after the value', () => {
  assert.strictEqual(O.splitLine('Creatinine 7.56 ^').num.n, 7.56);
  assert.strictEqual(O.splitLine('Albumin 4.0 g/dL').num.n, 4.0);
  assert.strictEqual(O.splitLine('Albumin 4.0 g/dL').unit, 'g/dL');
  assert.strictEqual(O.splitLine('Chloride 79 v').num.n, 79);
  assert.strictEqual(O.splitLine('158^').num.n, 158);
});
t('split: negative and qualified values', () => {
  assert.strictEqual(O.splitLine('Base Excess, Art -4.2').num.n, -4.2);
  assert.strictEqual(O.splitLine('Base Excess, Art −4.2').num.n, -4.2);
  assert.strictEqual(O.splitLine('Ethanol <10').num.qual, '<');
});
t('leading-zero whole number: decimal restored where the result has decimals, else rejected', () => {
  const r = O.parse([{ lines: [L('Magnesium 09', 0, 0), L('Potassium 09', 0, 100), L('Sodium 0138', 0, 200)] }]);
  assert.deepStrictEqual(vals(r), { mg: 0.9 });
});

// ---- matchLabel ----
t('labels: gas vs chemistry CO2', () => {
  assert.strictEqual(O.matchLabel('pCO2, Ven').k, 'pco2');
  assert.strictEqual(O.matchLabel('pC02 Art').k, 'pco2');
  assert.strictEqual(O.matchLabel('CO2').k, 'tco2');
  assert.strictEqual(O.matchLabel('Carbon Di...').k, 'tco2');
  assert.strictEqual(O.matchLabel('HCO3, Ven').k, 'hco3g');
  assert.strictEqual(O.matchLabel('TCO2, Ven'), null);
});
t('labels: excluded variants', () => {
  for (const s of ['Sodium, Urine', 'Osmolality, Calculated', 'ANION GAP', 'Calcium', 'Lactic acid 2 Hours',
    'Albumin/Globulin Ratio', 'Phosphorus, urine', 'pH, Urine', 'Creatinine', 'pO2, Ven', 'O2 Content, Ven'])
    assert.strictEqual(O.matchLabel(s), null, s);
});
t('labels: truncated Epic labels', () => {
  assert.strictEqual(O.matchLabel('LACTIC A...').k, 'lac');
  assert.strictEqual(O.matchLabel('Phospho...').k, 'phos');
  assert.strictEqual(O.matchLabel('MAGNESI...').k, 'mg');
  assert.strictEqual(O.matchLabel('GLUC').k, 'glu');
  assert.strictEqual(O.matchLabel('Total Biliru...'), null);
  assert.strictEqual(O.matchLabel('Base Deficit, Art').neg, true);
  assert.strictEqual(O.matchLabel('Beta-Hydroxybutyrate').k, 'bhb');
  assert.strictEqual(O.matchLabel('Ionized Calcium').k, 'ica');
});

// ---- Workup "Labs" by type: several panels side by side, panel headers, patient sidebar ----
const workup = { lines: [
  L('MRN: 50000000000', 120, 60, 40), L('Weight - Scale', 120, 840, 40), L('78.3 kg', 120, 880, 40),
  L('Resp', 120, 770, 40), L('SpO2', 200, 770, 40), L('24', 120, 800, 40), L('85%', 200, 800, 40),
  L('CBC', 430, 150), L('CBC and', 430, 190), L('differential', 450, 215), L('Final result', 430, 260, 40), L('Collected 09/20 11:42', 430, 300, 40),
  L('Hemoglobin', 430, 380, 40), L('14.1', 570, 380, 40),
  L('Metabolic Panels', 740, 150), L('Compreh...', 740, 190), L('9', 960, 190, 40), L('Final result', 740, 215, 40), L('Collected 09/20 11:42', 740, 240, 40),
  L('Sodium', 740, 278, 40), L('138', 880, 278, 40),
  L('Potassium', 740, 315, 40), L('3.5', 880, 315, 40), L('E', 915, 315, 40),
  L('Chloride', 740, 352, 40), L('94 v', 880, 352, 40),
  L('Carbon Di... 31', 740, 390, 40),
  L('ANION GAP', 740, 428, 40), L('13', 880, 428, 40),
  L('BUN', 740, 466, 40), L('29 ^', 880, 466, 40),
  L('Creatinine', 740, 505, 40), L('1.37 ^', 880, 505, 40),
  L('GLUCOSE', 740, 543, 40), L('18', 880, 543, 40),
  L('Calcium', 740, 582, 40), L('9.3', 880, 582, 40),
  L('Total Protein', 740, 733, 40), L('7.2', 880, 733, 40),
  L('Albumin', 740, 772, 40), L('4.5', 880, 772, 40),
  L('Common Chemistry', 1050, 150), L('Magnesium', 1050, 190), L('9 E', 1280, 190, 40),
  L('Final result', 1050, 215, 40), L('Collected 09/20 11:42', 1050, 242, 40), L('MAGNESI...', 1050, 278, 40), L('2.3', 1190, 278, 40),
  L('Lactic acid', 1050, 470), L('Final result', 1050, 500, 40), L('Collected 09/20 11:42', 1050, 525, 40),
  L('LACTIC A...', 1050, 560, 40), L('2.6 ^', 1190, 560, 40),
  L('Phospho...', 1050, 612), L('9 E', 1280, 612, 40), L('Final result', 1050, 640, 40), L('Collected 09/20 11:42', 1050, 665, 40),
  L('Phosphorus', 1050, 700, 40), L('5.5 ^', 1190, 700, 40),
  L('Lactic acid 2', 1050, 1110), L('Hours', 1050, 1137), L('Collected', 1050, 1163, 40),
  L('Other POCT', 1360, 1232), L('Fingerstick', 1360, 1272), L('Glucose', 1360, 1298), L('Final result', 1360, 1350, 40),
  L('POC Gluc...', 1360, 1408, 40), L('166 ^', 1510, 1408, 40)
] };
t('workup: values from each panel, headers and sidebar ignored', () => {
  const r = O.parse([workup]);
  assert.deepStrictEqual(vals(r), { na: 138, k: 3.5, cl: 94, tco2: 31, bun: 29, glu: 18, tp: 7.2, alb: 4.5, mg: 2.3, lac: 2.6, phos: 5.5 });
  assert.strictEqual(r.sample, null);
  for (const k of ['lac', 'mg', 'phos']) assert.deepStrictEqual(r.values[k].alt, [], k + ': panel title read as a value');
});
t('workup: POC glucose does not replace the lab glucose', () => {
  const r = O.parse([workup]);
  assert.strictEqual(r.values.glu.v, 18);
  assert.deepStrictEqual(r.values.glu.alt, [], 'lower-priority POC value is not offered as a conflict');
});

// ---- Haiku grid: newest column first ----
const haiku = { lines: [
  L('Basic metabolic panel', 250, 0, 54), L('12/09/26 0316 EST', 310, 78, 49),
  L('03:16', 250, 180, 45), L('00:03', 550, 180, 45), L('1 d ago', 840, 175, 60),
  L('NA', 0, 296, 50), L('158 ^', 260, 296, 50), L('150 ^', 560, 298, 48), L('143', 856, 296, 51),
  L('K', 0, 416, 50), L('4.9', 263, 418, 46), L('4.1', 560, 415, 50), L('4.3', 857, 416, 50),
  L('CL', 0, 537, 50), L('122 ^', 264, 536, 49), L('113 ^', 561, 535, 50), L('108 ^', 859, 536, 48),
  L('CO2', 0, 658, 47), L('4 v', 262, 660, 47), L('6 v', 560, 660, 47), L('4 v', 858, 660, 47),
  L('ANION ...', 2, 782, 40), L('32 ^', 262, 777, 47), L('31 ^', 562, 776, 49), L('31 ^', 858, 776, 48),
  L('BUN', 0, 898, 46), L('43 ^', 264, 896, 47), L('39 ^', 562, 896, 48), L('35 ^', 859, 896, 47),
  L('CREATI...', 2, 1022, 37), L('0.70 ^', 263, 1015, 49), L('E', 460, 1015, 49), L('0.74 ^', 561, 1015, 48),
  L('GLUC', 0, 1136, 48), L('520 A', 258, 1125, 64), L('817 A', 556, 1127, 60), L('872 A', 853, 1127, 61),
  L('CALCIUM', 3, 1261, 37), L('10.9', 263, 1256, 46), L('11.2', 562, 1254, 50),
  L('eGFR', 0, 1375, 48)
] };
t('haiku: first column (newest) for every row', () => {
  assert.deepStrictEqual(vals(O.parse([haiku])), { na: 158, k: 4.9, cl: 122, tco2: 4, bun: 43, glu: 520 });
});

// ---- Historical Data popup: venous gas, two columns ----
const hist = (beNewest = true, art = false) => ({ lines: [
  L('Historical Data', 450, 170, 60), L('Lab Results as of 1347', 440, 290, 55),
  L(art ? 'Blood gas, arterial' : 'Blood gas, venous', 970, 370, 40), L('48 minutes ago', 920, 420, 40),
  L(art ? 'Blood gas, Arterial' : 'Blood gas, Venous', 1400, 370, 40), L('2 hours ago', 1350, 420, 40),
  L(art ? 'pH, Art' : 'pH, Ven', 460, 495, 40), L('7.389', 920, 495, 40), L('7.260 v', 1350, 495, 40),
  L(art ? 'pCO2, Art' : 'pCO2, Ven', 460, 580, 40), L('45.2', 920, 580, 40), L('77.9 A', 1350, 580, 40),
  L(art ? 'pO2, Art' : 'pO2, Ven', 460, 675, 40), L('54.5 ^', 920, 675, 40), L('14.5 v', 1350, 675, 40),
  L(art ? 'HCO3, Art' : 'HCO3, Ven', 460, 760, 40), L('26.7', 920, 760, 40), L('34.2 ^', 1350, 760, 40),
  L(art ? 'Base Deficit, Art' : 'Base Excess, Ven', 460, 845, 40), ...(beNewest ? [L('1.2', 920, 845, 40)] : []), L('4.3', 1350, 845, 40),
  L('O2 Content, Ven', 460, 925, 40), L('18.1', 920, 925, 40), L('2.8', 1350, 925, 40)
] });
t('historical: newest column and venous sample', () => {
  const r = O.parse([hist()]);
  assert.deepStrictEqual(vals(r), { ph: 7.389, pco2: 45.2, hco3g: 26.7, be: 1.2 });
  assert.strictEqual(r.sample, 'v');
});
t('historical: unread newest cell does not fall back to the older column', () => {
  const r = O.parse([hist(false)]);
  assert.strictEqual(r.values.be, undefined);
  assert.ok(r.skipped.some(s => /older column/.test(s)));
});
t('historical: arterial labels and base deficit sign', () => {
  const r = O.parse([hist(true, true)]);
  assert.strictEqual(r.sample, 'a');
  assert.strictEqual(r.values.be.v, -1.2);
});

// ---- merging pages and conflicts ----
t('pages merge: gas photo plus chemistry photo', () => {
  const r = O.parse([hist(), haiku]);
  assert.strictEqual(r.values.ph.v, 7.389); assert.strictEqual(r.values.na.v, 158);
});
t('conflict: two readings of the same field on one page are both offered', () => {
  const r = O.parse([{ lines: [L('Sodium 148', 0, 0), L('Na+ 150', 900, 600)] }]);
  assert.strictEqual(r.values.na.v, 148); assert.deepStrictEqual(r.values.na.alt, [150]);
});

// ---- ranges, units, decimal recovery ----
t('missed decimal point restored for results reported with decimals, and tagged', () => {
  const r = O.parse([{ lines: [L('MAGNESIUM 23', 0, 0), L('Potassium 50', 0, 100), L('Phosphorus 58 ^', 0, 200),
    L('LACTIC A... 120', 0, 300), L('pCO2, Ven 452', 0, 400), L('HCO3, Ven 267', 0, 500), L('Base Excess, Ven -12', 0, 600),
    L('Ionized Calcium 115', 0, 700), L('Sodium 138', 0, 800)] }]);
  assert.deepStrictEqual(vals(r), { mg: 2.3, k: 5, phos: 5.8, lac: 12, pco2: 45.2, hco3g: 26.7, be: -1.2, ica: 1.15, na: 138 });
  for (const k of ['mg', 'k', 'phos', 'lac', 'pco2', 'hco3g', 'be', 'ica']) assert.strictEqual(r.values[k].assumed, true, k);
  assert.strictEqual(r.values.na.assumed, false);
});
t('implausible values are skipped', () => {
  const r = O.parse([{ lines: [L('Sodium 1380', 0, 0), L('Potassium 509', 0, 100)] }]);
  assert.deepStrictEqual(vals(r), {}); assert.strictEqual(r.skipped.length, 2);
});
t('pH read without decimal point is recovered and marked', () => {
  const r = O.parse([{ lines: [L('pH, Ven', 0, 0), L('7389', 400, 0)] }]);
  assert.strictEqual(r.values.ph.v, 7.389); assert.strictEqual(r.values.ph.assumed, true);
});
t('units: explicit g/L albumin and mmol/L glucose', () => {
  const r = O.parse([{ lines: [L('Albumin 38 g/L', 0, 0), L('Glucose 6.2 mmol/L', 0, 100)] }]);
  assert.deepStrictEqual([r.values.alb.v, r.values.alb.u, r.values.alb.assumed], [38, 1, false]);
  assert.deepStrictEqual([r.values.glu.v, r.values.glu.u], [6.2, 1]);
});
t('rotated photo still pairs rows', () => {
  const ang = 4 * Math.PI / 180;
  const rot = { lines: hist().lines.map(l => {
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
    return Object.assign({}, l, { x: cx * Math.cos(ang) - cy * Math.sin(ang) - l.w / 2, y: cx * Math.sin(ang) + cy * Math.cos(ang) - l.h / 2, a: 4 });
  }) };
  assert.deepStrictEqual(vals(O.parse([rot])), { ph: 7.389, pco2: 45.2, hco3g: 26.7, be: 1.2 });
});

// ---- confidence and debug export ----
t('confidence: lowest of label and value line is reported', () => {
  const r = O.parse([{ lines: [Object.assign(L('Sodium', 0, 0), { c: 0.95 }), Object.assign(L('138', 300, 0), { c: 0.42 }),
    Object.assign(L('Chloride 101', 0, 100), { c: 0.9 }), L('Potassium 4.1', 0, 200)] }]);
  assert.strictEqual(r.values.na.conf, 0.42); assert.strictEqual(r.values.cl.conf, 0.9); assert.strictEqual(r.values.k.conf, null);
});
t('debug export holds only allowlisted lab rows, never sidebar or header text', () => {
  const r = O.parse([workup, hist()]);
  const txt = JSON.stringify(r.debug);
  for (const bad of ['MRN', '50000000000', 'Weight', 'Collected', 'Historical', 'Final result', 'CBC', 'Hemoglobin', 'ANION', 'pO2', 'O2 Content'])
    assert.ok(!txt.includes(bad), 'debug contains ' + bad);
  assert.ok(r.debug.some(d => d.label === 'Sodium' && d.value === '138' && d.out === 'na=138'));
  assert.ok(r.debug.some(d => d.label === 'Magnesium' && d.out === 'panel title'));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
