import { COLUMNS, type PriceBasis } from "./columns";

export const FACETS = ["vendor", "segment", "form_factor", "memory_type", "architecture"] as const;
export type Facet = (typeof FACETS)[number];
export const FACET_LABEL: Record<Facet, string> = {
  vendor: "Vendor", segment: "Segment", form_factor: "Form factor", memory_type: "Memory type", architecture: "Architecture",
};
export const RANGE_COLS = ["memory_gb", "bandwidth_gbs", "fp16", "fp8", "tdp_w", "launch_year", "price", "per_gb"] as const;

export type Sort = { id: string; dir: 1 | -1 };
export interface State {
  q: string;
  facets: Partial<Record<Facet, string[]>>;
  ranges: Record<string, [number | null, number | null]>;
  basis: PriceBasis;
  sort: Sort[];
  cols: string[];
  hasPrice: boolean;
  cmp: string[];
  kwh: number;
  hours: number;
  load: number;
}

export const DEFAULT: State = {
  q: "",
  facets: {},
  ranges: {},
  basis: "street",
  sort: [{ id: "memory_gb", dir: -1 }],
  cols: COLUMNS.filter((c) => c.defaultOn).map((c) => c.id),
  hasPrice: false,
  cmp: [],
  kwh: 0.2,
  hours: 24,
  load: 0.6,
};

export const PRESETS: { label: string; hint: string; state: Partial<State> }[] = [
  { label: "Local LLM bang-for-buck", hint: "≥24 GB, priced, ranked by bandwidth per $1k",
    state: { ranges: { memory_gb: [24, null] }, hasPrice: true, sort: [{ id: "bw_per_k", dir: -1 }] } },
  { label: "Best AI per $", hint: "Priced cards ranked by AI score per $1k",
    state: { hasPrice: true, sort: [{ id: "ai_per_k", dir: -1 }] } },
  { label: "Best AI score", hint: "All cards ranked by AI score",
    state: { sort: [{ id: "ai_score", dir: -1 }] } },
  { label: "Cheapest VRAM", hint: "Priced cards ranked by $/GB",
    state: { hasPrice: true, sort: [{ id: "per_gb", dir: 1 }] } },
  { label: "Most FP16 per $", hint: "Priced cards ranked by FP16 TFLOPS per $1k",
    state: { hasPrice: true, sort: [{ id: "fp16_per_k", dir: -1 }] } },
  { label: "Fits in a desktop", hint: "PCIe, ≤450 W, ranked by VRAM",
    state: { facets: { form_factor: ["PCIe"] }, ranges: { tdp_w: [null, 450] }, sort: [{ id: "memory_gb", dir: -1 }, { id: "bandwidth_gbs", dir: -1 }] } },
  { label: "Datacenter flagships", hint: "Datacenter parts by FP8",
    state: { facets: { segment: ["datacenter"] }, sort: [{ id: "fp8", dir: -1 }] } },
];

// ---- URL hash <-> state ------------------------------------------------------
const n = (s: string) => (s === "" ? null : Number(s));
export function toHash(s: State): string {
  const p = new URLSearchParams();
  if (s.q) p.set("q", s.q);
  for (const f of FACETS) if (s.facets[f]?.length) p.set(f, s.facets[f]!.join("|"));
  for (const [k, [lo, hi]] of Object.entries(s.ranges)) if (lo != null || hi != null) p.set(`r_${k}`, `${lo ?? ""}~${hi ?? ""}`);
  if (s.basis !== DEFAULT.basis) p.set("basis", s.basis);
  p.set("sort", s.sort.map((x) => `${x.id}${x.dir < 0 ? "-" : "+"}`).join(","));
  if (s.cols.join() !== DEFAULT.cols.join()) p.set("cols", s.cols.join(","));
  if (s.hasPrice) p.set("priced", "1");
  if (s.cmp.length) p.set("cmp", s.cmp.join(","));
  if (s.kwh !== DEFAULT.kwh) p.set("kwh", String(s.kwh));
  if (s.hours !== DEFAULT.hours) p.set("hrs", String(s.hours));
  if (s.load !== DEFAULT.load) p.set("load", String(s.load));
  return p.toString();
}
export function fromHash(h: string): State {
  const p = new URLSearchParams(h.replace(/^#/, ""));
  const s: State = structuredClone(DEFAULT);
  s.q = p.get("q") ?? "";
  for (const f of FACETS) if (p.get(f)) s.facets[f] = p.get(f)!.split("|");
  for (const [k, v] of p) if (k.startsWith("r_")) { const [lo, hi] = v.split("~"); s.ranges[k.slice(2)] = [n(lo), n(hi)]; }
  const b = p.get("basis"); if (b) s.basis = b as PriceBasis;
  const so = p.get("sort"); if (so) s.sort = so.split(",").filter(Boolean).map((x) => ({ id: x.slice(0, -1), dir: x.endsWith("-") ? -1 : 1 }));
  const c = p.get("cols"); if (c) s.cols = c.split(",").filter((id) => COLUMNS.some((col) => col.id === id));
  s.hasPrice = p.get("priced") === "1";
  const cmp = p.get("cmp"); if (cmp) s.cmp = cmp.split(",");
  const num = (k: string, d: number) => { const v = Number(p.get(k)); return p.get(k) != null && isFinite(v) ? v : d; };
  s.kwh = num("kwh", DEFAULT.kwh); s.hours = num("hrs", DEFAULT.hours); s.load = num("load", DEFAULT.load);
  return s;
}
