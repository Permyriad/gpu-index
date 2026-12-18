// Merge specs + all price sources into one file the site loads: public/data.json
// Runs before every build (npm run build) so Vercel always ships current data.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { parseCsv, median } from "./csv.mjs";

const gpus = JSON.parse(await readFile("data/gpus.json", "utf8"));
const msrp = Object.fromEntries((await parseCsv("data/msrp.csv")).map((r) => [r.slug, r]));
let ebay = { gpus: {} };
try { ebay = JSON.parse(await readFile("data/prices/ebay.json", "utf8")); } catch {}

// Community observations: keep the last 90 days, median per slug+condition (EUR).
const fx = JSON.parse(await readFile("data/prices/fx.json", "utf8").catch(() => '{"rates":{"EUR":1}}')).rates;
const cutoff = Date.now() - 90 * 864e5;
const community = {};
for (const r of await parseCsv("data/prices/community.csv")) {
  if (Date.parse(r.date) < cutoff) continue;
  const rate = fx[r.currency];
  if (!rate) continue;
  ((community[r.slug] ??= {})[r.condition] ??= []).push(Number(r.price) / rate);
}

// Open offers: individual live listings with links (data/prices/listings.csv, latest snapshot only).
// Robust summary: drop asks <30% or >300% of the raw median (parts, boxes, fantasy prices).
const offers = {};
let offersDate = null;
for (const r of await parseCsv("data/prices/listings.csv").catch(() => [])) {
  const rate = fx[r.currency];
  if (!rate) continue;
  offersDate = r.date > (offersDate ?? "") ? r.date : offersDate;
  const bucket = /taobao\.com|tmall\.com/.test(r.url) ? "cn" : r.condition;
  ((offers[r.slug] ??= {})[bucket] ??= []).push({ eur: Number(r.price) / rate, url: r.url, title: r.title });
}
function summariseOffers(list, m0) {
  if (!list?.length || !m0) return null;
  const ok = list.filter((x) => x.eur >= m0 * 0.3 && x.eur <= m0 * 3).sort((a, b) => a.eur - b.eur);
  if (!ok.length) return null;
  return {
    n: ok.length,
    median: Math.round(median(ok.map((x) => x.eur))),
    cheapest: ok.slice(0, 3).map((x) => ({ eur: Math.round(x.eur), url: x.url, title: x.title })),
  };
}

const out = gpus.map((g) => {
  // A listing whose title states a different memory size is a different SKU, a mod or a scam.
  const memOk = (x) => {
    const sizes = [...x.title.matchAll(/(\d+)\s*gb/gi)].map((m) => Number(m[1]));
    // Modded cards are sold under their stock memory size (e.g. CMP 170HX "8GB" unlocks to 64GB).
    return !sizes.length || g.memory_gb == null || g.mod != null || sizes.includes(g.memory_gb);
  };
  const o = Object.fromEntries(Object.entries(offers[g.slug] || {}).map(([k, v]) => [k, v.filter(memOk)]));
  // Reference median across new+used, so a lone junk listing can't define a price.
  const ref = median([...(o.used || []), ...(o.new || [])].map((x) => x.eur));
  const ou = summariseOffers(o.used, ref), on = summariseOffers(o.new, ref);
  // China (Taobao/Tmall): own reference median; never mixed into EU used/new medians.
  // Cross-check against EU used median when available: China asks below 20% of it are deposits/fakes.
  const cnList = (o.cn || []).filter((x) => !ou || x.eur >= ou.median * 0.2);
  const oc = summariseOffers(cnList, median(cnList.map((x) => x.eur)));
  const e = { ...(ebay.gpus[g.slug] || {}) };
  // Live listing snapshot fills in until (or alongside) the API feed.
  if (!e.used && ou) e.used = { n: ou.n, median: ou.median, min: ou.cheapest[0].eur };
  if (!e.new && on) e.new = { n: on.n, median: on.median, min: on.cheapest[0].eur };
  const c = community[g.slug] || {};
  const m = msrp[g.slug];
  const prices = {
    msrp_usd: m ? Number(m.msrp_usd) : null,
    new_eur: e.new?.median ?? null,
    new_min_eur: e.new?.min ?? null,
    new_n: e.new?.n ?? 0,
    used_eur: e.used?.median ?? null,
    used_min_eur: e.used?.min ?? null,
    used_n: e.used?.n ?? 0,
    sold_eur: e.sold?.median ?? null,
    sold_n: e.sold?.n ?? 0,
    community_new_eur: c.new ? Math.round(median(c.new)) : null,
    cn_eur: oc?.median ?? null,
    cn_n: oc?.n ?? 0,
    community_used_eur: c.used ? Math.round(median(c.used)) : null,
  };
  // "Best" street price for ratio columns: sold > used ask > community used > new > community new.
  prices.street_eur = prices.sold_eur ?? prices.used_eur ?? prices.community_used_eur ?? prices.new_eur ?? prices.community_new_eur ?? null;
  return { ...g, prices, offers: { used: ou?.cheapest ?? [], new: on?.cheapest ?? [], cn: oc?.cheapest ?? [] } };
});

await mkdir("public", { recursive: true });
await writeFile("public/data.json", JSON.stringify({ updated: ebay.date ?? offersDate ?? null, soldWindowDays: ebay.soldWindowDays ?? null, gpus: out }));
console.log(`public/data.json: ${out.length} GPUs, ${out.filter((g) => g.prices.street_eur).length} with prices`);
