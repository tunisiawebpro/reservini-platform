// Small helpers for the tables page (kept free of the DOM so they can be unit tested).
const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/;

// A QR that points to localhost or a home network address will not open on a customer's phone.
export function isLocalLink(link) {
  try {
    return PRIVATE_HOST.test(new URL(link).hostname);
  } catch {
    return true;
  }
}

export function bulkLabels(prefix, count, start = 1) {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 50)
    throw new Error("Choisissez entre 1 et 50 tables.");
  const p = String(prefix ?? "").trim();
  // A space separates the prefix from the number unless the prefix already ends with a symbol ("T-").
  const sep = /[\p{L}\p{N}]$/u.test(p) ? " " : "";
  const labels = Array.from({ length: n }, (_, i) => `${p}${sep}${start + i}`);
  if (labels.some((l) => l.length > 40))
    throw new Error(
      "Le préfixe est trop long (40 caractères au maximum par table).",
    );
  return labels;
}
