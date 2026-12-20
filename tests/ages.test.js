/* Age reference-band tests. Synthetic ages only. Run: node tests/ages.test.js */
'use strict';
const assert = require('assert');
const A = require('../ages.js');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + e.message); }
}
const d = (v, u) => A.parseAge(v, u).days;

t('blank age is adult, unchanged defaults', () => {
  const b = A.band(A.parseAge('', 'y').days);
  assert.strictEqual(b.peds, false);
  assert.strictEqual(b.phos.def, 3.5); assert.strictEqual(b.phos.hiM, 1.45); assert.strictEqual(b.phos.refM, 1.16);
  assert.strictEqual(b.albLo, 3.5); assert.strictEqual(b.dka, 'adult');
});
t('parse: units and invalid entries', () => {
  assert.strictEqual(d('2', 'y'), 2 * 365.25);
  assert.strictEqual(d('6', 'm'), 6 * 30.4375);
  assert.strictEqual(d('10', 'd'), 10);
  assert.strictEqual(A.parseAge('abc', 'y').s, 'invalid');
  assert.strictEqual(A.parseAge('-1', 'y').s, 'invalid');
  assert.strictEqual(A.parseAge('130', 'y').s, 'invalid');
});
t('CALIPER phosphate bands at boundaries', () => {
  const cases = [['14', 'd', 8.0, 10.5], ['15', 'd', 6.6, 8.4], ['11', 'm', 6.6, 8.4], ['12', 'm', 5.5, 6.8],
    ['1', 'y', 5.5, 6.8], ['4.9', 'y', 5.5, 6.8], ['5', 'y', 5.0, 5.9], ['12.9', 'y', 5.0, 5.9],
    ['13', 'y', 4.6, 5.5], ['16', 'y', 4.0, 5.0], ['18.9', 'y', 4.0, 5.0], ['19', 'y', 3.5, 4.5], ['70', 'y', 3.5, 4.5]];
  for (const [v, u, def, hi] of cases) {
    const b = A.band(d(v, u));
    assert.strictEqual(b.phos.def, def, `${v} ${u} def`); assert.strictEqual(b.phos.hi, hi, `${v} ${u} hi`);
  }
});
t('mmol/L conversions for pediatric bands', () => {
  const b = A.band(d('3', 'y'));
  assert.strictEqual(b.phos.hiM, 2.2); assert.strictEqual(b.phos.refM, 1.78);
});
t('albumin lower limits', () => {
  assert.strictEqual(A.band(d('7', 'd')).albLo, 3.3);
  assert.strictEqual(A.band(d('3', 'm')).albLo, 2.8);
  assert.strictEqual(A.band(d('7', 'y')).albLo, 3.8);
  assert.strictEqual(A.band(d('8', 'y')).albLo, 4.1);
  assert.strictEqual(A.band(d('17', 'y')).albLo, 4.0);
});
t('DKA criteria set: ISPAD below 18, adult from 18', () => {
  assert.strictEqual(A.band(d('17.9', 'y')).dka, 'ispad');
  assert.strictEqual(A.band(d('18', 'y')).dka, 'adult');
  assert.strictEqual(A.band(d('18', 'y')).peds, true);
});
t('infant flag and sex-partitioned bands', () => {
  assert.strictEqual(A.band(d('11', 'm')).infant, true);
  assert.strictEqual(A.band(d('1', 'y')).infant, false);
  assert.strictEqual(A.band(d('14', 'y')).sexPartitioned, true);
  assert.strictEqual(A.band(d('10', 'y')).sexPartitioned, false);
});
t('ISPAD severity', () => {
  assert.strictEqual(A.ispadSeverity(7.25, 16), 'Mild');
  assert.strictEqual(A.ispadSeverity(7.15, 12), 'Moderate');
  assert.strictEqual(A.ispadSeverity(7.25, 9), 'Moderate');
  assert.strictEqual(A.ispadSeverity(7.05, 12), 'Severe');
  assert.strictEqual(A.ispadSeverity(null, 4), 'Severe');
  assert.strictEqual(A.ispadSeverity(7.35, 22), null);
  assert.strictEqual(A.ispadSeverity(null, null), null);
});

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
