export interface CategoryVisual {
  badge: string;
  dot: string;
  bar: string;
}

const DEFAULT_VISUAL: CategoryVisual = {
  badge: "bg-lilac text-plum border border-line",
  dot: "bg-plum",
  bar: "bg-plum",
};

const CATEGORY_MAP: Array<[string, CategoryVisual]> = [
  [
    "micropigment",
    {
      badge: "bg-plum/15 text-plum border border-plum/25",
      dot: "bg-plum",
      bar: "bg-plum",
    },
  ],
  [
    "pestañ",
    {
      badge: "bg-lilac text-plum border border-lavender/40",
      dot: "bg-purple-600",
      bar: "bg-purple-500",
    },
  ],
  [
    "limpieza",
    {
      badge: "bg-emerald-50 text-emerald-700 border border-emerald-200",
      dot: "bg-emerald-500",
      bar: "bg-emerald-500",
    },
  ],
  [
    "depilac",
    {
      badge: "bg-rose-50 text-rose-700 border border-rose-200",
      dot: "bg-rose-400",
      bar: "bg-rose-400",
    },
  ],
  [
    "uñas",
    {
      badge: "bg-apricot-soft text-ink border border-apricot",
      dot: "bg-apricot",
      bar: "bg-apricot",
    },
  ],
  [
    "cabello",
    {
      badge: "bg-sky-50 text-sky-700 border border-sky-200",
      dot: "bg-sky-500",
      bar: "bg-sky-500",
    },
  ],
];

export function getCategoryVisual(categoryName: string | null | undefined): CategoryVisual {
  const norm = (categoryName || "").toLowerCase();
  for (const [needle, visual] of CATEGORY_MAP) {
    if (norm.includes(needle)) return visual;
  }
  return DEFAULT_VISUAL;
}
