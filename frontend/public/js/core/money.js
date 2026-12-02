// Money is handled as integer millimes (1 TND = 1000) so no floating point is involved in the maths.
const AMOUNT = /^(\d+)(?:\.(\d{1,3}))?$/;
export function toMillimes(value) {
  const m = AMOUNT.exec(String(value ?? "0"));
  if (!m) throw new Error(`Invalid amount: ${value}`);
  return BigInt(m[1]) * 1000n + BigInt((m[2] ?? "").padEnd(3, "0"));
}
export function fromMillimes(n) {
  const s = BigInt(n).toString().padStart(4, "0");
  return `${s.slice(0, -3)}.${s.slice(-3)}`;
}
const LOCALE_TAG = { fr: "fr-TN", ar: "ar-TN", en: "en-GB" };
// Display only: the millimes value is converted to a number after all the arithmetic is done.
export function formatMoney(millimes, currency = "TND", locale = "fr") {
  return new Intl.NumberFormat(LOCALE_TAG[locale] ?? "fr-TN", {
    style: "currency",
    currency,
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(Number(millimes) / 1000);
}
export const lineTotal = (item) => {
  const options = Array.isArray(item?.options) ? item.options : [];
  return (
    (toMillimes(item.price) +
      options.reduce((s, o) => s + toMillimes(o.priceDelta), 0n)) *
    BigInt(item.quantity)
  );
};
