// Fictional, illustrative figures in ₹ crore. `null` means "not reported" and
// must never be converted to zero.
export const SAMPLE = Object.freeze([
  { startYear: 2021, year: 'FY21–22', revenue: 8.4, netProfit: 0.42 },
  { startYear: 2022, year: 'FY22–23', revenue: 11.2, netProfit: 0.68 },
  { startYear: 2023, year: 'FY23–24', revenue: 15.6, netProfit: null },
  { startYear: 2024, year: 'FY24–25', revenue: 18.9, netProfit: 1.05, amendedFrom: 17.8 },
  { startYear: 2025, year: 'FY25–26', revenue: 24.7, netProfit: 1.86 },
]);

export const SAMPLE_CSV = [
  'year,revenue,netProfit',
  ...SAMPLE.map((r) => `${r.year.replace('–', '-')},${r.revenue},${r.netProfit ?? ''}`),
].join('\n');
