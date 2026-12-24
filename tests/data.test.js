import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE, SAMPLE_CSV } from '../public/js/data.js';
import { validateCsv, parseYear, LIMITS } from '../public/js/csv.js';
import { derive, cagr, pct, headline, pointGap, perHundred, profitText, revenueText, timelineTitle, lastKnownMargin } from '../public/js/metrics.js';

const opts = { currentYear: 2026 };
const H = 'year,revenue,netProfit\n';
const run = (body) => validateCsv(H + body, opts);
const rejects = (body, pattern, line) => {
  const r = run(body);
  assert.equal(r.ok, false);
  assert.deepEqual(r.rows, []);
  const hit = r.errors.find((e) => pattern.test(e.message));
  assert.ok(hit, `expected ${pattern}, got ${JSON.stringify(r.errors)}`);
  if (line) assert.equal(hit.line, line);
};

test('sample figures match the brief', () => {
  const d = derive(SAMPLE);
  assert.deepEqual(d.map((r) => r.revenue), [8.4, 11.2, 15.6, 18.9, 24.7]);
  assert.deepEqual(d.map((r) => r.netProfit), [0.42, 0.68, null, 1.05, 1.86]);
  assert.deepEqual(d.map((r) => pct(r.margin)), ['5.0%', '6.1%', null, '5.6%', '7.5%']);
  assert.deepEqual(d.map((r) => pct(r.revenueGrowth)), [null, '33.3%', '39.3%', '21.2%', '30.7%']);
  assert.deepEqual(d.map((r) => pct(r.profitGrowth)), [null, '61.9%', null, null, '77.1%']);
  assert.equal(d[3].amendedFrom, 17.8);
  assert.equal(pct(cagr(SAMPLE)), '30.9%');
  assert.equal(pointGap(d[4].margin, d[3].margin), 1.9);
  assert.equal(headline(SAMPLE).join(' '), 'Revenue nearly tripled in four years. One year of profit is missing.');
});

test('sample CSV round-trips and blank profit stays null', () => {
  const r = validateCsv(SAMPLE_CSV, opts);
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.rows, SAMPLE.map(({ amendedFrom, ...x }) => x));
});

test('zero profit is a value, not a gap', () => {
  const r = run('FY21-22,8,0\nFY22-23,9,');
  assert.equal(r.rows[0].netProfit, 0);
  assert.equal(r.rows[1].netProfit, null);
  assert.equal(derive(r.rows)[0].margin, 0);
});

test('accepts BOM, CRLF, quotes, reordered columns, blank lines and unsorted years', () => {
  const r = validateCsv('\uFEFFRevenue,"year",NETPROFIT\r\n9.5,"FY22-23",\r\n\r\n8,2021-2022,0.4\r\n', opts);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.rows.map((x) => x.year), ['FY21–22', 'FY22–23']);
});

test('rejects bad headers and empty input', () => {
  assert.match(validateCsv('  \n', opts).errors[0].message, /no data/);
  assert.match(validateCsv('year,revenue\nFY21-22,8', opts).errors[0].message, /Missing: netProfit/);
  assert.match(validateCsv('year;revenue;netProfit\nFY21-22;8;1', opts).errors[0].message, /commas, not semicolons/);
  assert.match(validateCsv('year,revenue,netProfit,ebitda\n', opts).errors[0].message, /Not recognised: ebitda/);
});

test('rejects malformed rows', () => {
  rejects('FY21-22,8,1\nFY22-23,9', /2 columns instead of 3/, 3);
  rejects('FY21-22,1,234.5,10', /4 columns/, 2);
  rejects('FY21-22,8,1\n"FY22-23,9,1', /never closed/, 3);
});

test('rejects missing revenue, nonnumeric and negative values', () => {
  rejects('FY21-22,,1', /revenue is missing/, 2);
  rejects('FY21-22,abc,1', /revenue is not a number/, 2);
  rejects('FY21-22,1e5,1', /revenue is not a number/, 2);
  rejects('FY21-22,8,N\/A', /leave the cell blank/, 2);
  rejects('FY21-22,"1,234",1', /thousands separators/, 2);
  rejects('FY21-22,-8,1', /revenue is negative/, 2);
  rejects('FY21-22,8,(1.2)', /looks like a net loss.*-1\.2/, 2);
  rejects('FY21-22,8,−1.2', /looks like a net loss/, 2); // typographic minus is not guessed at
});

test('rejects implausible values', () => {
  rejects('FY21-22,84000000,1', /revenue of 84000000 is implausibly large/, 2);
  rejects('FY21-22,8,-84000000', /netProfit of -84000000 is implausibly large/, 2);
  rejects('FY21-22,8,9', /higher than revenue/, 2);
  rejects('FY60-61,8,1', /outside the accepted range/, 2);
  rejects('FY27-28,8,1', /outside the accepted range/, 2);
  assert.equal(run('FY25-26,8,1\nFY26-27,9,1').ok, true);
});

test('rejects duplicate years even when written differently', () => {
  rejects('FY21-22,8,1\n2021-22,9,1', /duplicate. It already appears on line 2/, 3);
});

test('reports every problem at once and enforces row limits', () => {
  assert.equal(run('FY21-22,,x\nbad,9,1').errors.length, 3);
  rejects('FY21-22,8,1', /at least 2/);
  rejects(Array.from({ length: 11 }, (_, i) => `FY${10 + i}-${11 + i},8,1`).join('\n'), /limit is 10/);
});

test('warns without blocking on gaps and sudden jumps', () => {
  const r = run('FY20-21,1,\nFY22-23,2,\nFY23-24,40,30');
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 3);
  assert.equal(derive(r.rows)[1].revenueGrowth, null);
});

test('year parsing', () => {
  assert.equal(parseYear('FY99-00').startYear, 1999);
  assert.ok(parseYear('2022').error);
  assert.ok(parseYear('FY21-23').error);
});

test('net losses are accepted and never described as growth', () => {
  const r = run('FY21-22,10,1\nFY22-23,8,-1.2\nFY23-24,9,0.5');
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const d = derive(r.rows);
  assert.equal(d[1].netProfit, -1.2);
  assert.equal(pct(d[1].margin), '−15.0%');
  assert.equal(d[1].profitGrowth, null);
  assert.equal(d[2].profitGrowth, null);
  assert.equal(timelineTitle(d, 1), 'A net loss');
  assert.equal(profitText(-1.2), '−1.20');
  assert.match(headline(r.rows)[1], /Not every year made a profit/);
  assert.match(run('FY21-22,1,-3\nFY22-23,2,1').warnings[0], /loss larger than revenue/);
});

test('rejects overly long input before parsing it', () => {
  const r = validateCsv(`${H}FY21-22,8,1\n${'x'.repeat(LIMITS.maxBytes)}`, opts);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].message, /longer than 20 KB/);
  assert.match(validateCsv('₹'.repeat(LIMITS.maxBytes / 2), opts).errors[0].message, /longer than/); // bytes, not characters
  assert.equal(run(`FY21-22,8,1\nFY22-23,9,1${'\n'.repeat(5000)}`).ok, true);
});

test('long or unprintable values are shortened in messages', () => {
  const [e] = run(`FY21-22,${'9a'.repeat(500)},1\nFY22-23,9,1`).errors;
  assert.ok(e.message.length < 160, e.message);
  assert.ok(!/\u0000/.test(run('FY21-22,a\u0000b,1\nFY22-23,9,1').errors[0].message));
});

test('nothing entered is rounded on display', () => {
  rejects('FY21-22,8.12345,1', /more than 4 decimal places/, 2);
  assert.equal(revenueText(8.1234), '8.1234');
  assert.equal(profitText(0.0004), '0.0004');
  assert.equal(revenueText(12345.6), '12,345.6');
  assert.equal(revenueText(100000), '1,00,000.0');
});

test('misplaced quotes, text after quotes, and an unclosed header are rejected', () => {
  rejects('FY21-22,8"5,1', /misplaced quotation mark/, 2);
  rejects('"FY21-22"x,8,1', /misplaced quotation mark/, 2);
  assert.match(validateCsv('"year,revenue,netProfit\nFY21-22,8,1', opts).errors[0].message, /never closed/);
});

test('header-only, repeated-column and tab-separated input is explained', () => {
  assert.match(validateCsv(H, opts).errors[0].message, /at least 2/);
  assert.match(validateCsv('year,revenue,revenue,netProfit\n', opts).errors[0].message, /Repeated: revenue/);
  assert.match(validateCsv('year\trevenue\tnetProfit\n', opts).errors[0].message, /not semicolons or tabs/);
  assert.match(validateCsv('FY21-22,8,1\nFY22-23,9,1', opts).errors[0].message, /must be the header/);
});

test('zero revenue never divides by zero', () => {
  const d = derive(run('FY21-22,0,0\nFY22-23,5,1').rows);
  assert.equal(d[0].margin, null);
  assert.equal(d[1].revenueGrowth, null);
  assert.equal(d[1].profitGrowth, null);
  assert.equal(cagr(d), null);
});

test('plain-English readings of the sample', () => {
  const d = derive(SAMPLE);
  assert.equal(perHundred(d[4].margin), '₹7.53 of profit from every ₹100 of revenue');
  assert.equal(perHundred(null), null);
  assert.equal(lastKnownMargin(d, 3).year, 'FY22–23');
  assert.equal(lastKnownMargin(d, 0), null);
  assert.deepEqual(d.map((_, i) => timelineTitle(d, i)), [
    'The starting point', 'Profit grew faster than revenue', 'Fastest growth, but no profit figure', 'Revenue amended upwards', 'Highest known margin',
  ]);
});
