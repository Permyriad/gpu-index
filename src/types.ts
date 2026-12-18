export type Precision = "fp64" | "fp64_tensor" | "fp32" | "tf32" | "bf16" | "fp16" | "fp8" | "fp6" | "fp4" | "int8";

export interface Prices {
  msrp_usd: number | null;
  new_eur: number | null;
  new_min_eur: number | null;
  new_n: number;
  used_eur: number | null;
  used_min_eur: number | null;
  used_n: number;
  sold_eur: number | null;
  sold_n: number;
  community_new_eur: number | null;
  community_used_eur: number | null;
  cn_eur: number | null;
  cn_n: number;
  street_eur: number | null;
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
  availability: string | null;
  sparsity: boolean | null;
  tflops: Partial<Record<Precision, number | null>>;
  tflops_sparse: Partial<Record<Precision, number | null>>;
  prices: Prices;
  offers?: { used: Offer[]; new: Offer[]; cn?: Offer[] };
}

export interface Offer { eur: number; url: string; title: string }

export interface Dataset {
  updated: string | null;
  soldWindowDays: number | null;
  gpus: Gpu[];
}
