// Merge specs + all price sources into one file the site loads: public/data.json
// Runs before every build (npm run build) so Vercel always ships current data.
import { readFile, writeFile } from "node:fs/promises";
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

const out = gpus.map((g) => {
  const e = ebay.gpus[g.slug] || {};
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
    community_used_eur: c.used ? Math.round(median(c.used)) : null,
  };
  // "Best" street price for ratio columns: sold > used ask > community used > new > community new.
  prices.street_eur = prices.sold_eur ?? prices.used_eur ?? prices.community_used_eur ?? prices.new_eur ?? prices.community_new_eur ?? null;
  return { ...g, prices };
});

await writeFile("public/data.json", JSON.stringify({ updated: ebay.date ?? null, soldWindowDays: ebay.soldWindowDays ?? null, gpus: out }));
console.log(`public/data.json: ${out.length} GPUs, ${out.filter((g) => g.prices.street_eur).length} with prices`);
