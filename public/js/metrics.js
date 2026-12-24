const round1 = (n) => Math.round((n + Number.EPSILON) * 10) / 10;
const change = (now, before) => (now === null || before === null || !(before > 0) ? null : ((now - before) / before) * 100);

export const pct = (n) => (n === null ? null : `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`);
export const signedPct = (n) => (n === null ? null : `${round1(n) > 0 ? '+' : ''}${pct(n)}`);

// CSV input allows at most four decimals, so nothing a visitor enters is rounded on display.
const decimals = (n) => Math.min(4, (n.toFixed(4).replace(/0+$/, '').split('.')[1] ?? '').length);
const amount = (n, min) => n.toLocaleString('en-IN', { minimumFractionDigits: Math.max(min, decimals(n)), maximumFractionDigits: 4 }).replace('-', '−');
export const revenueText = (n) => amount(n, 1);
export const profitText = (n) => amount(n, 2);

/** What a margin means in rupees: "₹7.53 of profit from every ₹100 of revenue". */
export function perHundred(margin) {
  if (margin === null) return null;
  return `₹${Math.abs(margin).toFixed(2)} of ${margin < 0 ? 'loss on' : 'profit from'} every ₹100 of revenue`;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const word = (n) => WORDS[n] ?? String(n);
export const capital = (s) => s[0].toUpperCase() + s.slice(1);
export const listText = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

/** Adds growth and margin to each row. Anything that relies on a missing value stays null. */
export function derive(rows) {
  return rows.map((r, i) => {
    const prev = rows[i - 1];
    const adjacent = prev && r.startYear - prev.startYear === 1;
    return {
      ...r,
      adjacent: Boolean(adjacent),
      revenueGrowth: adjacent ? change(r.revenue, prev.revenue) : null,
      profitGrowth: adjacent && !(r.netProfit < 0) ? change(r.netProfit, prev.netProfit) : null, // a % swing into loss is not meaningful
      margin: r.netProfit === null || r.revenue === 0 ? null : (r.netProfit / r.revenue) * 100,
    };
  });
}

/** Compound annual growth rate as a percentage, using elapsed years rather than row count. */
export function cagr(rows) {
  const first = rows[0];
  const last = rows.at(-1);
  if (!(first.revenue > 0)) return null;
  return ((last.revenue / first.revenue) ** (1 / (last.startYear - first.startYear)) - 1) * 100;
}

/** Difference between two percentages as displayed, so the text always agrees with the figures shown. */
export const pointGap = (a, b) => round1(round1(a) - round1(b));

export function revenuePhrase(first, last) {
  if (!(first > 0)) return last > 0 ? 'grew from zero' : 'stayed at zero';
  const m = last / first;
  for (const [n, verb] of [[2, 'doubled'], [3, 'tripled'], [4, 'quadrupled']]) {
    if (m >= n * 0.93 && m < n) return `nearly ${verb}`;
    if (m >= n && m <= n * 1.07) return verb;
  }
  if (m > 4.28) return `grew to ${m.toFixed(1)} times its starting level`;
  if (m >= 0.98 && m <= 1.02) return 'held steady';
  return `${m > 1 ? 'grew' : 'fell'} ${Math.abs((m - 1) * 100).toFixed(0)}%`;
}

export function headline(rows) {
  const first = rows[0];
  const last = rows.at(-1);
  const span = last.startYear - first.startYear;
  const gaps = rows.filter((r) => r.netProfit === null).length;
  const lead = `Revenue ${revenuePhrase(first.revenue, last.revenue)} in ${span === 1 ? 'one year' : `${word(span)} years`}.`;
  let tail = rows.some((r) => r.netProfit < 0) ? 'Not every year made a profit.' : 'Every year has a profit figure.';
  if (gaps === rows.length) tail = 'No profit figures were supplied.';
  else if (gaps === 1) tail = 'One year of profit is missing.';
  else if (gaps > 1) tail = `${capital(word(gaps))} years of profit are missing.`;
  return [lead, tail];
}

/** The nearest earlier year with a known margin, which may sit on the far side of a gap. */
export const lastKnownMargin = (rows, i) => rows.slice(0, i).findLast((r) => r.margin !== null) ?? null;

/** Names the most meaningful change in a year. Expects rows from derive(). */
export function timelineTitle(rows, i) {
  const r = rows[i];
  const rates = rows.map((x) => x.revenueGrowth).filter((g) => g !== null);
  const isFastest = rates.length > 1 && r.revenueGrowth > 0 && r.revenueGrowth === Math.max(...rates);
  const margins = rows.slice(0, i).map((x) => x.margin).filter((m) => m !== null);
  if (r.netProfit === null) return isFastest ? 'Fastest growth, but no profit figure' : 'A gap in the profit record';
  if (r.amendedFrom) return 'Revenue amended upwards';
  if (i === 0) return 'The starting point';
  if (r.netProfit < 0) return 'A net loss';
  if (isFastest) return 'Fastest revenue growth';
  if (i === rows.length - 1 && margins.length > 1 && r.margin > Math.max(...margins)) return 'Highest known margin';
  if (r.revenueGrowth > 0 && r.profitGrowth > r.revenueGrowth) return 'Profit grew faster than revenue';
  if (r.revenueGrowth === null) return 'Growth not available';
  if (r.revenueGrowth === 0) return 'Revenue unchanged';
  return `Revenue ${r.revenueGrowth > 0 ? 'up' : 'down'} ${pct(Math.abs(r.revenueGrowth))}`;
}
