// Tiny i18n: dictionaries + direction switching. Falls back to French, then to the key.
const DICT = {
  fr: { 'menu.search': 'Rechercher un produit', 'menu.unavailable': 'Indisponible', 'menu.closed': 'Les commandes sont fermées pour le moment', 'cart.title': 'Votre panier', 'cart.total': 'Total', 'cart.checkout': 'Commander', 'opt.add': 'Ajouter au panier', 'opt.required': 'Choix obligatoire', 'nav.menu': 'Menu', 'nav.cart': 'Panier', 'cart.add': 'Ajouter', 'cart.empty': 'Votre panier est vide', 'order.send': 'Envoyer la commande',
    'status.pending': 'En attente', 'status.accepted': 'Acceptée', 'status.preparing': 'En préparation', 'status.ready': 'Prête', 'status.completed': 'Terminée',
    'status.rejected': 'Refusée', 'status.cancelled': 'Annulée', 'common.close': 'Fermer', 'common.confirm': 'Confirmer', 'common.cancel': 'Annuler' },
  ar: { 'menu.search': 'ابحث عن منتج', 'menu.unavailable': 'غير متوفر', 'menu.closed': 'الطلبات مغلقة حاليا', 'cart.title': 'سلتك', 'cart.total': 'المجموع', 'cart.checkout': 'اطلب', 'opt.add': 'أضف إلى السلة', 'opt.required': 'اختيار إجباري', 'nav.menu': 'القائمة', 'nav.cart': 'السلة', 'cart.add': 'أضف', 'cart.empty': 'سلتك فارغة', 'order.send': 'إرسال الطلب',
    'status.pending': 'قيد الانتظار', 'status.accepted': 'تم القبول', 'status.preparing': 'قيد التحضير', 'status.ready': 'جاهز', 'status.completed': 'مكتمل',
    'status.rejected': 'مرفوض', 'status.cancelled': 'ملغى', 'common.close': 'إغلاق', 'common.confirm': 'تأكيد', 'common.cancel': 'إلغاء' },
  en: { 'menu.search': 'Search a product', 'menu.unavailable': 'Unavailable', 'menu.closed': 'Orders are closed right now', 'cart.title': 'Your cart', 'cart.total': 'Total', 'cart.checkout': 'Checkout', 'opt.add': 'Add to cart', 'opt.required': 'Required choice', 'nav.menu': 'Menu', 'nav.cart': 'Cart', 'cart.add': 'Add', 'cart.empty': 'Your cart is empty', 'order.send': 'Place order',
    'status.pending': 'Pending', 'status.accepted': 'Accepted', 'status.preparing': 'Preparing', 'status.ready': 'Ready', 'status.completed': 'Completed',
    'status.rejected': 'Rejected', 'status.cancelled': 'Cancelled', 'common.close': 'Close', 'common.confirm': 'Confirm', 'common.cancel': 'Cancel' },
};
export const LOCALES = Object.freeze(Object.keys(DICT));
let current = 'fr';

export const dirOf = (locale) => (locale === 'ar' ? 'rtl' : 'ltr');
export const getLocale = () => current;
export function t(key, locale = current) {
  return DICT[locale]?.[key] ?? DICT.fr[key] ?? key;
}
export function setLocale(locale, doc = globalThis.document) {
  if (!LOCALES.includes(locale)) return false;
  current = locale;
  if (doc) {
    doc.documentElement.lang = locale;
    doc.documentElement.dir = dirOf(locale);
    doc.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  }
  try { globalThis.localStorage?.setItem('locale', locale); } catch { /* storage may be blocked */ }
  return true;
}
export function initLocale(fallback = 'fr') {
  let saved = null;
  try { saved = globalThis.localStorage?.getItem('locale'); } catch { /* ignore */ }
  setLocale(LOCALES.includes(saved) ? saved : fallback);
}
