export type Precision = "fp64" | "fp64_tensor" | "fp32" | "tf32" | "bf16" | "fp16" | "fp8" | "fp6" | "fp4" | "int8";

export interface Prices {
  msrp: number | null;
  new: number | null;
  new_min: number | null;
  new_n: number;
  used: number | null;
  used_min: number | null;
  used_n: number;
  sold: number | null;
  sold_n: number;
  community_used: number | null;
  community_new: number | null;
  sources: string[];
  street: number | null;
}

export interface Gpu {
  slug: string;
  name: string;
  vendor: string;
  family: string | null;
  architecture: string | null;
  process_nm: number | null;
  launch_year: number | null;
  memory_gb: number | null;
  memory_type: string | null;
  bus_width_bits: number | null;
  bandwidth_gbs: number | null;
  form_factor: string | null;
  tdp_w: number | null;
  segment: "consumer" | "workstation" | "datacenter" | "edge" | "mining" | null;
  pcie?: string | null;
  mod?: { method: string; stock_state: string; unlocked_state: string; caveats: string };
  spec_sources?: Record<string, string>;
  spec_notes?: Record<string, string>;
  na?: string[];
  est?: string[];
  ai?: { score: number; decode: number; prefill: number; usableGb: number; noCompute?: boolean; tiers: { model: string; needGb: number; fits: boolean; tps: number }[] } | null;
  card_memory_gb?: number;
  sold_as?: string;
  sold_in?: "board" | "laptop" | "system";
  gpus_per_board?: number;
  availability: string | null;
  sparsity: boolean | null;
  tflops: Partial<Record<Precision, number | null>>;
  tflops_sparse: Partial<Record<Precision, number | null>>;
  prices: Prices;
  offers?: { used: Offer[]; new: Offer[] };
}

export interface Offer { usd: number; url: string; title: string; source: string }

export interface Dataset {
  updated: string | null;
  currency?: string;
  fxDate?: string | null;
  soldWindowDays: number | null;
  gpus: Gpu[];
}
