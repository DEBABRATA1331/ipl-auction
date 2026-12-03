// All money is stored as integer LAKHS. 100 L = 1 Cr.

export function fmt(lakhs, { rupee = true } = {}) {
  if (lakhs == null || isNaN(lakhs)) return '-';
  const sym = rupee ? '₹' : 'Rs ';
  if (Math.abs(lakhs) >= 100) {
    const cr = lakhs / 100;
    return `${sym}${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} Cr`;
  }
  return `${sym}${lakhs} L`;
}
export const fmtPdf = (l) => fmt(l, { rupee: false });

export function increment(current) {
  if (current < 100) return 5;
  if (current < 200) return 10;
  if (current < 500) return 20;
  return 25;
}

export function nextBidAmount(currentBid, basePrice) {
  if (currentBid == null) return basePrice;
  return currentBid + increment(currentBid);
}

// Parses "2 Cr", "75 L", "75L", "2cr", "200" (lakhs), "2.5" (<=20 treated as crore)
export function parseMoney(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v <= 20 ? Math.round(v * 100) : Math.round(v);
  const s = String(v).trim().toLowerCase().replace(/[₹,\s]|rs\.?/g, '');
  const n = parseFloat(s);
  if (isNaN(n)) return null;
  if (s.includes('cr')) return Math.round(n * 100);
  if (s.includes('l')) return Math.round(n);
  return n <= 20 ? Math.round(n * 100) : Math.round(n);
}
