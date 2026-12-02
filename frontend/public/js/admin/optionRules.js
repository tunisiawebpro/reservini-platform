// How the admin form maps to the min/max rules stored on an option group.
export const MODES = [
  { value: "single_required", label: "Choix unique, obligatoire (ex. taille)" },
  { value: "single_optional", label: "Choix unique, optionnel" },
  { value: "multi", label: "Choix multiple, optionnel (ex. suppléments)" },
];

export function rulesFromMode(mode, max) {
  if (mode === "single_required") return { minSelect: 1, maxSelect: 1 };
  if (mode === "single_optional") return { minSelect: 0, maxSelect: 1 };
  if (mode === "multi") {
    const n = Number(max);
    if (!Number.isInteger(n) || n < 2 || n > 50)
      throw new Error("Le nombre maximum de choix doit être entre 2 et 50.");
    return { minSelect: 0, maxSelect: n };
  }
  throw new Error("Choisissez un type de choix.");
}

export function modeOf(group) {
  if (group.maxSelect > 1) return "multi";
  return group.minSelect >= 1 ? "single_required" : "single_optional";
}

export function ruleText(group) {
  if (group.maxSelect === 1)
    return group.minSelect >= 1
      ? "Choix unique, obligatoire"
      : "Choix unique, optionnel";
  return `Jusqu’à ${group.maxSelect} choix${group.minSelect ? `, minimum ${group.minSelect}` : ""}`;
}
