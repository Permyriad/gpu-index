// AI score: how well a card runs local LLM inference, 0-100.
//
//   score = 100 * (0.8 * decode + 0.2 * prefill)
//
// decode  — weighted credit over reference dense models at ~Q4 (4.8 bits/param ≈ 0.6 bytes/param) plus
//           10% for KV cache / runtime overhead. A model scores 0 if it doesn't fit in usable memory;
//           if it fits, estimated decode speed = 0.6 * bandwidth / model_bytes (memory-bound decode,
//           60% achieved-bandwidth efficiency), and its credit = min(1, tok_s / 25).
// prefill — log-scaled dense FP16/BF16 tensor TFLOPS: 0 at <=5 TFLOPS, 1 at >=400 TFLOPS.
//
// Unified-memory systems (Apple, Strix Halo, GB10) can give the GPU ~75% of RAM by default.

export const AI_MODELS = [
  { name: "8B", params: 8, w: 0.5 },
  { name: "14B", params: 14, w: 0.75 },
  { name: "32B", params: 32, w: 1.5 },
  { name: "70B", params: 70, w: 2 },
  { name: "123B", params: 123, w: 1.5 },
  { name: "405B", params: 405, w: 1 },
];
export const AI_PARAMS = { bytesPerParam: 0.6, overhead: 1.1, bwEff: 0.6, targetTps: 25, decodeW: 0.8, prefillW: 0.2, tfLo: 5, tfHi: 400, unifiedFrac: 0.75 };

const UNIFIED = (g) => g.vendor === "Apple" || /ryzen-ai-max|gb10|dgx-spark|gb300-grace-blackwell-ultra-desktop/.test(g.slug);

export function aiScore(g) {
  const P = AI_PARAMS;
  if (!g.memory_gb || !g.bandwidth_gbs) return null;
  const usable = g.memory_gb * (UNIFIED(g) ? P.unifiedFrac : 1);
  let num = 0, den = 0;
  const tiers = AI_MODELS.map((m) => {
    const need = m.params * P.bytesPerParam * P.overhead; // GB
    const fits = need <= usable;
    // multi-GPU boards (e.g. K80): capacity adds up across GPUs, but a layer-split model decodes at one GPU's bandwidth
    const bw = g.bandwidth_gbs / (g.gpus_per_board || 1);
    const tps = fits ? (P.bwEff * bw) / (m.params * P.bytesPerParam) : 0;
    const credit = fits ? Math.min(1, tps / P.targetTps) : 0;
    num += m.w * credit; den += m.w;
    return { model: m.name, needGb: Math.round(need), fits, tps: Math.round(tps * 10) / 10 };
  });
  const decode = num / den;
  const tf = g.tflops?.fp16 ?? g.tflops?.bf16 ?? null;
  const prefill = tf ? Math.max(0, Math.min(1, Math.log(tf / P.tfLo) / Math.log(P.tfHi / P.tfLo))) : 0;
  const score = 100 * (P.decodeW * decode + P.prefillW * prefill);
  return { score: Math.round(score * 10) / 10, decode: Math.round(decode * 1000) / 1000, prefill: Math.round(prefill * 1000) / 1000, usableGb: Math.round(usable), tiers, noCompute: tf == null };
}
