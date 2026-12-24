import { SAMPLE, SAMPLE_CSV } from './data.js';
import { validateCsv, LIMITS } from './csv.js';
import {
  derive, cagr, pct, signedPct, revenueText, profitText, pointGap, headline, word, capital, listText, revenuePhrase,
  perHundred, lastKnownMargin, timelineTitle,
} from './metrics.js';

const $ = (id) => document.getElementById(id);
const NOT_REPORTED = 'Not reported';
const state = { rows: [], custom: false, warnings: [], selected: 0 };

const rupees = (n, text) => `${n < 0 ? '−' : ''}₹${text(Math.abs(n))}`;
const cr = (n, text) => `${rupees(n, text)}&nbsp;crore`;
const profitWord = (n) => (n < 0 ? 'net loss' : 'net profit');
const faster = (gap) => (gap > 0 ? `${gap.toFixed(1)} percentage points faster` : gap < 0 ? `${Math.abs(gap).toFixed(1)} percentage points slower` : 'the same pace');

const keepYears = (html) => html.replace(/FY\d\d–\d\d/g, '<span class="fy">$&</span>'); // no line break inside a year

/* ---------- Page sections. Only validated numbers and normalised year labels reach innerHTML. ---------- */

function renderHero() {
  const [a, b] = headline(state.rows);
  $('headline').innerHTML = `<span>${a}</span> <span>${b}</span>`;
  const shown = state.rows.slice(-5);
  const longest = Math.max(4, ...shown.map((r) => (r.netProfit === null ? 0 : profitText(r.netProfit).length)));
  $('profit-strip').style.setProperty('--n', shown.length);
  $('profit-strip').style.setProperty('--chars', longest); // long figures shrink to fit their cell
  $('strip-caption').textContent = `Net profit, ₹ crore${state.custom ? '' : ' (illustrative)'}${state.rows.length > 5 ? ', latest five rows' : ''}`;
  $('profit-strip').innerHTML = shown.map((r) => `
    <li${r.netProfit === null ? ' class="gap"' : ''}>
      <span class="strip-value">${r.netProfit === null ? '<span class="gap-label">Not reported</span>' : profitText(r.netProfit)}</span>
      <span class="strip-year">${r.year}</span>
    </li>`).join('');
}

function renderSummary() {
  const { rows } = state;
  const first = rows[0];
  const last = rows.at(-1);
  const prev = rows.at(-2);
  const missing = rows.filter((r) => r.netProfit === null);
  const known = rows.filter((r) => r.netProfit !== null);
  const paras = [];

  let p1 = `Revenue ${revenuePhrase(first.revenue, last.revenue)}, from ${cr(first.revenue, revenueText)} in ${first.year} to ${cr(last.revenue, revenueText)} in ${last.year}.`;
  if (last.revenueGrowth !== null) {
    p1 += ` In the latest year it ${last.revenueGrowth < 0 ? 'fell' : 'grew'} ${pct(Math.abs(last.revenueGrowth))}`;
    p1 += prev.revenueGrowth !== null ? `, compared with ${signedPct(prev.revenueGrowth).replace('+', '')} the year before.` : '.';
  }
  paras.push(p1);

  if (known.length > 1) {
    const [k0, k1] = [known[0], known.at(-1)];
    let p2 = `Reported net profit went from ${cr(k0.netProfit, profitText)} to ${cr(k1.netProfit, profitText)} between ${k0.year} and ${k1.year}.`;
    if (k0.margin !== null && k1.margin !== null) {
      p2 += ` The last of those years made ${perHundred(k1.margin)}, compared with ${perHundred(k0.margin).split(' every')[0].replace(/ (from|on)$/, '')} in the first.`;
    }
    paras.push(p2);
  } else if (known.length === 1) {
    paras.push(`Only ${known[0].year} has a net profit figure, ${cr(known[0].netProfit, profitText)}, so there is no profit trend to describe.`);
  }

  if (missing.length) {
    paras.push(`Net profit for ${listText(missing.map((r) => r.year))} was not reported. The profit path through ${missing.length === 1 ? 'that year' : 'those years'} is unknown, and this page does not estimate it.`);
  }
  paras.push('The figures show what changed, not why. Reasons would have to come from the company’s own explanations.');
  $('summary-body').innerHTML = keepYears(paras.map((p) => `<p>${p}</p>`).join(''));

  const g = last.revenueGrowth;
  const rate = cagr(rows);
  const kpis = [
    ['Revenue', last.year, `₹${revenueText(last.revenue)} <small>crore</small>`,
      g === null ? 'Growth not available' : `${signedPct(g)} on ${prev.year}${prev.revenueGrowth !== null ? `, against ${signedPct(prev.revenueGrowth)} a year earlier` : ''}`],
    ['Net profit', last.year, last.netProfit === null ? NOT_REPORTED : `${rupees(last.netProfit, profitText)} <small>crore</small>`,
      last.netProfit === null ? 'Left blank in the source data' : last.profitGrowth !== null ? `${signedPct(last.profitGrowth)} on ${prev.year}` : last.netProfit < 0 ? 'A net loss for the year' : 'Growth not available'],
    ['Profit margin', last.year, last.margin === null ? 'Not available' : pct(last.margin),
      last.margin === null ? 'Needs net profit and revenue' : `${perHundred(last.margin)}${prev.margin === null ? '' : `. It was ${pct(prev.margin)} in ${prev.year}`}`],
    ['Annualised revenue growth', `${first.year} to ${last.year}`, rate === null ? 'Not available' : pct(rate), rate === null ? 'Starting revenue is zero' : 'The steady yearly rate that would give the same result'],
    ['Profit coverage', `${first.year} to ${last.year}`, `${known.length} of ${rows.length}`, `Years with a profit figure. ${missing.length ? `Missing: ${listText(missing.map((r) => r.year))}` : 'None missing'}`],
  ];
  $('kpis').innerHTML = keepYears(kpis.map(([label, period, value, note]) => `
    <div class="kpi">
      <dt>${label} <span>${period}</span></dt>
      <dd class="kpi-value${/^N/.test(value) ? ' kpi-na' : ''}">${value}</dd>
      <dd class="kpi-note">${note}</dd>
    </div>`).join(''));
}

function drawChart(animate = false) {
  const host = $('chart-svg');
  const { rows, selected } = state;
  const w = Math.max(260, Math.round(host.clientWidth));
  const slot = w / rows.length;
  const compact = slot < 74;
  const REV = { top: 58, base: 268 };
  const PRO = { top: 354, base: 464 };
  const h = 474;
  const maxRev = Math.max(...rows.map((r) => Math.max(r.revenue, r.amendedFrom ?? 0))) || 1;
  const maxPro = Math.max(0, ...rows.map((r) => r.netProfit ?? 0));
  const minPro = Math.min(0, ...rows.map((r) => r.netProfit ?? 0));
  const spanPro = maxPro - minPro || 1;
  const floor = PRO.base - (minPro < 0 ? 26 : 0); // room for labels under a loss
  const x = (i) => slot * (i + 0.5);
  const yR = (v) => REV.base - (v / maxRev) * (REV.base - REV.top);
  const yP = (v) => floor - ((v - minPro) / spanPro) * (floor - PRO.top);
  const labelP = (v) => yP(v) + (v < 0 ? 25 : -14);
  const zoom = Math.round(((PRO.base - PRO.top) / spanPro) / ((REV.base - REV.top) / maxRev));
  $('chart-zoom').textContent = zoom >= 2 ? `The profit panel is magnified about ${zoom.toLocaleString('en-IN')} times compared with the revenue panel, so do not compare heights between the two.` : 'The two panels use separate scales, so do not compare heights between them.';
  const barW = Math.min(64, slot * 0.5);

  let out = `<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" class="hatch-line"/></pattern></defs>`;
  out += `<rect class="slot-active" x="${slot * selected}" y="28" width="${slot}" height="${h - 28}"/>`;
  out += `<g class="titles" transform="translate(${$('chart-scroll').scrollLeft})"><rect class="key-rev" x="0" y="5" width="11" height="11" rx="2"/><text class="panel-title" x="18" y="15">Revenue, ₹ crore</text><line class="line" x1="2" x2="22" y1="310" y2="310"/><circle class="key-dot" cx="12" cy="310" r="5"/><text class="panel-title" x="31" y="315">Net profit, ₹ crore</text></g>`;

  rows.forEach((r, i) => {
    const top = yR(r.revenue);
    const height = REV.base - top;
    const left = x(i) - barW / 2;
    const rad = Math.min(4, height);
    if (height > 0) {
      out += `<path class="bar" d="M${left} ${REV.base}V${top + rad}q0 ${-rad} ${rad} ${-rad}h${barW - 2 * rad}q${rad} 0 ${rad} ${rad}V${REV.base}z"/>`;
    }
    out += `<text class="val" x="${x(i)}" y="${top - 9}">${revenueText(r.revenue)}</text>`;
    if (r.amendedFrom) {
      const y = yR(r.amendedFrom);
      out += `<line class="was" x1="${left}" x2="${left + barW}" y1="${y}" y2="${y}"/>`;
      out += `<text class="was-text${compact ? ' was-compact' : ''}" x="${x(i)}" y="${y + 17}">${compact ? '' : 'was '}${revenueText(r.amendedFrom)}</text>`;
    }
  });
  out += `<line class="base" x1="0" x2="${w}" y1="${REV.base}" y2="${REV.base}"/>`;

  // The profit line breaks wherever a value or a whole fiscal year is absent.
  let path = '';
  rows.forEach((r, i) => {
    if (r.netProfit === null) {
      out += `<rect class="gap-fill" x="${slot * i + 3}" y="${PRO.top - 24}" width="${slot - 6}" height="${PRO.base - PRO.top + 24}"/>`;
      out += `<rect class="gap-plate" x="${x(i) - 28}" y="${PRO.top + 18}" width="56" height="38" rx="3"/>`;
      out += `<text class="gap-text" x="${x(i)}" y="${PRO.top + 34}">Not</text><text class="gap-text" x="${x(i)}" y="${PRO.top + 49}">reported</text>`;
      return;
    }
    const joined = i > 0 && r.adjacent && rows[i - 1].netProfit !== null;
    path += `${joined ? 'L' : 'M'}${x(i)} ${yP(r.netProfit)}`;
  });
  out += `<line class="base" x1="0" x2="${w}" y1="${yP(0)}" y2="${yP(0)}"/>`;
  out += `<path class="line" d="${path}"/>`;
  rows.forEach((r, i) => {
    if (r.netProfit === null) return;
    out += `<circle class="dot" cx="${x(i)}" cy="${yP(r.netProfit)}" r="${i === selected ? 7 : 5.5}"/><text class="val" x="${x(i)}" y="${labelP(r.netProfit)}">${profitText(r.netProfit)}</text>`;
  });

  host.innerHTML = `<svg class="${animate ? 'animate' : ''}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="chart-title chart-desc">
    <title id="chart-title">Revenue bars above a net profit line, by fiscal year</title>
    <desc id="chart-desc">${rows.map((r) => `${r.year}: revenue ₹${revenueText(r.revenue)} crore, net profit ${r.netProfit === null ? 'not reported, shown as a gap' : `${rupees(r.netProfit, profitText)} crore`}.`).join(' ')}</desc>${out}</svg>`;
}

/** Profit drawn on the same scale as revenue, which the two chart panels cannot show. */
function shareOfRevenue(r) {
  if (r.margin === null) return `<div class="share"><h4>Profit as a share of revenue</h4><div class="share-unknown"></div><p>Unknown for ${r.year}</p></div>`;
  const bar = r.margin < 0 ? '' : `<svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="share-rev" width="100" height="10"/><rect class="share-pro" width="${r.margin.toFixed(2)}" height="10"/></svg>`;
  return `<div class="share"><h4>Profit as a share of revenue</h4>${bar}<p>${perHundred(r.margin)}</p></div>`;
}

function renderReadout() {
  const r = state.rows[state.selected];
  const notes = [];
  if (r.amendedFrom) notes.push(`Revenue was amended from ₹${revenueText(r.amendedFrom)} crore.`);
  if (r.netProfit === null) notes.push('Net profit was not reported, so profit growth and margin cannot be calculated.');
  else if (r.adjacent && r.netProfit < 0) notes.push('Profit growth is not shown for a loss-making year because the percentage would mislead.');
  else if (r.adjacent && r.profitGrowth === null) {
    notes.push(state.rows[state.selected - 1].netProfit < 0 ? 'Profit growth is not available because the previous year made a loss.' : state.rows[state.selected - 1].netProfit === null ? 'Profit growth is not available because the previous year has no profit figure.' : 'Profit growth is not available because the previous year’s profit was zero.');
  }
  const line = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  $('readout').innerHTML = `<h3>${r.year}</h3><dl>
    ${line('Revenue', cr(r.revenue, revenueText))}
    ${line('Revenue growth', signedPct(r.revenueGrowth) ?? 'Not available')}
    ${line(r.netProfit < 0 ? 'Net loss' : 'Net profit', r.netProfit === null ? NOT_REPORTED : cr(r.netProfit, profitText))}
    ${line('Profit growth', signedPct(r.profitGrowth) ?? 'Not available')}
    ${line('Profit margin', pct(r.margin) ?? 'Not available')}
  </dl>${shareOfRevenue(r)}${notes.map((n) => `<p>${n}</p>`).join('')}`;
}

function select(i) {
  if (i === state.selected) return;
  state.selected = i;
  drawChart();
  renderReadout();
  [...$('year-buttons').children].forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
}

function renderChart() {
  const { rows } = state;
  const missing = rows.filter((r) => r.netProfit === null).map((r) => r.year);
  $('year-buttons').style.setProperty('--n', rows.length);
  $('year-buttons').innerHTML = rows.map((r, i) => `<button type="button" data-i="${i}" aria-pressed="${i === state.selected}">${r.year}</button>`).join('');
  $('chart-caption').textContent = [
    missing.length ? `The hatched area marks ${listText(missing)}, where net profit was not reported. The line stops there and is not joined across the gap.` : '',
    ...rows.filter((r) => r.amendedFrom).map((r) => `The dashed mark on ${r.year} shows revenue before it was amended.`),
    state.custom ? '' : 'Fictional company, illustrative data.',
  ].filter(Boolean).join(' ');
  // Keep every label readable: with many years or long figures the plot scrolls inside its card.
  const longest = Math.max(...rows.map((r) => Math.max(revenueText(r.revenue).length, r.netProfit === null ? 0 : profitText(r.netProfit).length)));
  const minSlot = Math.max(rows.some((r) => r.netProfit === null) && rows.length > 5 ? 64 : 48, longest * 9.5 + 6);
  $('chart-plot').style.minWidth = `${Math.ceil(minSlot * rows.length)}px`;
  drawChart(true);
  $('chart-scroll').scrollLeft = $('chart-scroll').scrollWidth;
  renderReadout();
}

function renderTimeline() {
  const { rows } = state;
  const unbroken = rows.slice(1).every((r) => r.adjacent);
  $('timeline-h').textContent = unbroken ? `${capital(word(rows.length))}-year timeline` : `Timeline of ${word(rows.length)} fiscal years`;
  $('timeline-list').innerHTML = keepYears(rows.map((r, i) => {
    const missing = r.netProfit === null;
    const title = timelineTitle(rows, i);
    const known = lastKnownMargin(rows, i);

    let body = `Revenue was ${cr(r.revenue, revenueText)}`;
    body += r.revenueGrowth === null ? '.' : `, ${r.revenueGrowth === 0 ? 'the same as' : `${r.revenueGrowth > 0 ? 'up' : 'down'} ${pct(Math.abs(r.revenueGrowth))} on`} the previous year.`;
    if (r.amendedFrom) body += ` It was first recorded as ₹${revenueText(r.amendedFrom)}&nbsp;crore.`;
    if (missing) body += ' Net profit was not reported, so margin is unknown.';
    else {
      body += ` ${capital(profitWord(r.netProfit))} was ${cr(Math.abs(r.netProfit), profitText)}`;
      if (r.margin === null) body += '.';
      else body += `, a margin of ${pct(r.margin)}${known ? `, against ${pct(known.margin)} in ${known.year}` : ''}.`;
    }
    return `<li class="${missing ? 'is-missing' : r.amendedFrom ? 'is-amended' : ''}"><p class="t-year">${r.year}</p><h3>${title}</h3><p>${body}</p></li>`;
  }).join(''));
}

function renderNotes() {
  const { rows } = state;
  const notes = [];
  const last = rows.at(-1);
  const prev = rows.at(-2);

  rows.forEach((r, i) => {
    if (r.netProfit === null) {
      const next = rows[i + 1];
      notes.push(['missing', 'Missing', `${r.year} net profit is not reported`, '<span class="blank">Not reported</span>',
        'The source has no net profit figure for this year. That means unknown, which is different from zero.',
        `It is shown as “Not reported” everywhere and never estimated. Margin for ${r.year} is left out${next?.adjacent ? `, and so is profit growth for ${r.year} and ${next.year}` : ''}.`]);
    }
    if (r.amendedFrom) {
      const before = rows[i - 1];
      const after = rows[i + 1];
      const g = (a, b) => pct(((a - b) / b) * 100);
      notes.push(['amended', 'Amended', `${r.year} revenue was amended`, `<del><span class="vh">from </span>₹${revenueText(r.amendedFrom)}&nbsp;cr</del> <ins><span class="vh">to </span>₹${revenueText(r.revenue)}&nbsp;cr</ins>`,
        'The same year has two revenue figures: the one first recorded and a later correction.',
        `Every calculation uses the amended figure, and the original stays visible. On the original figure, ${r.year} growth would have been ${g(r.amendedFrom, before.revenue)} instead of ${pct(r.revenueGrowth)}, and ${after.year} growth ${g(after.revenue, r.amendedFrom)} instead of ${pct(after.revenueGrowth)}.`]);
    }
  });

  if (last.revenueGrowth !== null && prev.revenueGrowth !== null) {
    const gap = pointGap(last.revenueGrowth, prev.revenueGrowth);
    const peak = rows.reduce((a, b) => ((b.revenueGrowth ?? -Infinity) > (a.revenueGrowth ?? -Infinity) ? b : a));
    let text = `Growth in ${last.year} was ${faster(gap)}${gap === 0 ? ' as' : ' than'} in ${prev.year}.`;
    if (peak !== last) text += ` It is still below the ${pct(peak.revenueGrowth)} recorded in ${peak.year}.`;
    notes.push(['context', 'Context', `${last.year} revenue growth in context`, `${pct(last.revenueGrowth)} <small>against ${pct(prev.revenueGrowth)} in the prior year</small>`, text, 'Both comparisons are shown, because the choice of base year changes how strong the latest year looks.']);
  }
  state.warnings.forEach((w) => notes.push(['amended', 'Check', 'Worth checking', '', w, 'Your figures are shown exactly as supplied. Nothing was corrected or left out.']));
  if (state.custom) notes.push(['context', 'Scope', 'Amendments are not tracked', '', 'The CSV format has no column for earlier versions of a figure.', 'This page treats every value as final and cannot show whether any were amended.']);

  $('notes-list').innerHTML = keepYears(notes.map(([kind, tag, title, figure, found, handled]) => `
    <article class="note note-${kind}">
      <p class="tag">${tag}</p>
      <div class="note-head"><h3>${title}</h3>${figure ? `<p class="note-figure">${figure}</p>` : ''}</div>
      <dl><div><dt>What we found</dt><dd>${found}</dd></div><div><dt>How it is handled</dt><dd>${handled}</dd></div></dl>
    </article>`).join(''));
}

function renderTable() {
  const na = '<span class="na">Not available</span>';
  $('table-caption').firstElementChild.textContent = state.custom
    ? 'Figures from your CSV. Growth and margin are calculated by this page.'
    : 'Northstar Components Private Limited (fictional). Illustrative figures, not real filings.';
  $('table-body').innerHTML = state.rows.map((r, i) => {
    const status = [r.amendedFrom ? `Revenue amended from ₹${revenueText(r.amendedFrom)} crore` : '', r.netProfit === null ? 'Net profit missing' : ''].filter(Boolean).join('. ') || (state.custom ? 'As supplied' : 'As reported');
    const base = i === 0 ? '<span class="na">First year</span>' : na;
    return `<tr>
      <th scope="row">${r.year}</th>
      <td class="num">${revenueText(r.revenue)}</td>
      <td class="num">${signedPct(r.revenueGrowth) ?? base}</td>
      <td class="num${r.netProfit === null ? ' cell-gap' : ''}">${r.netProfit === null ? '<span>Not reported</span>' : profitText(r.netProfit)}</td>
      <td class="num">${signedPct(r.profitGrowth) ?? base}</td>
      <td class="num">${pct(r.margin) ?? na}</td>
      <td>${status}</td></tr>`;
  }).join('');
}

function show(rows, { custom, warnings = [] }) {
  Object.assign(state, { rows: derive(rows), custom, warnings, selected: rows.length - 1 });
  $('custom-banner').hidden = !custom;
  $('status-tag').textContent = custom ? 'Your CSV' : 'Fictional data';
  document.querySelectorAll('[data-sample-only]').forEach((el) => { el.hidden = custom; });
  document.querySelectorAll('[data-custom-only]').forEach((el) => { el.hidden = !custom; });
  document.title = custom ? 'Your figures: a financial story | FileSure' : 'Northstar Components (fictional): a five-year financial story | FileSure';
  renderHero();
  renderSummary();
  renderChart();
  renderTimeline();
  renderNotes();
  renderTable();
}

/* ---------- CSV form. User text is only ever written with textContent. ---------- */

const field = $('csv-text');
const errorBox = $('csv-errors');
const statusBox = $('csv-status');

function clearMessages() {
  errorBox.hidden = true;
  errorBox.replaceChildren();
  statusBox.replaceChildren();
  field.removeAttribute('aria-invalid');
  field.setAttribute('aria-describedby', 'csv-hint');
}

function goToLine(n) {
  const lines = field.value.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
  field.focus();
  field.setSelectionRange(start, start + (lines[n - 1]?.length ?? 0));
  field.scrollTop = Math.max(0, (n - 3) * parseFloat(getComputedStyle(field).lineHeight));
}

function showErrors(errors) {
  clearMessages();
  const h = document.createElement('h3');
  h.textContent = `${errors.length === 1 ? '1 problem' : `${errors.length} problems`} to fix. The page has not changed.`;
  const ul = document.createElement('ul');
  errors.slice(0, 25).forEach(({ line, message }) => {
    const li = document.createElement('li');
    if (line) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `Line ${line}`;
      b.setAttribute('aria-label', `Go to line ${line}`);
      b.addEventListener('click', () => goToLine(line));
      li.append(b, ' ');
    }
    li.append(message);
    ul.append(li);
  });
  errorBox.append(h, ul);
  errorBox.hidden = false;
  field.setAttribute('aria-invalid', 'true');
  field.setAttribute('aria-describedby', 'csv-errors csv-hint');
  errorBox.focus();
}

function showStatus(text, link = true) {
  clearMessages();
  const p = document.createElement('p');
  p.textContent = text;
  if (link) {
    const a = document.createElement('a');
    a.href = '#main';
    a.textContent = 'See the updated page';
    p.append(' ', a);
  }
  statusBox.append(p);
}

function apply() {
  const result = validateCsv(field.value);
  if (!result.ok) {
    showErrors(result.errors);
    return;
  }
  // The untouched sample keeps its amendment note, which the CSV itself cannot carry.
  const isSample = field.value.replace(/\r\n?/g, '\n').trim() === SAMPLE_CSV;
  show(isSample ? SAMPLE : result.rows, { custom: !isSample, warnings: result.warnings });
  const blanks = result.rows.filter((r) => r.netProfit === null).length;
  let text = isSample ? 'This is the sample data, unchanged.' : `Page updated with ${result.rows.length} fiscal years.`;
  if (!isSample && blanks) text += ` ${blanks === 1 ? '1 year has' : `${blanks} years have`} no net profit and will stay marked as missing.`;
  if (result.warnings.length) text += ` ${result.warnings.length === 1 ? '1 item is' : `${result.warnings.length} items are`} worth checking in the data notes.`;
  showStatus(text);
}

async function loadFile(file) {
  if (!file) return;
  if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
    showErrors([{ line: null, message: `"${file.name}" is not a CSV file. In a spreadsheet, use Save as or Export and choose CSV.` }]);
    return;
  }
  if (file.size > LIMITS.maxBytes) {
    showErrors([{ line: null, message: `"${file.name}" is larger than ${LIMITS.maxBytes / 1024} KB. Ten fiscal years need less than 1 KB, so keep only the year, revenue and netProfit columns.` }]);
    return;
  }
  try {
    field.value = await file.text();
    apply();
  } catch {
    showErrors([{ line: null, message: `"${file.name}" could not be read. Try choosing it again, or paste its contents.` }]);
  }
}

$('csv-form').addEventListener('submit', (e) => {
  e.preventDefault();
  apply();
});
$('csv-file').addEventListener('change', async (e) => {
  await loadFile(e.target.files[0]);
  e.target.value = ''; // lets the same file be chosen again after an edit
});

const zone = $('dropzone');
zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
zone.addEventListener('dragleave', () => zone.classList.remove('over'));
zone.addEventListener('drop', (e) => {
  e.preventDefault();
  zone.classList.remove('over');
  loadFile(e.dataTransfer.files[0]);
});

document.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', () => {
  const fromBanner = b.closest('#custom-banner');
  field.value = SAMPLE_CSV;
  show(SAMPLE, { custom: false });
  showStatus('Page reset to the Northstar sample.');
  if (fromBanner) $('main').focus({ preventScroll: true }); // the clicked button is now hidden
}));

$('csv-clear').addEventListener('click', () => {
  clearMessages();
  field.value = '';
  field.focus();
});

$('year-buttons').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) select(Number(b.dataset.i));
});
const slotAt = (e) => {
  const box = $('chart-svg').getBoundingClientRect();
  return Math.min(state.rows.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * state.rows.length)));
};
$('chart-svg').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') select(slotAt(e)); });
$('chart-scroll').addEventListener('scroll', () => {
  document.querySelector('.titles').setAttribute('transform', `translate(${$('chart-scroll').scrollLeft})`); // titles stay in view
});
$('chart-svg').addEventListener('click', (e) => select(slotAt(e)));

let lastWidth = 0;
new ResizeObserver(([entry]) => {
  const width = Math.round(entry.contentRect.width);
  if (width !== lastWidth) {
    if (lastWidth) drawChart();
    lastWidth = width;
  }
}).observe($('chart-svg'));

field.value = SAMPLE_CSV;
show(SAMPLE, { custom: false });
