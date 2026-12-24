export const HEADERS = ['year', 'revenue', 'netProfit'];
export const LIMITS = { minRows: 2, maxRows: 10, maxAmount: 100000, maxDecimals: 4, earliestYear: 1990, maxBytes: 20 * 1024 };

const byteLength = (s) => new TextEncoder().encode(s).length;

/** Shortens user input before quoting it in a message, so one bad cell cannot flood the page. */
const quote = (raw) => {
  const clean = raw.replace(/[\u0000-\u001F\u007F\uFFFD]+/g, ' ').trim();
  return clean.length > 40 ? `${clean.slice(0, 40)}…` : clean;
};

/** Splits CSV text into records, honouring quoted fields and keeping source line numbers. */
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const records = [];
  let cells = [];
  let cell = '';
  let quoted = false; // currently inside quotes
  let wasQuoted = false; // this cell has already closed its quotes
  let line = 1;
  let startLine = 1;
  let problem = null;

  const endCell = () => {
    cells.push(cell.trim());
    cell = '';
    wasQuoted = false;
  };
  const endRecord = () => {
    endCell();
    if (problem || cells.length > 1 || cells[0] !== '') records.push({ line: startLine, cells, problem });
    cells = [];
    problem = null;
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        wasQuoted = true;
      } else {
        if (c === '\n') line++;
        cell += c;
      }
    } else if (c === '"' && cell.trim() === '' && !wasQuoted) {
      quoted = true;
      cell = '';
    } else if (c === ',') {
      endCell();
    } else if (c === '\n') {
      endRecord();
      line++;
      startLine = line;
    } else {
      if (c === '"' || (wasQuoted && c.trim())) problem = 'has a misplaced quotation mark';
      cell += c;
    }
  }
  if (quoted) problem = 'opens a quotation mark that is never closed';
  endRecord();
  return records;
}

/** Accepts FY21-22, 2021-22 and 2021-2022 with a hyphen or dash. */
export function parseYear(raw) {
  const m = /^(?:FY\s*)?(\d{2}|\d{4})\s*[-–—/]\s*(\d{2}|\d{4})$/i.exec(raw);
  if (!m) return { error: `"${quote(raw)}" is not a fiscal year. Write it like FY21-22 or 2021-22.` };
  const expand = (s) => (s.length === 4 ? Number(s) : Number(s) + (Number(s) >= 80 ? 1900 : 2000));
  const start = expand(m[1]);
  const end = Number(m[2]);
  const expected = m[2].length === 4 ? start + 1 : (start + 1) % 100;
  if (end !== expected) return { error: `"${quote(raw)}" does not span two consecutive years. Write it like FY21-22.` };
  const two = (n) => String(n % 100).padStart(2, '0');
  return { startYear: start, year: `FY${two(start)}–${two(start + 1)}` };
}

/** Accepts plain decimals only. A negative netProfit is a net loss; negative revenue is an error. */
function parseAmount(raw, label) {
  const looksNegative = /^[-−–]\s*[\d.]/.test(raw) || /^\(\s*[\d.,]+\s*\)$/.test(raw);
  if (looksNegative && label === 'revenue') {
    return { error: `revenue is negative (${quote(raw)}). Revenue must be zero or above.` };
  }
  if (/^-?(\d+(\.\d+)?|\.\d+)$/.test(raw)) {
    if ((raw.split('.')[1] ?? '').length > LIMITS.maxDecimals) {
      return { error: `${label} (${quote(raw)}) has more than ${LIMITS.maxDecimals} decimal places. Round it yourself so the page shows exactly what you entered.` };
    }
    const value = Number(raw);
    if (Math.abs(value) > LIMITS.maxAmount) {
      return { error: `${label} of ${quote(raw)} is implausibly large for ₹ crore. The limit is 1,00,000. Check that the figure is not in rupees or lakh.` };
    }
    return { value: value === 0 ? 0 : value }; // turns -0 into 0
  }
  if (looksNegative) {
    return { error: `netProfit (${quote(raw)}) looks like a net loss. Write it with a plain hyphen and digits only, such as -1.2.` };
  }
  let hint = 'Use digits only, such as 18.9.';
  if (/^[₹\s\d.,]+$/.test(raw) && /\d/.test(raw)) hint = 'Remove currency symbols, spaces and thousands separators.';
  else if (label === 'netProfit') hint = 'If the figure is missing, leave the cell blank.';
  return { error: `${label} is not a number ("${quote(raw)}"). ${hint}` };
}

/**
 * Validates CSV text. Returns { ok, rows, errors, warnings }.
 * A blank netProfit becomes null, never zero. Any error rejects the whole file.
 */
export function validateCsv(text, { currentYear = new Date().getFullYear() } = {}) {
  const latestYear = Math.max(currentYear, 2026); // a wrong device clock must not reject the sample
  const errors = [];
  const warnings = [];
  const fail = (line, message) => errors.push({ line, message });
  const done = (rows = []) => ({ ok: errors.length === 0, rows: errors.length ? [] : rows, errors, warnings });

  if (byteLength(text) > LIMITS.maxBytes) {
    fail(null, `The data is longer than ${LIMITS.maxBytes / 1024} KB. Ten fiscal years need less than 1 KB, so keep only the year, revenue and netProfit columns.`);
    return done();
  }
  if (!text.trim()) {
    fail(null, 'There is no data. Paste CSV text or choose a file.');
    return done();
  }

  const [header, ...body] = parseCsv(text);
  const names = header.cells.map((c) => c.toLowerCase());
  const missing = HEADERS.filter((h) => !names.includes(h.toLowerCase()));
  const unknown = header.cells.filter((c) => !HEADERS.some((h) => h.toLowerCase() === c.toLowerCase()));
  const repeated = HEADERS.filter((h) => names.filter((n) => n === h.toLowerCase()).length > 1);
  if (header.problem || missing.length || unknown.length || repeated.length) {
    let message = 'The first row must be the header: year,revenue,netProfit.';
    if (header.problem) message += ` It ${header.problem}.`;
    else if (/[;\t]/.test(header.cells.join(','))) message += ' Separate columns with commas, not semicolons or tabs.';
    else {
      if (missing.length) message += ` Missing: ${missing.join(', ')}.`;
      if (unknown.length) message += ` Not recognised: ${unknown.slice(0, 5).map((u) => quote(u) || '(empty column)').join(', ')}.`;
      if (repeated.length) message += ` Repeated: ${repeated.join(', ')}.`;
    }
    fail(header.line, message);
    return done();
  }
  const col = Object.fromEntries(HEADERS.map((h) => [h, names.indexOf(h.toLowerCase())]));

  if (body.length > LIMITS.maxRows) {
    fail(null, `There are ${body.length} data rows. The limit is ${LIMITS.maxRows} fiscal years.`);
    return done();
  }
  if (body.length < LIMITS.minRows) {
    fail(null, `Add at least ${LIMITS.minRows} fiscal years below the header so there is a trend to show.`);
  }

  const seen = new Map();
  const rows = [];
  for (const { line, cells, problem } of body) {
    if (problem) {
      fail(line, `This row ${problem}.`);
      continue;
    }
    if (cells.length !== HEADERS.length) {
      const hint = cells.length > HEADERS.length
        ? 'Check for extra commas, including thousands separators.'
        : 'Keep the comma before a blank netProfit, for example FY23-24,15.6,';
      fail(line, `This row has ${cells.length} ${cells.length === 1 ? 'column' : 'columns'} instead of 3. ${hint}`);
      continue;
    }

    const rawYear = cells[col.year];
    const rawRevenue = cells[col.revenue];
    const rawProfit = cells[col.netProfit];
    let year = null;
    let revenue = null;
    let netProfit = null;

    if (!rawYear) fail(line, 'year is missing. Write it like FY21-22.');
    else {
      const y = parseYear(rawYear);
      if (y.error) fail(line, y.error);
      else if (y.startYear < LIMITS.earliestYear || y.startYear > latestYear) {
        fail(line, `${quote(rawYear)} is outside the accepted range. Use fiscal years starting between ${LIMITS.earliestYear} and ${latestYear}.`);
      } else if (seen.has(y.startYear)) {
        fail(line, `${y.year} is a duplicate. It already appears on line ${seen.get(y.startYear)}.`);
      } else {
        seen.set(y.startYear, line);
        year = y;
      }
    }

    if (!rawRevenue) fail(line, 'revenue is missing. Every year needs a revenue figure; only netProfit can be blank.');
    else {
      const r = parseAmount(rawRevenue, 'revenue');
      if (r.error) fail(line, r.error);
      else revenue = r.value;
    }

    if (rawProfit) {
      const p = parseAmount(rawProfit, 'netProfit');
      if (p.error) fail(line, p.error);
      else {
        netProfit = p.value;
        if (revenue !== null && netProfit > revenue) {
          fail(line, `netProfit (${rawProfit}) is implausible because it is higher than revenue (${rawRevenue}). Check the units and column order.`);
        }
      }
    }

    if (year && revenue !== null) rows.push({ ...year, revenue, netProfit, line });
  }

  if (errors.length) {
    errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    return done();
  }

  rows.sort((a, b) => a.startYear - b.startYear);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (r.netProfit !== null && r.revenue > 0 && r.netProfit / r.revenue > 0.5) {
      warnings.push(`${r.year} shows a profit margin above 50%. Check that both figures use ₹ crore.`);
    }
    if (r.netProfit !== null && r.netProfit < 0 && -r.netProfit > r.revenue) {
      warnings.push(`${r.year} shows a net loss larger than revenue. Check that both figures use ₹ crore.`);
    }
    if (!prev) return;
    if (r.startYear - prev.startYear > 1) {
      warnings.push(`There is no row between ${prev.year} and ${r.year}, so growth is not calculated across that gap.`);
    } else if (prev.revenue > 0 && (r.revenue / prev.revenue >= 10 || r.revenue / prev.revenue <= 0.1)) {
      warnings.push(`Revenue changes at least tenfold between ${prev.year} and ${r.year}. Check that both rows use ₹ crore.`);
    }
  });
  return done(rows.map(({ line, ...r }) => r));
}
