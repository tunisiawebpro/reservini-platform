// Tables and QR codes: create, rename, download, renew and archive. Owner and manager only.
import { api } from "/js/core/api.js";
import { enableRipples, toast, confirmDialog } from "/js/core/motion.js";
import { escapeHtml } from "/js/core/ui.js";
import { bulkLabels, isLocalLink } from "/js/admin/tableLinks.js";
import { applyRestaurantTheme } from "/js/core/restaurantTheme.js";
import { applyRestaurantBranding } from "/js/core/restaurantBranding.js";

const slug = new URLSearchParams(location.search).get("slug") || "";
const base = `/restaurants/${encodeURIComponent(slug)}`;
const $ = (id) => document.getElementById(id);
applyRestaurantBranding(null);
let tables = [];

const qrUrl = (t, extra = "") =>
  `/api/v1${base}/tables/${encodeURIComponent(t.id)}/qr.svg?v=${encodeURIComponent(t.tokenRotatedAt ?? "0")}${extra}`;

function openForm({
  title,
  fields,
  values = {},
  submitLabel = "Enregistrer",
  onSubmit,
}) {
  const dlg = Object.assign(document.createElement("dialog"), {
    className: "dlg",
  });
  dlg.innerHTML = `<form><h3 style="margin:0"></h3>${fields.map((f) => `<div class="field"><label for="f-${f.name}">${escapeHtml(f.label)}</label><input class="input" id="f-${f.name}" name="${f.name}" value="${escapeHtml(values[f.name] ?? "")}" ${f.inputmode ? `inputmode="${f.inputmode}"` : ""} autocomplete="off"></div>`).join("")}
    <div class="ferr" role="alert"></div><div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-x>Annuler</button><button class="btn" type="submit">${escapeHtml(submitLabel)}</button></div></form>`;
  dlg.querySelector("h3").textContent = title;
  const form = dlg.querySelector("form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("[type=submit]");
    btn.classList.add("is-loading");
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      dlg.close();
    } catch (err) {
      dlg.querySelector(".ferr").textContent = err.message;
    }
    btn.classList.remove("is-loading");
  });
  dlg.querySelector("[data-x]").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector("input")?.focus();
}

async function reload() {
  tables = (await api.get(`${base}/tables`)).tables;
  render();
}

function render() {
  const local = tables.some((t) => isLocalLink(t.link));
  $("localWarn").hidden = !local;
  if (local)
    $("localWarn").textContent =
      "Les liens des cartes pointent vers une adresse locale (localhost ou réseau privé) : ils ne fonctionneront pas chez vos clients. Avant d’imprimer les cartes ou de programmer leur puce NFC, configurez l’adresse publique du site dans APP_ORIGIN.";
  $("tables").innerHTML = tables.length
    ? tables
        .map(
          (
            t,
          ) => `<div class="card stack tcard" data-id="${escapeHtml(t.id)}" style="text-align:center">
    <img src="${qrUrl(t)}" alt="QR de la carte QR + NFC de ${escapeHtml(t.label)}" width="170" height="170" style="margin-inline:auto;border:1px solid var(--line);border-radius:12px">
    <h3 style="margin:0">${escapeHtml(t.label)}</h3>
    <div class="row" style="justify-content:center;gap:6px"><button class="btn btn-soft" style="min-block-size:34px" data-act="copy">Copier le lien QR + NFC</button><a class="btn btn-ghost" style="min-block-size:34px" href="${qrUrl(t, "&download=1")}" download>Télécharger le QR</a>
    <a class="btn btn-ghost" style="min-block-size:34px" href="/admin/tables-print.html?slug=${encodeURIComponent(slug)}&id=${encodeURIComponent(t.id)}">Imprimer</a></div>
    <div class="row" style="justify-content:center;gap:6px"><button class="btn btn-ghost" style="min-block-size:34px" data-act="rename">Renommer</button><button class="btn btn-ghost" style="min-block-size:34px" data-act="rotate">Renouveler</button><button class="btn btn-ghost" style="min-block-size:34px" data-act="del">Archiver</button></div></div>`,
        )
        .join("")
    : '<div class="empty" style="grid-column:1/-1"><span class="icon">🪑</span>Aucune table. Créez-en une pour obtenir son QR.</div>';
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const t = tables.find((x) => x.id === b.closest("[data-id]")?.dataset.id);
  if (!t) return;
  try {
    if (b.dataset.act === "copy") {
      await navigator.clipboard.writeText(t.link);
      toast("Lien copié ✓", "ok");
    } else if (b.dataset.act === "rename")
      openForm({
        title: "Renommer la table",
        fields: [{ name: "label", label: "Nom de la table" }],
        values: { label: t.label },
        onSubmit: async (v) => {
          await api.patch(`${base}/tables/${t.id}`, { label: v.label });
          await reload();
        },
      });
    else if (
      b.dataset.act === "rotate" &&
      (await confirmDialog({
        title: `Renouveler le lien QR + NFC de « ${t.label} » ?`,
        message:
          "L’ancien QR et la puce NFC de cette carte pointeront encore vers l’ancien lien. Réimprimez le QR et reprogrammez la puce NFC de la même carte.",
        danger: true,
      }))
    ) {
      await api.post(`${base}/tables/${t.id}/rotate-token`, {});
      await reload();
      toast(
        "Lien renouvelé. Réimprimez le QR et reprogrammez la puce NFC de la carte.",
        "ok",
      );
    } else if (
      b.dataset.act === "del" &&
      (await confirmDialog({
        title: `Archiver « ${t.label} » ?`,
        message:
          "Le QR et la puce NFC de cette carte ne permettront plus de commander. Les anciennes commandes restent dans l’historique.",
        danger: true,
      }))
    ) {
      await api.del(`${base}/tables/${t.id}`);
      await reload();
      toast("Table archivée");
    }
  } catch (err) {
    toast(err.message, "bad");
  }
});

$("addOne").addEventListener("click", () =>
  openForm({
    title: "Nouvelle table",
    fields: [
      { name: "label", label: "Nom de la table (ex. Table 4, Terrasse 2)" },
    ],
    onSubmit: async (v) => {
      await api.post(`${base}/tables`, { label: v.label });
      await reload();
    },
  }),
);
$("addMany").addEventListener("click", () =>
  openForm({
    title: "Créer plusieurs tables",
    submitLabel: "Créer",
    fields: [
      { name: "prefix", label: "Préfixe (ex. Table)" },
      {
        name: "count",
        label: "Nombre de tables (1 à 50)",
        inputmode: "numeric",
      },
      { name: "start", label: "Premier numéro", inputmode: "numeric" },
    ],
    values: { prefix: "Table", count: "10", start: String(tables.length + 1) },
    onSubmit: async (v) => {
      const labels = bulkLabels(v.prefix, v.count, Number(v.start) || 1);
      const taken = new Set(tables.map((t) => t.label));
      const clash = labels.find((l) => taken.has(l));
      if (clash)
        throw new Error(`« ${clash} » existe déjà. Changez le premier numéro.`);
      for (const label of labels) await api.post(`${base}/tables`, { label });
      await reload();
      toast(`${labels.length} tables créées ✓`, "ok");
    },
  }),
);

(async function start() {
  enableRipples();
  for (const [id, path] of [
    ["menuLink", "/admin/menu.html"],
    ["kitchenLink", "/kitchen.html"],
    ["historyLink", "/orders.html"],
  ])
    $(id).href = `${path}?slug=${encodeURIComponent(slug)}`;
  $("printAll").href =
    `/admin/tables-print.html?slug=${encodeURIComponent(slug)}`;
  try {
    const { restaurants } = await api.get("/restaurants");
    const mine = restaurants.find((r) => r.slug === slug);
    if (!mine) {
      $("tables").innerHTML =
        '<div class="empty">Établissement introuvable.</div>';
      return;
    }
    applyRestaurantTheme(mine.theme);
    applyRestaurantBranding(mine);
    if (!["owner", "manager"].includes(mine.role)) {
      $("tables").innerHTML = "";
      $("notice").hidden = false;
      $("notice").textContent =
        "Seuls le propriétaire et les managers peuvent gérer les tables et les QR.";
      return;
    }
    $("addOne").hidden = $("addMany").hidden = $("printAll").hidden = false;
    await reload();
  } catch (err) {
    if (err.status !== 401) toast(err.message, "bad");
  }
})();
