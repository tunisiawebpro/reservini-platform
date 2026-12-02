import { initLocale, setLocale } from "/js/core/i18n.js";
import {
  reveal,
  countUp,
  enableRipples,
  toast,
  confirmDialog,
} from "/js/core/motion.js";
initLocale();
enableRipples();
reveal();
document.querySelectorAll("[data-count]").forEach((el) =>
  countUp(el, Number(el.dataset.count), {
    decimals: Number(el.dataset.dec ?? 0),
  }),
);
document
  .querySelectorAll("[data-lang]")
  .forEach((b) => b.addEventListener("click", () => setLocale(b.dataset.lang)));
document
  .getElementById("demo-toast")
  .addEventListener("click", () => toast("Commande envoyée ✓", "ok"));
document.getElementById("demo-dialog").addEventListener("click", async () =>
  toast(
    (await confirmDialog({
      title: "Annuler la commande ?",
      message: "Cette action est définitive.",
      danger: true,
    }))
      ? "Confirmé"
      : "Annulé",
  ),
);
document.getElementById("demo-load").addEventListener("click", (e) => {
  e.currentTarget.classList.add("is-loading");
  setTimeout(() => e.currentTarget.classList.remove("is-loading"), 1600);
});
