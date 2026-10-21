const AMOUNT = /^(\d+)(?:\.(\d{1,3}))?$/;
const RATE = /^(\d+)(?:\.(\d{1,4}))?$/;

// Amounts are handled as integer millimes (1 TND = 1000) so no floating point is involved.
export function toMillimes(value) {
  const m = AMOUNT.exec(String(value));
  if (!m) throw new Error(`Invalid amount: ${value}`);
  return BigInt(m[1]) * 1000n + BigInt((m[2] ?? '').padEnd(3, '0'));
}

export function fromMillimes(value) {
  const n = BigInt(value);
  if (n < 0n) throw new Error('Negative amounts are not supported');
  const s = n.toString().padStart(4, '0');
  return `${s.slice(0, -3)}.${s.slice(-3)}`;
}

// '0.0700' (7%) -> 700n basis points
export function toBasisPoints(rate) {
  const m = RATE.exec(String(rate));
  if (!m) throw new Error(`Invalid rate: ${rate}`);
  return BigInt(m[1]) * 10000n + BigInt((m[2] ?? '').padEnd(4, '0'));
}

// Rounds half up to the nearest millime.
export function applyRate(amount, bps) {
  return (amount * bps + 5000n) / 10000n;
}

export function priceOrder(lines, { serviceBps = 0n, taxBps = 0n } = {}) {
  const priced = lines.map((l) => ({ lineTotal: (l.unit + l.optionsUnit) * BigInt(l.quantity) }));
  const subtotal = priced.reduce((sum, l) => sum + l.lineTotal, 0n);
  const serviceCharge = applyRate(subtotal, serviceBps);
  const taxTotal = applyRate(subtotal + serviceCharge, taxBps);
  return {
    lines: priced,
    subtotal,
    serviceCharge,
    taxTotal,
    total: subtotal + serviceCharge + taxTotal,
  };
}
