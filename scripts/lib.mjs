// Shared helpers for the data scripts. No dependencies.

export const median = (a) => quantile([...a].sort((x, y) => x - y), 0.5);
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// ECB reference rates (EUR base). Official, free, no key.
export async function loadFx() {
  const xml = await (await fetch("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml")).text();
  const fx = { EUR: 1 };
  for (const m of xml.matchAll(/currency='([A-Z]{3})' rate='([\d.]+)'/g)) fx[m[1]] = Number(m[2]);
  return fx;
}
// value in `currency` -> USD (fx rates are units per 1 EUR, ECB)
export function toUsd(value, currency, fx) {
  const eur = toEur(value, currency, fx);
  return eur != null && fx.USD ? eur * fx.USD : null;
}
export function toEur(value, currency, fx) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const rate = fx[currency || "EUR"];
  return rate ? value / rate : null;
}

// ---- eBay query construction -------------------------------------------------
// Words that, when in a listing title but NOT in the GPU name, mean it's a different
// SKU (Ti/Super/XT...) or not a working card (laptop, parts, cooler, box...).
const VARIANT_WORDS = ["ti", "super", "xt", "xtx", "gre", "d", "laptop", "mobile", "max-q", "nvl", "sxm", "sxm2", "sxm4", "sxm5", "pcie"];
const JUNK = ["defekt", "defect", "defective", "broken", "parts", "for parts", "faulty", "box only", "empty box", "leerkarton", "ovp only",
  "waterblock", "water block", "wasserkühler", "kühler", "cooler only", "heatsink", "backplate", "bracket", "fan", "riser", "cable",
  "mining rig", "lot", "bundle", "notebook", "scatola", "guasta", "dissipatore", "nvlink", "bridge", "ghetto-mod", "lüfter"];

const norm = (s) => ` ${s.toLowerCase().replace(/[^a-z0-9.+-]+/g, " ").trim()} `;

/**
 * Turn a GPU record (+ optional override) into a search spec.
 * override: { q?: string, require?: string[], exclude?: string[], category?: string|false, disabled?: true }
 * Returns null when eBay search is disabled for this GPU.
 */
export function buildQuery(gpu, override = {}, memoryAmbiguous = false) {
  if (override.disabled) return null;
  const name = gpu.name.replace(/^(NVIDIA|AMD|Intel)\s+/i, "");
  const base = name.replace(/\b(GeForce|Radeon|Instinct|Tesla|Data Center GPU)\b/gi, "").replace(/\s+/g, " ").trim();
  const memTok = /^\d+(\.\d+)?gb$/i;
  // Search without the memory size (sellers often omit it) unless the family has several memory variants.
  const q = override.q || (memoryAmbiguous ? base : base.split(" ").filter((t) => !memTok.test(t)).join(" "));
  const nameN = norm(gpu.name);
  // Required: every token containing a digit (model number, and memory size when ambiguous), e.g. "4090", "a100".
  const require = override.require || norm(base).trim().split(" ").filter((t) => /\d/.test(t) && (memoryAmbiguous || !memTok.test(t)));
  const exclude = [...VARIANT_WORDS.filter((w) => !nameN.includes(` ${w} `)), ...JUNK, ...(override.exclude || [])];
  return { q, require, exclude, category: override.category, memoryGb: gpu.memory_gb };
}

export function titleMatches(title, spec) {
  const t = norm(title || "");
  const compact = t.replace(/\s+/g, "");
  if (!spec.require.every((r) => t.includes(` ${r} `) || compact.includes(r.replace(/\s+/g, "")))) return false;
  if (spec.exclude.some((w) => t.includes(` ${w} `))) return false;
  // Stated memory must match the card's (rejects mods, mislabels and scams).
  if (spec.memoryGb) {
    const sizes = [...t.matchAll(/ (\d+) ?gb /g)].map((m) => Number(m[1]));
    if (sizes.length && !sizes.includes(spec.memoryGb)) return false;
  }
  return true;
}
