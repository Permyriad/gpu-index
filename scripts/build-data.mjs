// Merge specs + all price sources into one file the site loads: public/data.json
// Runs before every build (npm run build) so Vercel always ships current data.
//
// All prices are reported in USD, converted at ECB reference rates (data/prices/fx.json, EUR base).
// Prices are taken as listed: no VAT, shipping or import adjustments, and no regional split.
// This is a database of what cards sell for, not a shopping guide for one country.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { aiScore } from "./ai-score.mjs";
import { parseCsv, median } from "./csv.mjs";

const gpus = JSON.parse(await readFile("data/gpus.json", "utf8"));
const msrp = Object.fromEntries((await parseCsv("data/msrp.csv")).map((r) => [r.slug, r]));
let ebay = { gpus: {} };
try { ebay = JSON.parse(await readFile("data/prices/ebay.json", "utf8")); } catch {}

const fxFile = JSON.parse(await readFile("data/prices/fx.json", "utf8").catch(() => '{"rates":{"EUR":1}}'));
const fx = fxFile.rates;
// value in `cur` -> USD (rates are units of currency per 1 EUR)
const toUsd = (v, cur) => (fx[cur] && fx.USD ? (Number(v) / fx[cur]) * fx.USD : null);

// Community observations: last 90 days.
const cutoff = Date.now() - 90 * 864e5;
const community = {};
for (const r of await parseCsv("data/prices/community.csv")) {
  if (Date.parse(r.date) < cutoff) continue;
  const usd = toUsd(r.price, r.currency);
  if (usd) ((community[r.slug] ??= {})[r.condition] ??= []).push(usd);
}

// Open offers: individual live listings with links (data/prices/listings.csv).
const offers = {};
let offersDate = null;
for (const r of await parseCsv("data/prices/listings.csv").catch(() => [])) {
  const usd = toUsd(r.price, r.currency);
  if (!usd) continue;
  offersDate = r.date > (offersDate ?? "") ? r.date : offersDate;
  ((offers[r.slug] ??= {})[r.condition] ??= []).push({ usd, url: r.url, title: r.title, source: r.source });
}

// Robust summary: drop asks <30% or >300% of the reference median (parts, deposits, fantasy prices).
function summarise(list, ref) {
  if (!list?.length || !ref) return null;
  const ok = list.filter((x) => x.usd >= ref * 0.3 && x.usd <= ref * 3).sort((a, b) => a.usd - b.usd);
  if (!ok.length) return null;
  return {
    n: ok.length,
    median: Math.round(median(ok.map((x) => x.usd))),
    sources: [...new Set(ok.map((x) => x.source))].sort(),
    cheapest: ok.slice(0, 3).map((x) => ({ usd: Math.round(x.usd), url: x.url, title: x.title, source: x.source })),
  };
}

const out = gpus.map((g) => {
  // A listing whose title states a different memory size is a different SKU, a mod or a scam.
  // Modded cards are sold under their stock memory size (CMP 170HX "8GB" unlocks to 64GB), so they're exempt.
  const memOk = (x) => {
    const sizes = [...x.title.matchAll(/(?<![a-z0-9])(\d+)\s*(?:gb|g)(?![a-z0-9])/gi)].map((m) => Number(m[1]));
    return !sizes.length || g.memory_gb == null || g.mod != null || sizes.includes(g.memory_gb) || (g.card_memory_gb != null && sizes.includes(g.card_memory_gb)) || g.sold_in === "laptop";
  };
  const o = Object.fromEntries(Object.entries(offers[g.slug] || {}).map(([k, v]) => [k, v.filter(memOk)]));
  // Reference median across new+used, so a lone junk listing can't define a price.
  const ref = median([...(o.used || []), ...(o.new || [])].map((x) => x.usd));
  const ou = summarise(o.used, ref), on = summarise(o.new, ref);
  const e = ebay.gpus[g.slug] || {}; // API feed (USD) when available
  const used = e.used ?? (ou && { n: ou.n, median: ou.median, min: ou.cheapest[0].usd });
  const nw = e.new ?? (on && { n: on.n, median: on.median, min: on.cheapest[0].usd });
  const c = community[g.slug] || {};
  const m = msrp[g.slug];
  const prices = {
    msrp: m ? Number(m.msrp_usd) : null,
    new: nw?.median ?? null,
    new_min: nw?.min ?? null,
    new_n: nw?.n ?? 0,
    used: used?.median ?? null,
    used_min: used?.min ?? null,
    used_n: used?.n ?? 0,
    sold: e.sold?.median ?? null,
    sold_n: e.sold?.n ?? 0,
    community_used: c.used ? Math.round(median(c.used)) : null,
    community_new: c.new ? Math.round(median(c.new)) : null,
    sources: [...new Set([...(ou?.sources ?? []), ...(on?.sources ?? [])])],
  };
  // "Best" street price for ratio columns: sold > used ask > community used > new > community new.
  prices.street = prices.sold ?? prices.used ?? prices.community_used ?? prices.new ?? prices.community_new ?? null;
  return { ...g, prices, offers: { used: ou?.cheapest ?? [], new: on?.cheapest ?? [] }, ai: aiScore(g) };
});

await mkdir("public", { recursive: true });
await writeFile("public/data.json", JSON.stringify({ updated: ebay.date ?? offersDate ?? null, currency: "USD", fxDate: fxFile.date ?? null, soldWindowDays: ebay.soldWindowDays ?? null, gpus: out }));
console.log(`public/data.json: ${out.length} GPUs, ${out.filter((g) => g.prices.street).length} with prices`);
