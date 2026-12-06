// Menu studio: categories and products for one venue (owner and manager can edit).
import { api } from "/js/core/api.js";
import { enableRipples, toast, confirmDialog } from "/js/core/motion.js";
import { escapeHtml } from "/js/core/ui.js";
import { formatMoney, toMillimes } from "/js/core/money.js";
import {
  applyRestaurantTheme,
  normalizeRestaurantTheme,
  RESTAURANT_THEMES,
} from "/js/core/restaurantTheme.js";
import { applyRestaurantBranding } from "/js/core/restaurantBranding.js";
import {
  MODES,
  modeOf,
  ruleText,
  rulesFromMode,
} from "/js/admin/optionRules.js";

const slug = new URLSearchParams(location.search).get("slug") || "";
const base = `/restaurants/${encodeURIComponent(slug)}`;
const $ = (id) => document.getElementById(id);
let canEdit = false;
let categories = [];
let products = [];
let archivedCategories = [];
let archivedProducts = [];
let selected = null;
let showArchived = false;
let savedTheme = "classic";
let previewTheme = "classic";

const price = (v) => formatMoney(toMillimes(v), "TND", "fr");

// fields: [{ name, label, type?: 'text'|'textarea'|'select', options?, inputmode? }]; onSubmit throws to show an error.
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
  const control = (f) => {
    const v = values[f.name] ?? "";
    if (f.type === "select") {
      return `<select class="input" id="f-${f.name}" name="${f.name}">${f.options.map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === v ? "selected" : ""}>${escapeHtml(o.label)}</option>`).join("")}</select>`;
    }
    if (f.type === "file") {
      return `${f.current ? `<div class="row"><img class="thumb" src="${escapeHtml(f.current)}" alt=""><label class="row" style="gap:6px"><input type="checkbox" name="removeImage"> Retirer la photo</label></div>` : ""}
        <input class="input" type="file" id="f-${f.name}" name="${f.name}" accept="image/jpeg,image/png,image/webp" style="padding-block:8px"><img class="thumb preview" alt="" hidden>`;
    }
    if (f.type === "textarea")
      return `<textarea class="input" id="f-${f.name}" name="${f.name}" rows="3" style="padding-block:10px">${escapeHtml(v)}</textarea>`;
    return `<input class="input" id="f-${f.name}" name="${f.name}" value="${escapeHtml(v)}" ${f.inputmode ? `inputmode="${f.inputmode}"` : ""} autocomplete="off">`;
  };
  dlg.innerHTML = `<form><h3 style="margin:0"></h3>${fields.map((f) => `<div class="field"><label for="f-${f.name}">${escapeHtml(f.label)}</label>${control(f)}</div>`).join("")}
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
  dlg.querySelector("input[type=file]")?.addEventListener("change", (e) => {
    // data: URLs are allowed by the CSP, blob: URLs are not.
    const img = dlg.querySelector(".preview");
    const f = e.target.files[0];
    img.hidden = !f;
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  });
  dlg.querySelector("[data-x]").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector("input,select,textarea")?.focus();
}

async function reload() {
  [categories, products, archivedCategories, archivedProducts] =
    await Promise.all([
      api.get(`${base}/categories`),
      api.get(`${base}/products`),
      api.get(`${base}/categories?archived=true`),
      api.get(`${base}/products?archived=true`),
    ]).then(([c, p, ac, ap]) => [
      c.categories,
      p.products,
      ac.categories,
      ap.products,
    ]);
  if (!categories.some((c) => c.id === selected))
    selected = categories[0]?.id ?? null;
  render();
}

function render() {
  $("cats").innerHTML = categories.length
    ? categories
        .map(
          (c) =>
            `<div class="cat-item ${c.id === selected ? "on" : ""}" data-cat="${escapeHtml(c.id)}" tabindex="0" role="button"><span>${escapeHtml(c.name)}</span><small>${products.filter((p) => p.categoryId === c.id).length}</small></div>`,
        )
        .join("")
    : '<div class="muted">Aucune catégorie.</div>';
  const cat = categories.find((c) => c.id === selected);
  const list = products.filter((p) => p.categoryId === selected);
  $("products").innerHTML = !cat
    ? '<div class="empty"><span class="icon">📋</span>Créez une catégorie pour commencer.</div>'
    : `
    <div class="row"><h2 style="margin:0;flex:1">${escapeHtml(cat.name)}</h2>${canEdit ? '<button class="btn btn-ghost" data-act="ren-cat">Renommer</button><button class="btn btn-ghost" data-act="del-cat">Archiver</button>' : ""}</div>
    ${
      list.length
        ? list
            .map(
              (
                p,
              ) => `<div class="card prod ${p.available ? "" : "off"}" data-id="${escapeHtml(p.id)}">${p.imageUrl ? `<img class="thumb" src="${escapeHtml(p.imageUrl)}" alt="" loading="lazy">` : '<div class="thumb ph" aria-hidden="true">🍽</div>'}<div><div class="pname"><strong>${escapeHtml(p.name)}</strong></div>${p.description ? `<div class="muted" style="font-size:.9rem">${escapeHtml(p.description)}</div>` : ""}</div>
      <strong>${price(p.price)}</strong>
      <div class="row" style="flex-wrap:nowrap"><label class="switch" title="Disponible"><input type="checkbox" data-act="avail" ${p.available ? "checked" : ""} ${canEdit ? "" : "disabled"} aria-label="Disponible"><span></span></label>
      ${canEdit ? '<button class="btn btn-ghost" style="min-block-size:36px" data-act="opts">Options</button><button class="btn btn-ghost" style="min-block-size:36px" data-act="edit">Modifier</button><button class="btn btn-ghost" style="min-block-size:36px" data-act="del" aria-label="Archiver">✕</button>' : ""}</div></div>`,
            )
            .join("")
        : '<div class="empty"><span class="icon">☕</span>Aucun produit dans cette catégorie.</div>'
    }`;
  renderArchiveControls();
}

function archivedHtml() {
  if (!archivedCategories.length && !archivedProducts.length) return "";
  const catHtml = archivedCategories.length
    ? `<div class="row"><h3 style="margin:0;flex:1">Catégories archivées</h3>${canEdit ? '<button class="btn btn-ghost" data-act="toggle-archived">Masquer</button>' : ""}</div>
      ${archivedCategories
        .map(
          (c) =>
            `<div class="card prod archived-cat" data-id="${escapeHtml(c.id)}" style="grid-template-columns:1fr auto"><div><strong>${escapeHtml(c.name)}</strong></div>${canEdit ? '<button class="btn btn-ghost btn-danger" data-act="purge-cat" style="min-block-size:36px" aria-label="Supprimer définitivement">Suppr. définitive</button>' : ""}</div>`,
        )
        .join("")}`
    : "";
  const prodHtml = archivedProducts.length
    ? `<div class="row" style="margin-block-start:12px"><h3 style="margin:0;flex:1">Produits archivés</h3>${canEdit ? '<button class="btn btn-ghost" data-act="toggle-archived">Masquer</button>' : ""}</div>
      ${archivedProducts
        .map(
          (p) =>
            `<div class="card prod" data-id="${escapeHtml(p.id)}" style="grid-template-columns:56px 1fr auto auto">${p.imageUrl ? `<img class="thumb" src="${escapeHtml(p.imageUrl)}" alt="" loading="lazy">` : '<div class="thumb ph" aria-hidden="true">🍽</div>'}<div><strong>${escapeHtml(p.name)}</strong><div class="muted" style="font-size:.9rem">${price(p.price)}</div></div>${canEdit ? '<button class="btn btn-ghost btn-danger" data-act="purge-prod" style="min-block-size:36px" aria-label="Supprimer définitivement">Suppr. définitive</button>' : ""}</div>`,
        )
        .join("")}`
    : "";
  return `<section id="archivedSection" style="border-top:1px solid var(--line);padding-block-start:16px;margin-block-start:20px">${catHtml}${prodHtml}</section>`;
}

function renderArchiveControls() {
  const total = archivedCategories.length + archivedProducts.length;
  document.getElementById("archiveControls")?.remove();
  document.getElementById("archivedSection")?.remove();
  if (!total) return;
  $("products").insertAdjacentHTML(
    "beforeend",
    `<div id="archiveControls"><div class="row" style="margin-block-start:16px"><button class="btn btn-ghost" data-act="toggle-archived">${showArchived ? "Masquer les archivés" : `Voir les archivés (${total})`}</button></div></div>`,
  );
  if (showArchived) {
    $("products").insertAdjacentHTML("beforeend", archivedHtml());
  }
}

// Photos are shrunk in the browser (max 1024px, WebP) so uploads stay small on slow connections.
async function shrink(file, max = 1024) {
  if (!file.type.startsWith("image/"))
    throw new Error("Choisissez une image (JPEG, PNG ou WebP).");
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = Object.assign(document.createElement("canvas"), {
    width: Math.round(bmp.width * scale),
    height: Math.round(bmp.height * scale),
  });
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const toBlob = (type, q) =>
    new Promise((resolve) => canvas.toBlob(resolve, type, q));
  let blob = await toBlob("image/webp", 0.82);
  if (blob?.type !== "image/webp") blob = await toBlob("image/jpeg", 0.85);
  if (!blob || blob.size > 2 * 1024 * 1024)
    throw new Error("Image trop lourde, choisissez-en une plus petite.");
  return blob;
}

const productFields = (p) => [
  { name: "name", label: "Nom" },
  { name: "description", label: "Description", type: "textarea" },
  {
    name: "price",
    label: "Prix (TND, jusqu’à 3 décimales)",
    inputmode: "decimal",
  },
  {
    name: "categoryId",
    label: "Catégorie",
    type: "select",
    options: categories.map((c) => ({ value: c.id, label: c.name })),
  },
  { name: "image", label: "Photo du plat", type: "file", current: p?.imageUrl },
];

function editProduct(p) {
  openForm({
    title: p ? "Modifier le produit" : "Nouveau produit",
    fields: productFields(p),
    values: p
      ? {
          name: p.name,
          description: p.description ?? "",
          price: p.price,
          categoryId: p.categoryId,
        }
      : { categoryId: selected, price: "" },
    onSubmit: async (v) => {
      const body = {
        name: v.name,
        description: v.description,
        price: v.price,
        categoryId: v.categoryId,
      };
      const saved = p
        ? (await api.patch(`${base}/products/${p.id}`, body)).product
        : (await api.post(`${base}/products`, body)).product;
      selected = v.categoryId;
      try {
        const photo =
          v.image instanceof File && v.image.size > 0
            ? await shrink(v.image)
            : null;
        if (photo)
          await api.upload(`${base}/products/${saved.id}/image`, photo);
        else if (v.removeImage === "on" && p?.imageUrl)
          await api.del(`${base}/products/${saved.id}/image`);
      } catch (err) {
        toast(
          `Produit enregistré, mais la photo a échoué : ${err.message}`,
          "bad",
        );
      }
      await reload();
      toast("Enregistré ✓", "ok");
    },
  });
}

// Option groups (size, extras...) and their choices, managed in one dialog per product.
function manageOptions(p) {
  const dlg = Object.assign(document.createElement("dialog"), {
    className: "dlg wide",
  });
  let groups = [];
  const url = (path) => `${base}${path}`;
  const find = (gid, oid) => {
    const g = groups.find((x) => x.id === gid);
    return oid ? [g, g?.options.find((o) => o.id === oid)] : [g];
  };
  const draw = async () => {
    try {
      groups = (await api.get(url(`/products/${p.id}/option-groups`))).groups;
    } catch (err) {
      toast(err.message, "bad");
      return;
    }
    dlg.innerHTML = `<div class="row"><h3 style="margin:0;flex:1"></h3><button class="btn btn-ghost" style="min-block-size:36px" data-oa="close">Fermer</button></div>
      <p class="muted" style="margin:0">Ex. : une taille obligatoire, des suppléments optionnels. Les clients les voient sur le menu.</p>
      ${groups
        .map(
          (
            g,
          ) => `<section class="og" data-g="${escapeHtml(g.id)}"><div class="row"><strong>${escapeHtml(g.name)}</strong><span class="muted">${escapeHtml(ruleText(g))}</span><span style="flex:1"></span>
        <button class="btn btn-ghost" style="min-block-size:32px" data-oa="edit-g">Modifier</button><button class="btn btn-ghost" style="min-block-size:32px" data-oa="del-g" aria-label="Supprimer le groupe">✕</button></div>
        ${
          g.options
            .map(
              (
                o,
              ) => `<div class="optrow" data-o="${escapeHtml(o.id)}"><span>${escapeHtml(o.name)}</span><span class="muted">${toMillimes(o.priceDelta) ? `+${formatMoney(toMillimes(o.priceDelta), "TND", "fr")}` : "inclus"}</span>
          <label class="switch" title="Disponible"><input type="checkbox" data-oa="avail" ${o.available ? "checked" : ""} aria-label="Disponible"><span></span></label>
          <button class="btn btn-ghost" style="min-block-size:32px" data-oa="edit-o">Modifier</button><button class="btn btn-ghost" style="min-block-size:32px" data-oa="del-o" aria-label="Supprimer">✕</button></div>`,
            )
            .join("") ||
          '<div class="muted" style="padding-block:6px">Aucune option.</div>'
        }
        <button class="btn btn-soft" style="min-block-size:36px;margin-block-start:8px" data-oa="add-o">+ Option</button></section>`,
        )
        .join("")}
      <button class="btn" data-oa="add-g">+ Groupe d’options</button>`;
    dlg.querySelector("h3").textContent = `Options · ${p.name}`;
  };
  const groupFields = [
    { name: "name", label: "Nom du groupe (ex. Taille, Suppléments)" },
    { name: "mode", label: "Type de choix", type: "select", options: MODES },
    {
      name: "max",
      label: "Nombre maximum de choix (choix multiple seulement)",
      inputmode: "numeric",
    },
  ];
  const optionFields = [
    { name: "name", label: "Nom (ex. Grand, Sirop)" },
    {
      name: "priceDelta",
      label: "Supplément de prix (TND, 0 si inclus)",
      inputmode: "decimal",
    },
  ];
  dlg.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-oa]");
    if (!b || b.dataset.oa === "avail") return;
    const gid = b.closest("[data-g]")?.dataset.g;
    const oid = b.closest("[data-o]")?.dataset.o;
    const act = b.dataset.oa;
    try {
      if (act === "close") dlg.close();
      else if (act === "add-g")
        openForm({
          title: "Nouveau groupe",
          fields: groupFields,
          values: { mode: "single_required", max: "2" },
          onSubmit: async (v) => {
            await api.post(url(`/products/${p.id}/option-groups`), {
              name: v.name,
              ...rulesFromMode(v.mode, v.max),
            });
            await draw();
          },
        });
      else if (act === "edit-g") {
        const [g] = find(gid);
        openForm({
          title: "Modifier le groupe",
          fields: groupFields,
          values: {
            name: g.name,
            mode: modeOf(g),
            max: String(g.maxSelect > 1 ? g.maxSelect : 2),
          },
          onSubmit: async (v) => {
            await api.patch(url(`/option-groups/${gid}`), {
              name: v.name,
              ...rulesFromMode(v.mode, v.max),
            });
            await draw();
          },
        });
      } else if (
        act === "del-g" &&
        (await confirmDialog({
          title: "Supprimer ce groupe ?",
          message:
            "Ses options seront supprimées. Les anciennes commandes ne changent pas.",
          danger: true,
        }))
      ) {
        await api.del(url(`/option-groups/${gid}`));
        await draw();
      } else if (act === "add-o")
        openForm({
          title: "Nouvelle option",
          fields: optionFields,
          values: { priceDelta: "0" },
          onSubmit: async (v) => {
            await api.post(url(`/option-groups/${gid}/options`), {
              name: v.name,
              priceDelta: v.priceDelta || "0",
            });
            await draw();
          },
        });
      else if (act === "edit-o") {
        const [, o] = find(gid, oid);
        openForm({
          title: "Modifier l’option",
          fields: optionFields,
          values: { name: o.name, priceDelta: o.priceDelta },
          onSubmit: async (v) => {
            await api.patch(url(`/options/${oid}`), {
              name: v.name,
              priceDelta: v.priceDelta || "0",
            });
            await draw();
          },
        });
      } else if (
        act === "del-o" &&
        (await confirmDialog({
          title: "Supprimer cette option ?",
          message: "Elle disparaît du menu.",
          danger: true,
        }))
      ) {
        await api.del(url(`/options/${oid}`));
        await draw();
      }
    } catch (err) {
      toast(err.message, "bad");
    }
  });
  dlg.addEventListener("change", async (e) => {
    const box = e.target.closest('[data-oa="avail"]');
    if (!box) return;
    try {
      await api.patch(url(`/options/${box.closest("[data-o]").dataset.o}`), {
        available: box.checked,
      });
    } catch (err) {
      box.checked = !box.checked;
      toast(err.message, "bad");
    }
  });
  dlg.addEventListener("close", () => {
    dlg.remove();
  });
  document.body.append(dlg);
  dlg.showModal();
  draw();
}

document.addEventListener("click", async (e) => {
  const cat = e.target.closest("[data-cat]");
  if (cat) {
    selected = cat.dataset.cat;
    render();
    return;
  }
  const btn = e.target.closest("[data-act]");
  if (!btn || btn.dataset.act === "avail") return;
  const id = btn.closest(".prod")?.dataset.id;
  const item =
    products.find((x) => x.id === id) ??
    archivedProducts.find((x) => x.id === id) ??
    archivedCategories.find((x) => x.id === id);
  try {
    if (btn.dataset.act === "toggle-archived") {
      showArchived = !showArchived;
      render();
      return;
    }
    if (btn.dataset.act === "edit") editProduct(item);
    else if (btn.dataset.act === "opts") manageOptions(item);
    else if (
      btn.dataset.act === "del" &&
      (await confirmDialog({
        title: `Archiver « ${item.name} » ?`,
        message:
          "Le produit disparaît du menu. Les anciennes commandes gardent leur historique.",
        danger: true,
      }))
    ) {
      await api.del(`${base}/products/${id}`);
      await reload();
      toast("Produit archivé");
    } else if (
      btn.dataset.act === "purge-prod" &&
      (await confirmDialog({
        title: `Supprimer définitivement « ${item.name} » ?`,
        message:
          "Cette suppression est irréversible. Le produit et son historique lié sont supprimés. Les anciennes commandes gardent leur historique.",
        danger: true,
      }))
    ) {
      await api.del(`${base}/products/${id}/permanent`);
      await reload();
      toast("Produit supprimé définitivement");
    } else if (btn.dataset.act === "ren-cat") {
      const c = categories.find((x) => x.id === selected);
      openForm({
        title: "Renommer la catégorie",
        fields: [{ name: "name", label: "Nom" }],
        values: { name: c.name },
        onSubmit: async (v) => {
          await api.patch(`${base}/categories/${c.id}`, { name: v.name });
          await reload();
        },
      });
    } else if (
      btn.dataset.act === "purge-cat" &&
      (await confirmDialog({
        title: `Supprimer définitivement « ${item.name} » ?`,
        message:
          "Cette suppression est irréversible. La catégorie et ses produits sont supprimés. Les anciennes commandes gardent leur historique.",
        danger: true,
      }))
    ) {
      await api.del(`${base}/categories/${id}/permanent`);
      await reload();
      toast("Catégorie supprimée définitivement");
    } else if (
      btn.dataset.act === "del-cat" &&
      (await confirmDialog({
        title: "Archiver la catégorie ?",
        message: "Elle doit d’abord être vide.",
        danger: true,
      }))
    ) {
      await api.del(`${base}/categories/${selected}`);
      await reload();
      toast("Catégorie archivée");
    }
  } catch (err) {
    toast(err.message, "bad");
  }
});

document.addEventListener("change", async (e) => {
  const box = e.target.closest('[data-act="avail"]');
  if (!box) return;
  const id = box.closest(".prod").dataset.id;
  const p = products.find((x) => x.id === id);
  try {
    await api.patch(`${base}/products/${id}`, { available: box.checked });
    p.available = box.checked;
    box.closest(".prod").classList.toggle("off", !box.checked);
  } catch (err) {
    box.checked = !box.checked;
    toast(err.message, "bad");
  }
});

$("addProduct").addEventListener("click", () => {
  if (!categories.length) return toast("Créez d’abord une catégorie", "bad");
  editProduct(null);
});
$("addCat").addEventListener("click", () =>
  openForm({
    title: "Nouvelle catégorie",
    fields: [{ name: "name", label: "Nom" }],
    onSubmit: async (v) => {
      const r = await api.post(`${base}/categories`, { name: v.name });
      selected = r.category.id;
      await reload();
    },
  }),
);

$("editLogo").addEventListener("click", async () => {
  try {
    const { settings } = await api.get(`${base}/settings`);
    openForm({
      title: "Logo du restaurant",
      fields: [
        {
          name: "logo",
          label: "Choisissez une image (JPEG, PNG ou WebP)",
          type: "file",
          current: settings.logoUrl,
        },
      ],
      submitLabel: "Enregistrer le logo",
      onSubmit: async (values) => {
        const image =
          values.logo instanceof File && values.logo.size > 0
            ? await shrink(values.logo, 512)
            : null;
        if (image) {
          await api.upload(`${base}/branding/logo`, image);
        } else if (values.removeImage === "on" && settings.logoUrl) {
          await api.del(`${base}/branding/logo`);
        } else {
          throw new Error(
            "Choisissez une image ou cochez « Retirer la photo ».",
          );
        }
        toast("Logo du restaurant mis à jour ✓", "ok");
      },
    });
  } catch (err) {
    toast(err.message, "bad");
  }
});

function renderThemeChoices() {
  $("themeChoices").innerHTML = Object.entries(RESTAURANT_THEMES)
    .map(
      ([key, theme]) => `
        <button
          class="theme-choice"
          type="button"
          data-theme-choice="${key}"
          aria-pressed="${key === previewTheme}"
          style="--theme-brand:${theme.brand};--theme-soft:${theme.tokens["--brand-soft"]}"
        >
          <span class="theme-choice-preview" aria-hidden="true">
            <span></span><span></span>
          </span>
          <span>
            <strong>${escapeHtml(theme.label)}</strong>
            <small>${escapeHtml(theme.description)}</small>
          </span>
        </button>
      `,
    )
    .join("");
}

$("editTheme").addEventListener("click", () => {
  previewTheme = savedTheme;
  applyRestaurantTheme(previewTheme);
  renderThemeChoices();
  $("themeDialog").showModal();
});

$("themeChoices").addEventListener("click", (event) => {
  const choice = event.target.closest("[data-theme-choice]");
  if (!choice) return;
  previewTheme = normalizeRestaurantTheme(choice.dataset.themeChoice);
  applyRestaurantTheme(previewTheme);
  renderThemeChoices();
});

$("cancelTheme").addEventListener("click", () => {
  $("themeDialog").close("cancel");
});

$("themeDialog").addEventListener("close", (event) => {
  if (event.currentTarget.returnValue !== "saved") {
    applyRestaurantTheme(savedTheme);
    previewTheme = savedTheme;
  }
});

$("saveTheme").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { settings } = await api.patch(`${base}/settings`, {
      theme: previewTheme,
    });
    savedTheme = applyRestaurantTheme(settings.theme);
    $("themeDialog").close("saved");
    toast("Thème du restaurant enregistré ✓", "ok");
  } catch (err) {
    applyRestaurantTheme(savedTheme);
    previewTheme = savedTheme;
    renderThemeChoices();
    toast(err.message, "bad");
  } finally {
    button.disabled = false;
  }
});

(async function start() {
  applyRestaurantBranding(null);
  enableRipples();
  $("kitchenLink").href = `/kitchen.html?slug=${encodeURIComponent(slug)}`;
  $("tablesLink").href = `/admin/tables.html?slug=${encodeURIComponent(slug)}`;
  try {
    const { restaurants } = await api.get("/restaurants");
    const mine = restaurants.find((r) => r.slug === slug);
    if (!mine) {
      $("products").innerHTML =
        '<div class="empty">Établissement introuvable.</div>';
      return;
    }
    applyRestaurantBranding(mine);
    savedTheme = applyRestaurantTheme(mine.theme);
    canEdit = ["owner", "manager"].includes(mine.role);
    $("addProduct").hidden = $("addCat").hidden = !canEdit;
    $("editLogo").hidden = !canEdit;
    $("editTheme").hidden = !canEdit;
    if (!canEdit) {
      $("notice").hidden = false;
      $("notice").textContent =
        "Lecture seule : seuls le propriétaire et les managers peuvent modifier le menu.";
    }
    await reload();
  } catch (err) {
    if (err.status !== 401) toast(err.message, "bad");
  }
})();
