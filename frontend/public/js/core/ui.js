// Small UI helpers used across pages.

export function showToast(message, type = "info") {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.className = `toast toast-${type} show`;
  setTimeout(() => {
    el.classList.remove("show");
  }, 3000);
}

export function setLoading(el, loading) {
  if (!el) return;
  if (loading) {
    el.disabled = true;
    el.dataset.origText = el.textContent;
    el.textContent = "Loading…";
  } else {
    el.disabled = false;
    el.textContent = el.dataset.origText || el.textContent;
  }
}

export function formatMoney(value) {
  if (value === null || value === undefined) return "—";
  return parseFloat(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString();
}

export function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

export function statusBadge(status) {
  const classes = {
    pending: "badge pending",
    accepted: "badge accepted",
    preparing: "badge preparing",
    ready: "badge ready",
    completed: "badge completed",
    rejected: "badge rejected",
    cancelled: "badge cancelled",
  };
  const label = (status || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return `<span class="${classes[status] || "badge"}">${escapeHtml(label)}</span>`;
}
