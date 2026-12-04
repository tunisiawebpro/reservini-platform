// Tiny i18n: dictionaries + direction switching. Falls back to French, then to the key.
const DICT = {
  fr: {
    "common.skip": "Passer au menu",
    "common.close": "Fermer",
    "common.confirm": "Confirmer",
    "common.cancel": "Annuler",
    "menu.search": "Rechercher dans la carte",
    "menu.searchLabel": "Rechercher dans la carte",
    "menu.welcome": "BIENVENUE",
    "menu.venue": "Restaurant",
    "menu.loadingVenue": "Chargement…",
    "menu.loading": "Préparation du menu",
    "menu.eyebrow": "À DÉCOUVRIR",
    "menu.title": "La carte",
    "menu.subtitle": "Parcourez la carte et choisissez ce qui vous fait envie.",
    "menu.items": "plats",
    "menu.item": "plat",
    "menu.category": "plats",
    "menu.categories": "Catégories du menu",
    "menu.language": "Choisir la langue",
    "menu.noResults": "Aucun résultat",
    "menu.noResultsDescription":
      "Essayez un autre nom de plat ou un autre ingrédient.",
    "menu.emptyMenu": "Le menu arrive bientôt",
    "menu.emptyMenuDescription": "Aucun plat n’est disponible pour le moment.",
    "menu.chooseOptions": "Choisir les options",
    "menu.unavailable": "Indisponible",
    "menu.closedBadge": "Commandes fermées",
    "menu.closed": "Les commandes sont fermées pour le moment",
    "menu.openNow": "Commandes ouvertes",
    "menu.dineInDisabled":
      "Les commandes sur place ne sont pas disponibles pour le moment.",
    "menu.dineInDisabledBadge": "Sur place indisponible",
    "menu.scanTable":
      "Pour commander, scannez le QR code ou approchez votre téléphone de la puce NFC de votre table.",
    "menu.scanToOrder": "Scannez la table pour commander",
    "menu.invalidTable":
      "Lien de table non valide. Scannez le QR/NFC posé sur votre table.",
    "menu.tableCheckError":
      "Impossible de vérifier le lien de la table. Vérifiez votre connexion puis réessayez.",
    "menu.tableVerified":
      "Table {table} reconnue · commande à consommer sur place.",
    "menu.missingTitle": "Restaurant introuvable",
    "menu.missingDescription":
      "Vérifiez le lien ou scannez à nouveau le QR code.",
    "menu.loadError": "Le menu ne peut pas être chargé pour le moment.",
    "menu.retry": "Réessayer",
    "menu.home": "Retour à l’accueil",
    "menu.optionTitle": "Personnalisez votre commande",
    "menu.addChoice": "Ajouter les choix",
    "venue.restaurant": "Restaurant",
    "venue.cafe": "Café",
    "venue.lounge": "Lounge",
    "venue.snack": "Snack",
    "venue.bakery": "Boulangerie",
    "venue.other": "",
    "cart.title": "Votre panier",
    "cart.summary": "RÉCAPITULATIF",
    "cart.total": "Total",
    "cart.checkout": "Commander",
    "cart.checkoutNote": "Vérifiez votre commande avant de la confirmer.",
    "cart.open": "Ouvrir le panier",
    "cart.close": "Fermer le panier",
    "cart.increase": "Augmenter la quantité de",
    "cart.decrease": "Diminuer la quantité de",
    "cart.remove": "Retirer du panier",
    "opt.add": "Ajouter au panier",
    "opt.required": "Choix obligatoire",
    "nav.menu": "Menu",
    "nav.cart": "Panier",
    "cart.add": "Ajouter au panier",
    "cart.empty": "Votre panier est vide",
    "order.send": "Envoyer la commande",
    "status.pending": "En attente",
    "status.accepted": "Acceptée",
    "status.preparing": "En préparation",
    "status.ready": "Prête",
    "status.completed": "Terminée",
    "status.rejected": "Refusée",
    "status.cancelled": "Annulée",
  },
  ar: {
    "common.skip": "انتقل إلى القائمة",
    "common.close": "إغلاق",
    "common.confirm": "تأكيد",
    "common.cancel": "إلغاء",
    "menu.search": "ابحث عن طبق أو مكوّن",
    "menu.searchLabel": "ابحث في القائمة",
    "menu.welcome": "أهلاً وسهلاً",
    "menu.venue": "المطعم",
    "menu.loadingVenue": "جارٍ التحميل…",
    "menu.loading": "جارٍ تحضير القائمة",
    "menu.eyebrow": "مُحضّر بعناية",
    "menu.title": "قائمتنا",
    "menu.subtitle": "اكتشف نكهات المطعم.",
    "menu.item": "طبق",
    "menu.items": "أطباق",
    "menu.category": "أطباق",
    "menu.categories": "أقسام القائمة",
    "menu.language": "اختر اللغة",
    "menu.noResults": "لا توجد نتائج",
    "menu.noResultsDescription": "جرّب اسم طبق أو مكوّناً آخر.",
    "menu.emptyMenu": "القائمة قريباً",
    "menu.emptyMenuDescription": "لا توجد أطباق متاحة حالياً.",
    "menu.chooseOptions": "اختر الإضافات",
    "menu.unavailable": "غير متوفر",
    "menu.closedBadge": "الطلبات مغلقة",
    "menu.closed": "الطلبات مغلقة حاليا",
    "menu.openNow": "الطلبات مفتوحة",
    "menu.dineInDisabled": "الطلبات داخل المطعم غير متاحة حالياً.",
    "menu.dineInDisabledBadge": "الطلب داخل المطعم غير متاح",
    "menu.scanTable":
      "للطلب، امسح رمز QR أو قرّب هاتفك من شريحة NFC الموجودة على طاولتك.",
    "menu.scanToOrder": "امسح رمز الطاولة للطلب",
    "menu.invalidTable":
      "رابط الطاولة غير صالح. امسح رمز QR أو NFC الموجود على طاولتك.",
    "menu.tableCheckError":
      "تعذّر التحقق من رابط الطاولة. تحقق من اتصالك ثم أعد المحاولة.",
    "menu.tableVerified": "تم التحقق من الطاولة {table} · الطلب داخل المطعم.",
    "menu.missingTitle": "المطعم غير موجود",
    "menu.missingDescription": "تحقق من الرابط أو امسح رمز QR مجدداً.",
    "menu.loadError": "تعذّر تحميل القائمة حالياً.",
    "menu.retry": "أعد المحاولة",
    "menu.home": "العودة إلى الرئيسية",
    "menu.optionTitle": "خصّص طلبك",
    "menu.addChoice": "أضف الخيارات",
    "venue.restaurant": "مطعم",
    "venue.cafe": "مقهى",
    "venue.lounge": "استراحة",
    "venue.snack": "وجبات سريعة",
    "venue.bakery": "مخبزة",
    "venue.other": "",
    "cart.title": "سلتك",
    "cart.summary": "ملخص الطلب",
    "cart.total": "المجموع",
    "cart.checkout": "اطلب الآن",
    "cart.checkoutNote": "راجع طلبك قبل التأكيد.",
    "cart.open": "افتح السلة",
    "cart.close": "أغلق السلة",
    "cart.increase": "زد كمية",
    "cart.decrease": "أنقص كمية",
    "cart.remove": "احذف من السلة",
    "opt.add": "أضف إلى السلة",
    "opt.required": "اختيار إجباري",
    "nav.menu": "القائمة",
    "nav.cart": "السلة",
    "cart.add": "أضف إلى السلة",
    "cart.empty": "سلتك فارغة",
    "order.send": "إرسال الطلب",
    "status.pending": "قيد الانتظار",
    "status.accepted": "تم القبول",
    "status.preparing": "قيد التحضير",
    "status.ready": "جاهز",
    "status.completed": "مكتمل",
    "status.rejected": "مرفوض",
    "status.cancelled": "ملغى",
  },
  en: {
    "common.skip": "Skip to menu",
    "common.close": "Close",
    "common.confirm": "Confirm",
    "common.cancel": "Cancel",
    "menu.search": "Search dishes or ingredients",
    "menu.searchLabel": "Search the menu",
    "menu.welcome": "WELCOME",
    "menu.venue": "Restaurant",
    "menu.loadingVenue": "Loading…",
    "menu.loading": "Preparing the menu",
    "menu.eyebrow": "MADE WITH CARE",
    "menu.title": "Our menu",
    "menu.subtitle": "Discover the flavors of the house.",
    "menu.item": "dish",
    "menu.items": "dishes",
    "menu.category": "dishes",
    "menu.categories": "Menu categories",
    "menu.language": "Choose language",
    "menu.noResults": "No results found",
    "menu.noResultsDescription": "Try another dish name or ingredient.",
    "menu.emptyMenu": "The menu is coming soon",
    "menu.emptyMenuDescription": "There are no dishes available right now.",
    "menu.chooseOptions": "Choose options",
    "menu.unavailable": "Unavailable",
    "menu.closedBadge": "Orders closed",
    "menu.closed": "Orders are closed right now",
    "menu.openNow": "Ordering is open",
    "menu.dineInDisabled": "Dine-in orders are not available right now.",
    "menu.dineInDisabledBadge": "Dine-in unavailable",
    "menu.scanTable":
      "To order, scan the QR code or tap your phone on the NFC tag at your table.",
    "menu.scanToOrder": "Scan your table to order",
    "menu.invalidTable":
      "Invalid table link. Scan the QR/NFC tag at your table.",
    "menu.tableCheckError":
      "Could not verify the table link. Check your connection and try again.",
    "menu.tableVerified": "Table {table} verified · dine-in ordering.",
    "menu.missingTitle": "Restaurant not found",
    "menu.missingDescription": "Check the link or scan the QR code again.",
    "menu.loadError": "The menu could not be loaded right now.",
    "menu.retry": "Try again",
    "menu.home": "Back to home",
    "menu.optionTitle": "Customize your order",
    "menu.addChoice": "Add choices",
    "venue.restaurant": "Restaurant",
    "venue.cafe": "Café",
    "venue.lounge": "Lounge",
    "venue.snack": "Snack bar",
    "venue.bakery": "Bakery",
    "venue.other": "",
    "cart.title": "Your cart",
    "cart.summary": "ORDER SUMMARY",
    "cart.total": "Total",
    "cart.checkout": "Continue to checkout",
    "cart.checkoutNote": "Review your order before confirming.",
    "cart.open": "Open cart",
    "cart.close": "Close cart",
    "cart.increase": "Increase quantity of",
    "cart.decrease": "Decrease quantity of",
    "cart.remove": "Remove from cart",
    "opt.add": "Add to cart",
    "opt.required": "Required choice",
    "nav.menu": "Menu",
    "nav.cart": "Cart",
    "cart.add": "Add to cart",
    "cart.empty": "Your cart is empty",
    "order.send": "Place order",
    "status.pending": "Pending",
    "status.accepted": "Accepted",
    "status.preparing": "Preparing",
    "status.ready": "Ready",
    "status.completed": "Completed",
    "status.rejected": "Rejected",
    "status.cancelled": "Cancelled",
  },
};
export const LOCALES = Object.freeze(Object.keys(DICT));
let current = "fr";

export const dirOf = (locale) => (locale === "ar" ? "rtl" : "ltr");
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
    doc.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
  }
  try {
    globalThis.localStorage?.setItem("locale", locale);
  } catch {
    /* storage may be blocked */
  }
  return true;
}
export function initLocale(fallback = "fr") {
  let saved = null;
  try {
    saved = globalThis.localStorage?.getItem("locale");
  } catch {
    /* ignore */
  }
  setLocale(LOCALES.includes(saved) ? saved : fallback);
}
