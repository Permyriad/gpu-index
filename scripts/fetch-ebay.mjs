// Weekly eBay price snapshot.
//
// Active listings: Browse API (open to every developer account).
// Sold listings:   Marketplace Insights API (restricted; eBay grants it on application).
//                  Skipped automatically when the token lacks that scope.
//
// Env: EBAY_CLIENT_ID, EBAY_CLIENT_SECRET
// Output: data/prices/ebay.json (latest snapshot) and appends to data/prices/history.csv
import { readFile, writeFile, appendFile, access } from "node:fs/promises";
import { median, quantile, toUsd, loadFx, buildQuery, titleMatches } from "./lib.mjs";

const API = "https://api.ebay.com";
const MARKETPLACES = (process.env.EBAY_MARKETPLACES || "EBAY_DE,EBAY_IT,EBAY_FR,EBAY_GB,EBAY_US").split(",");
const CATEGORY_GPU = "27386"; // Computers/Tablets > Components > Graphics/Video Cards
const CONDITIONS = { new: "1000", used: "3000|2010|2020|2030|2500" }; // new / used + refurbished grades
const SCOPE_BASE = "https://api.ebay.com/oauth/api_scope";
const SCOPE_SOLD = "https://api.ebay.com/oauth/api_scope/buy.marketplace.insights";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function token(scope) {
  const id = process.env.EBAY_CLIENT_ID, secret = process.env.EBAY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("EBAY_CLIENT_ID / EBAY_CLIENT_SECRET not set");
  const r = await fetch(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope }),
  });
  if (!r.ok) return null;
  return (await r.json()).access_token;
}

async function get(url, tok, marketplace) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${tok}`, "X-EBAY-C-MARKETPLACE-ID": marketplace } });
    if (r.status === 429) { await sleep(5000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  }
  throw new Error(`rate limited: ${url}`);
}

function summarise(usdPrices) {
  // Drop parts/boxes/scams below 30% and silly listings above 300% of the raw median.
  const m0 = median(usdPrices);
  const p = usdPrices.filter((x) => x >= m0 * 0.3 && x <= m0 * 3).sort((a, b) => a - b);
  if (!p.length) return null;
  return { n: p.length, min: round(p[0]), p25: round(quantile(p, 0.25)), median: round(median(p)), p75: round(quantile(p, 0.75)) };
}
const round = (x) => Math.round(x);

async function activeFor(gpu, q, tok, fx) {
  const out = {};
  for (const [cond, ids] of Object.entries(CONDITIONS)) {
    const prices = [];
    for (const mp of MARKETPLACES) {
      const params = new URLSearchParams({
        q: q.q, limit: "200",
        filter: `conditionIds:{${ids}},buyingOptions:{FIXED_PRICE|BEST_OFFER}`,
      });
      if (q.category !== false) params.set("category_ids", q.category || CATEGORY_GPU);
      try {
        const j = await get(`${API}/buy/browse/v1/item_summary/search?${params}`, tok, mp);
        for (const it of j.itemSummaries || []) {
          if (!titleMatches(it.title, q)) continue;
          const usd = toUsd(Number(it.price?.value), it.price?.currency, fx);
          if (!usd) continue;
          prices.push(usd);
          const url = (it.itemWebUrl || "").split("?")[0];
          if (/^https:\/\/www\.ebay\.[a-z.]+\/itm\/\d+$/.test(url))
            listings.push([date, gpu.slug, cond, usd.toFixed(2), "USD", it.seller?.sellerAccountType === "BUSINESS" ? "shop" : "private", mp, url, `"${it.title.replace(/[",\n]/g, " ").slice(0, 140)}"`].join(","));
        }
      } catch (e) { console.warn(`[active ${cond} ${mp}] ${gpu.slug}: ${e.message}`); }
      await sleep(250);
    }
    const s = summarise(prices);
    if (s) out[cond] = s;
  }
  return out;
}

async function soldFor(gpu, q, tok, fx) {
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const prices = [];
  for (const mp of MARKETPLACES) {
    const params = new URLSearchParams({
      q: q.q, limit: "200",
      filter: `lastSoldDate:[${since}..],conditionIds:{${CONDITIONS.used}}`,
    });
    if (q.category !== false) params.set("category_ids", q.category || CATEGORY_GPU);
    try {
      const j = await get(`${API}/buy/marketplace_insights/v1_beta/item_sales/search?${params}`, tok, mp);
      for (const it of j.itemSales || []) {
        if (!titleMatches(it.title, q)) continue;
        const usd = toUsd(Number(it.lastSoldPrice?.value), it.lastSoldPrice?.currency, fx);
        if (usd) prices.push(usd);
      }
    } catch (e) { console.warn(`[sold ${mp}] ${gpu.slug}: ${e.message}`); }
    await sleep(250);
  }
  return summarise(prices);
}

const gpus = JSON.parse(await readFile("data/gpus.json", "utf8"));
const overrides = JSON.parse(await readFile("data/search-overrides.json", "utf8"));
const fx = await loadFx();
const tokActive = await token(SCOPE_BASE);
if (!tokActive) throw new Error("eBay OAuth failed: check credentials");
const tokSold = await token(`${SCOPE_BASE} ${SCOPE_SOLD}`);
console.log(`sold-price access: ${tokSold ? "yes" : "no (apply for Marketplace Insights)"}`);

// Families sold in several memory sizes (RTX 3060 8/12GB, 4060 Ti 8/16GB…) must match memory in the title.
const memsByFamily = {};
for (const g of gpus) (memsByFamily[g.family ?? g.name] ??= new Set()).add(g.memory_gb);
const ambiguous = (g) => (memsByFamily[g.family ?? g.name]?.size ?? 1) > 1;

const only = process.env.ONLY?.split(",");
const date = new Date().toISOString().slice(0, 10);
const snapshot = { date, currency: "USD", marketplaces: MARKETPLACES, soldWindowDays: tokSold ? 90 : null, gpus: {} };
const rows = [];
const listings = []; // individual live offers with links -> data/prices/listings.csv
for (const gpu of gpus) {
  if (only && !only.includes(gpu.slug)) continue;
  const q = buildQuery(gpu, overrides[gpu.slug], ambiguous(gpu));
  if (!q) continue; // explicitly disabled, or not something sold on eBay
  const entry = { query: q.q, ...(await activeFor(gpu, q, tokActive, fx)) };
  if (tokSold) { const s = await soldFor(gpu, q, tokSold, fx); if (s) entry.sold = s; }
  if (Object.keys(entry).length > 1) {
    snapshot.gpus[gpu.slug] = entry;
    for (const k of ["new", "used", "sold"]) if (entry[k]) rows.push([date, gpu.slug, `ebay_${k}`, entry[k].n, entry[k].min, entry[k].median].join(","));
  }
  console.log(gpu.slug, JSON.stringify(entry));
}

if (!only) await writeFile("data/prices/listings.csv", "date,slug,condition,price,currency,seller_type,source,url,title\n" + listings.join("\n") + "\n");
await writeFile("data/prices/ebay.json", JSON.stringify(snapshot, null, 1) + "\n");
const hist = "data/prices/history.csv";
try { await access(hist); } catch { await writeFile(hist, "date,slug,source,n,min_usd,median_usd\n"); }
if (rows.length) await appendFile(hist, rows.join("\n") + "\n");
console.log(`wrote ${Object.keys(snapshot.gpus).length} GPUs`);
