import { t } from "./i18n.js";
const reduced = () =>
  globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function reveal(root = document) {
  const els = [...root.querySelectorAll(".reveal:not(.in)")];
  els.forEach((el, i) => el.style.setProperty("--i", String(i % 8)));
  if (reduced() || !("IntersectionObserver" in globalThis))
    return els.forEach((el) => el.classList.add("in"));
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      }),
    { threshold: 0.12 },
  );
  els.forEach((el) => io.observe(el));
}

export function countUp(el, to, { ms = 900, decimals = 0 } = {}) {
  if (reduced()) {
    el.textContent = to.toFixed(decimals);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / ms);
    el.textContent = (to * (1 - (1 - p) ** 3)).toFixed(decimals);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function enableRipples(root = document) {
  root.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest?.(".btn");
    if (!btn || btn.disabled || reduced()) return;
    const r = btn.getBoundingClientRect(),
      size = Math.max(r.width, r.height) / 4;
    const dot = Object.assign(document.createElement("span"), {
      className: "ripple",
    });
    dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    btn.append(dot);
    dot.addEventListener("animationend", () => dot.remove());
  });
}

export function toast(message, kind = "") {
  let host = document.querySelector(".toasts");
  if (!host) {
    host = Object.assign(document.createElement("div"), {
      className: "toasts",
    });
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "polite");
    document.body.append(host);
  }
  const el = Object.assign(document.createElement("div"), {
    className: `toast ${kind}`,
    textContent: message,
  });
  host.append(el);
  setTimeout(() => {
    el.classList.add("leaving");
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

export function confirmDialog({ title, message, danger = false }) {
  return new Promise((resolve) => {
    const dlg = Object.assign(document.createElement("dialog"), {
      className: "dlg",
    });
    dlg.innerHTML =
      '<h3></h3><p></p><div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" value="no"></button><button class="btn" value="yes"></button></div>';
    dlg.querySelector("h3").textContent = title;
    dlg.querySelector("p").textContent = message;
    const [no, yes] = dlg.querySelectorAll("button");
    no.textContent = t("common.cancel");
    yes.textContent = t("common.confirm");
    if (danger) yes.classList.add("btn-danger");
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close("no");
    });
    dlg.addEventListener("close", () => {
      resolve(dlg.returnValue === "yes");
      dlg.remove();
    });
    [no, yes].forEach((b) =>
      b.addEventListener("click", () => dlg.close(b.value)),
    );
    document.body.append(dlg);
    dlg.showModal();
  });
}
