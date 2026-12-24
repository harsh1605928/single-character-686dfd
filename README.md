# FileSure financial story

A static, dependency-free site telling the five-year financial story of
Northstar Components Private Limited, a **fictional** company. All figures are
illustrative and are not real filings.

- `public/` is the published site
- `public/js/data.js` holds the sample figures, including the FY24–25 amendment
- `public/js/csv.js` parses and validates CSV input
- `public/js/metrics.js` derives growth, margin and narrative text
- `public/js/app.js` renders the page
- `tests/` runs with `npm test` (Node's built-in runner, nothing to install)

Missing net profit is `null` everywhere and is never converted to zero.
