// Unified staff board: new / preparing / ready tickets, live via SSE with polling fallback.
import { api } from "/js/core/api.js";
import { enableRipples, toast, confirmDialog } from "/js/core/motion.js";
import { escapeHtml } from "/js/core/ui.js";
import { applyRestaurantTheme } from "/js/core/restaurantTheme.js";
import { applyRestaurantBranding } from "/js/core/restaurantBranding.js";

const slug = new URLSearchParams(location.search).get("slug") || "";
const base = `/restaurants/${encodeURIComponent(slug)}/orders`;
const $ = (id) => document.getElementById(id);
const OPEN = "pending,accepted,preparing,ready";
const NEXT = {
  pending: ["accept", "Accepter"],
  accepted: ["prepare", "Démarrer"],
  preparing: ["ready", "Prête"],
  ready: ["complete", "Terminée"],
};
let role = "";
let soundOn = false;
let known = new Set();
let first = true;
let busy = false;
let again = false;

function beep() {
  if (!soundOn) return;
  try {
    const ctx = new AudioContext();
    [880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(
        0.001,
        ctx.currentTime + i * 0.18 + 0.16,
      );
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.17);
    });
  } catch {
    /* audio blocked */
  }
}

const minutes = (iso) =>
  Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

function ticket(o, isNew) {
  const [verb, label] = NEXT[o.status] ?? [];
  const canManage = role !== "kitchen";
  const items = o.items
    .map(
      (i) =>
        `<li>${i.quantity} × ${escapeHtml(i.name)}${i.options.length || i.notes ? `<small>${[...i.options.map((x) => x.name), i.notes].filter(Boolean).map(escapeHtml).join(" · ")}</small>` : ""}</li>`,
    )
    .join("");
  const m = minutes(o.createdAt);
  return `<article class="card ticket ${o.status} ${isNew ? "fresh" : ""} ${m >= 10 && o.status !== "ready" ? "late" : ""}" data-id="${escapeHtml(o.id)}">
    <div class="head"><span class="num">#${o.orderNumber}</span><span>${o.tableLabel ? `Table ${escapeHtml(o.tableLabel)}` : "À emporter"}${o.customerName ? ` · ${escapeHtml(o.customerName)}` : ""}</span><span class="age" data-since="${escapeHtml(o.createdAt)}">${m} min</span></div>
    <ul>${items}</ul>${o.notes ? `<div class="note">${escapeHtml(o.notes)}</div>` : ""}
    <div class="acts">
      ${canManage && o.status === "pending" ? '<button class="btn btn-ghost" data-act="reject">Refuser</button>' : ""}
      ${verb ? `<button class="btn" data-act="${verb}">${label}</button>` : ""}
      ${canManage && o.status === "ready" && o.paymentStatus === "unpaid" ? '<button class="btn btn-soft" data-act="pay">Encaissé (espèces)</button>' : ""}
      ${o.paymentStatus === "paid" ? '<span class="badge badge-ok">Payée</span>' : ""}
    </div></article>`;
}

async function load() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    const { orders } = await api.get(`${base}?status=${OPEN}&limit=100`);
    const details = await Promise.all(
      orders
        .slice(0, 60)
        .map((o) => api.get(`${base}/${o.id}`).then((r) => r.order)),
    );
    details.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const fresh = details.filter(
      (o) => o.status === "pending" && !known.has(o.id),
    );
    if (fresh.length && !first) beep();
    const prev = known;
    const wasFirst = first;
    known = new Set(details.map((o) => o.id));
    first = false;
    const groups = {
      new: ["pending"],
      prep: ["accepted", "preparing"],
      ready: ["ready"],
    };
    for (const [key, statuses] of Object.entries(groups)) {
      const list = details.filter((o) => statuses.includes(o.status));
      $(`c-${key}`).innerHTML = list.length
        ? list.map((o) => ticket(o, !wasFirst && !prev.has(o.id))).join("")
        : '<div class="empty muted">—</div>';
      $(`n-${key}`).textContent = String(list.length);
    }
    const pending = details.filter((o) => o.status === "pending").length;
    document.title = pending ? `(${pending}) Cuisine` : "Cuisine";
  } catch (err) {
    if (err.status !== 401) toast(err.message, "bad");
  } finally {
    busy = false;
    if (again) {
      again = false;
      load();
    }
  }
}

async function act(id, action) {
  try {
    if (action === "pay")
      await api.post(`${base}/${id}/payment`, { method: "cash" });
    else if (
      action === "reject" &&
      !(await confirmDialog({
        title: "Refuser la commande ?",
        message: "Le client verra que la commande est refusée.",
        danger: true,
      }))
    )
      return;
    else if (action !== "pay") await api.post(`${base}/${id}/${action}`, {});
    load();
  } catch (err) {
    toast(err.message, "bad");
    load();
  }
}

$("board").addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  b.classList.add("is-loading");
  act(b.closest(".ticket").dataset.id, b.dataset.act);
});
$("sound").addEventListener("click", () => {
  soundOn = !soundOn;
  $("sound").textContent = soundOn ? "🔔" : "🔕";
  if (soundOn) beep();
});

function connect() {
  const es = new EventSource(`/api/v1${base}/stream`);
  es.onopen = () => {
    $("live").textContent = "En direct";
    $("live").classList.add("on");
    load();
  };
  es.onmessage = () => load();
  es.onerror = () => {
    $("live").textContent = "Reconnexion…";
    $("live").classList.remove("on");
  };
}

async function start() {
  enableRipples();
  applyRestaurantBranding(null);
  $("venue").textContent = slug;
  try {
    const { restaurants } = await api.get("/restaurants");
    const mine = restaurants.find((r) => r.slug === slug);
    if (!mine) {
      $("board").innerHTML =
        '<div class="empty">Établissement introuvable.</div>';
      return;
    }
    role = mine.role;
    applyRestaurantTheme(mine.theme);
    applyRestaurantBranding(mine);
  } catch {
    return;
  }
  await load();
  connect();
  setInterval(load, 20000); // safety net if the stream silently drops
  setInterval(
    () =>
      document.querySelectorAll(".age").forEach((el) => {
        el.textContent = `${minutes(el.dataset.since)} min`;
      }),
    30000,
  );
}
start();
