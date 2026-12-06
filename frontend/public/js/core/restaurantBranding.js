const SAFE_LOGO_URL =
  /^(?:https:\/\/[^\s]+|\/uploads\/[a-f0-9]{32}\.(?:jpg|png|webp))$/i;

export function normalizeRestaurantLogoUrl(value) {
  return typeof value === "string" && SAFE_LOGO_URL.test(value) ? value : "";
}

export function renderPlatformCredit() {
  let footer = document.querySelector("[data-platform-credit]");
  if (!footer) {
    footer = document.createElement("footer");
    footer.className = "platform-credit";
    footer.dataset.platformCredit = "";
    document.body.append(footer);
  }

  const language = document.documentElement.lang.split("-")[0];
  const label =
    language === "fr"
      ? "Propulsé par"
      : language === "ar"
        ? "بدعم من"
        : "Powered by";
  const text = document.createElement("span");
  text.textContent = label;
  const brand = document.createElement("strong");
  brand.textContent = "Reservini";

  footer.replaceChildren(text, brand);
}

export function applyRestaurantBranding(
  restaurant,
  selector = "[data-restaurant-brand]",
) {
  renderPlatformCredit();
  if (
    !restaurant ||
    typeof restaurant.name !== "string" ||
    !restaurant.name.trim()
  ) {
    return;
  }

  const name = restaurant.name.trim();
  const logoUrl = normalizeRestaurantLogoUrl(restaurant.logoUrl);

  for (const element of document.querySelectorAll("[data-restaurant-name]")) {
    element.textContent = name;
  }

  for (const element of document.querySelectorAll(selector)) {
    const mark = document.createElement("span");
    mark.className = "restaurant-brand-mark";
    if (element.classList.contains("checkout-brand")) {
      mark.classList.add("checkout-brand-mark");
    } else if (element.classList.contains("tracking-brand")) {
      mark.classList.add("tracking-brand-mark");
    } else if (element.classList.contains("dashboard-brand")) {
      mark.classList.add("dashboard-brand-mark");
    }
    mark.setAttribute("aria-hidden", "true");

    if (logoUrl) {
      const image = document.createElement("img");
      image.src = logoUrl;
      image.alt = "";
      image.decoding = "async";
      mark.append(image);
    } else {
      mark.textContent = name
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toLocaleUpperCase();
    }

    const label = document.createElement("span");
    label.className = "restaurant-brand-name";
    label.textContent = name;
    element.replaceChildren(mark, label);
    element.setAttribute("aria-label", name);
  }
}
