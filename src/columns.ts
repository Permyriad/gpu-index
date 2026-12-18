import type { Gpu, Precision } from "./types";

export type PriceBasis = "street" | "sold" | "used" | "new" | "msrp";
export const PRICE_BASES: { id: PriceBasis; label: string; hint: string }[] = [
  { id: "street", label: "Best available", hint: "Sold median → used ask → community used → new → community new" },
  { id: "sold", label: "eBay sold (90d)", hint: "Median of completed eBay sales, used condition" },
  { id: "used", label: "eBay used ask", hint: "Median asking price of active used listings" },
  { id: "new", label: "New (eBay EU+)", hint: "Median asking price of active new-condition listings" },
  { id: "msrp", label: "MSRP (USD)", hint: "Launch list price" },
];

export function price(g: Gpu, basis: PriceBasis): number | null {
  const p = g.prices;
  switch (basis) {
    case "street": return p.street_eur;
    case "sold": return p.sold_eur;
    case "used": return p.used_eur ?? p.community_used_eur;
    case "new": return p.new_eur ?? p.community_new_eur;
    case "msrp": return p.msrp_usd;
  }
}
export const currency = (b: PriceBasis) => (b === "msrp" ? "$" : "€");

export interface Column {
  id: string;
  label: string;
  group: "Identity" | "Memory" | "Compute" | "Power" | "Price" | "Value";
  numeric?: boolean;
  get: (g: Gpu, basis: PriceBasis) => number | string | null;
  fmt?: (v: number, basis: PriceBasis) => string;
  title?: string;
  defaultOn?: boolean;
}

const int = (v: number) => Math.round(v).toLocaleString("en-US");
const dec = (d: number) => (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: v < 10 ? Math.min(d, 1) : 0 });
const money = (v: number, b: PriceBasis) => currency(b) + int(v);
const tf = (k: Precision) => (g: Gpu) => g.tflops?.[k] ?? null;

const per = (num: number | null, den: number | null, scale = 1) => (num != null && den != null && den > 0 ? (num / den) * scale : null);

export const COLUMNS: Column[] = [
  { id: "name", label: "GPU", group: "Identity", get: (g) => g.name, defaultOn: true },
  { id: "vendor", label: "Vendor", group: "Identity", get: (g) => g.vendor },
  { id: "segment", label: "Segment", group: "Identity", get: (g) => g.segment, defaultOn: true },
  { id: "architecture", label: "Arch", group: "Identity", get: (g) => g.architecture, defaultOn: true },
  { id: "form_factor", label: "Form", group: "Identity", get: (g) => g.form_factor, defaultOn: true },
  { id: "launch_year", label: "Year", group: "Identity", numeric: true, get: (g) => g.launch_year, fmt: String, defaultOn: true },
  { id: "pcie", label: "PCIe link", group: "Identity", get: (g) => g.pcie ?? null, title: "Host link; mining cards are often fused to Gen1 x1/x4" },
  { id: "process_nm", label: "Node", group: "Identity", numeric: true, get: (g) => g.process_nm, fmt: (v) => `${v}nm` },

  { id: "memory_gb", label: "VRAM", group: "Memory", numeric: true, get: (g) => g.memory_gb, fmt: (v) => `${dec(0)(v)} GB`, defaultOn: true },
  { id: "memory_type", label: "Mem type", group: "Memory", get: (g) => g.memory_type },
  { id: "bandwidth_gbs", label: "Bandwidth", group: "Memory", numeric: true, get: (g) => g.bandwidth_gbs, fmt: (v) => `${int(v)} GB/s`, defaultOn: true },
  { id: "bus_width_bits", label: "Bus", group: "Memory", numeric: true, get: (g) => g.bus_width_bits, fmt: (v) => `${v}-bit` },

  { id: "fp64", label: "FP64", group: "Compute", numeric: true, get: tf("fp64"), fmt: dec(1), title: "Dense TFLOPS" },
  { id: "fp32", label: "FP32", group: "Compute", numeric: true, get: tf("fp32"), fmt: dec(1), title: "Dense TFLOPS", defaultOn: true },
  { id: "tf32", label: "TF32", group: "Compute", numeric: true, get: tf("tf32"), fmt: dec(0), title: "Dense TFLOPS" },
  { id: "bf16", label: "BF16", group: "Compute", numeric: true, get: tf("bf16"), fmt: dec(0), title: "Dense TFLOPS" },
  { id: "fp16", label: "FP16", group: "Compute", numeric: true, get: tf("fp16"), fmt: dec(0), title: "Dense TFLOPS (tensor where available)", defaultOn: true },
  { id: "fp8", label: "FP8", group: "Compute", numeric: true, get: tf("fp8"), fmt: dec(0), title: "Dense TFLOPS", defaultOn: true },
  { id: "fp4", label: "FP4", group: "Compute", numeric: true, get: tf("fp4"), fmt: dec(0), title: "Dense TFLOPS" },
  { id: "int8", label: "INT8", group: "Compute", numeric: true, get: tf("int8"), fmt: dec(0), title: "Dense TOPS" },

  { id: "tdp_w", label: "TDP", group: "Power", numeric: true, get: (g) => g.tdp_w, fmt: (v) => `${int(v)} W`, defaultOn: true },
  { id: "fp16_per_w", label: "FP16/W", group: "Power", numeric: true, get: (g) => per(g.tflops?.fp16 ?? null, g.tdp_w), fmt: dec(2), title: "Dense FP16 TFLOPS per watt of TDP" },

  { id: "price", label: "Price", group: "Price", numeric: true, get: (g, b) => price(g, b), fmt: money, defaultOn: true },
  { id: "sold_n", label: "# sold", group: "Price", numeric: true, get: (g) => g.prices.sold_n || null, fmt: int, title: "Sales in the eBay sold window" },
  { id: "used_n", label: "# used", group: "Price", numeric: true, get: (g) => g.prices.used_n || null, fmt: int, title: "Active used listings sampled" },
  { id: "used_min", label: "Used min", group: "Price", numeric: true, get: (g) => g.prices.used_min_eur, fmt: (v) => `€${int(v)}` },
  { id: "cheapest_used", label: "Cheapest used", group: "Price", numeric: true, get: (g) => g.offers?.used?.[0]?.eur ?? null, fmt: (v) => `€${int(v)}`, title: "Cheapest live used offer (links to the listing)", defaultOn: true },
  { id: "cheapest_new", label: "Cheapest new", group: "Price", numeric: true, get: (g) => g.offers?.new?.[0]?.eur ?? null, fmt: (v) => `€${int(v)}`, title: "Cheapest live new offer (links to the listing)" },
  { id: "cheapest_cn", label: "Cheapest China", group: "Price", numeric: true, get: (g) => g.offers?.cn?.[0]?.eur ?? null, fmt: (v) => `€${int(v)}`, title: "Cheapest Taobao/Tmall offer in EUR (ECB rate). Excludes shipping, forwarding agent and import VAT/duty.", defaultOn: true },
  { id: "cn_median", label: "China median", group: "Price", numeric: true, get: (g) => g.prices.cn_eur, fmt: (v) => `€${int(v)}`, title: "Median Taobao/Tmall ask in EUR. Excludes shipping, forwarding and import VAT/duty." },
  { id: "msrp", label: "MSRP", group: "Price", numeric: true, get: (g) => g.prices.msrp_usd, fmt: (v) => `$${int(v)}` },

  { id: "per_gb", label: "Price/GB", group: "Value", numeric: true, get: (g, b) => per(price(g, b), g.memory_gb), fmt: (v, b) => currency(b) + dec(1)(v), title: "Price per GB of VRAM (lower is better)", defaultOn: true },
  { id: "fp16_per_k", label: "FP16/1k", group: "Value", numeric: true, get: (g, b) => per(g.tflops?.fp16 ?? null, price(g, b), 1000), fmt: dec(1), title: "Dense FP16 TFLOPS per 1,000 of currency", defaultOn: true },
  { id: "bw_per_k", label: "GB/s per 1k", group: "Value", numeric: true, get: (g, b) => per(g.bandwidth_gbs, price(g, b), 1000), fmt: int, title: "Memory bandwidth per 1,000 of currency: the usual LLM-decode bottleneck", defaultOn: true },
];

export const COL = Object.fromEntries(COLUMNS.map((c) => [c.id, c]));
