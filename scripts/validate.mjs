// CI gate for pull requests: schema checks on every hand-edited data file.
import { readFile } from "node:fs/promises";
import { parseCsv } from "./csv.mjs";

const errors = [];
const err = (file, line, msg) => errors.push(`${file}:${line}: ${msg}`);

// ---- gpus.json ---------------------------------------------------------------
const gpus = JSON.parse(await readFile("data/gpus.json", "utf8"));
const slugs = new Set();
const NUM = ["memory_gb", "bandwidth_gbs", "tdp_w", "launch_year", "process_nm", "bus_width_bits"];
const SEGMENTS = ["consumer", "workstation", "datacenter", "edge", "mining"];
gpus.forEach((g, i) => {
  const at = `#${i} ${g.slug}`;
  if (!/^[a-z0-9]+(-[a-z0-9.]+)*$/.test(g.slug || "")) err("data/gpus.json", at, "slug must be lowercase-kebab");
  if (slugs.has(g.slug)) err("data/gpus.json", at, "duplicate slug");
  slugs.add(g.slug);
  for (const k of ["name", "vendor"]) if (!g[k]) err("data/gpus.json", at, `missing ${k}`);
  for (const k of NUM) if (g[k] != null && !(typeof g[k] === "number" && g[k] > 0)) err("data/gpus.json", at, `${k} must be a positive number or null`);
  if (g.segment && !SEGMENTS.includes(g.segment)) err("data/gpus.json", at, `segment must be one of ${SEGMENTS}`);
  for (const [k, v] of Object.entries({ ...g.tflops, ...g.tflops_sparse })) if (v != null && !(typeof v === "number" && v > 0)) err("data/gpus.json", at, `tflops.${k} must be a positive number or null`);
  if (g.launch_year && (g.launch_year < 1999 || g.launch_year > new Date().getFullYear() + 2)) err("data/gpus.json", at, "launch_year out of range");
});

// ---- msrp.csv ----------------------------------------------------------------
for (const r of await parseCsv("data/msrp.csv")) {
  if (!slugs.has(r.slug)) err("data/msrp.csv", r._line, `unknown slug "${r.slug}"`);
  if (!(Number(r.msrp_usd) > 0)) err("data/msrp.csv", r._line, "msrp_usd must be > 0");
  if (!/^https?:\/\//.test(r.source)) err("data/msrp.csv", r._line, "source must be a URL");
}

// ---- community.csv -----------------------------------------------------------
const fx = JSON.parse(await readFile("data/prices/fx.json", "utf8")).rates;
const today = Date.now() + 864e5;
for (const r of await parseCsv("data/prices/community.csv")) {
  const f = "data/prices/community.csv", l = r._line;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Date.parse(r.date) > today) err(f, l, "date must be YYYY-MM-DD, not in the future");
  if (!slugs.has(r.slug)) err(f, l, `unknown slug "${r.slug}"`);
  if (!["new", "used"].includes(r.condition)) err(f, l, "condition must be new|used");
  if (!(Number(r.price) > 0)) err(f, l, "price must be > 0");
  if (!fx[r.currency]) err(f, l, `unsupported currency "${r.currency}" (ECB list)`);
  if (!/^[A-Z]{2}$/.test(r.country)) err(f, l, "country must be ISO 3166 alpha-2 (e.g. IT, DE, CH)");
  if (!["shop", "private", "auction"].includes(r.seller_type)) err(f, l, "seller_type must be shop|private|auction");
  if (r.url && !/^https?:\/\//.test(r.url)) err(f, l, "url must start with http(s)://");
}

// ---- listings.csv (live offer snapshot) --------------------------------------
for (const r of await parseCsv("data/prices/listings.csv").catch(() => [])) {
  const f = "data/prices/listings.csv", l = r._line;
  if (!slugs.has(r.slug)) err(f, l, `unknown slug "${r.slug}"`);
  if (!["new", "used"].includes(r.condition)) err(f, l, "condition must be new|used");
  if (!(Number(r.price) > 0)) err(f, l, "price must be > 0");
  const SHOPS = /^https:\/\/(www\.)?(ebay\.[a-z.]+|ricardo\.ch|servermall\.com|gekko-computer\.de|serverpartdeals\.com|item\.taobao\.com|detail\.tmall\.com)\//;
  if (!SHOPS.test(r.url)) err(f, l, "url must be a listing on a supported marketplace/reseller (see SHOPS in validate.mjs)");
  if (!fx[r.currency]) err(f, l, `unsupported currency "${r.currency}"`);
}

// ---- search-overrides.json ---------------------------------------------------
const ov = JSON.parse(await readFile("data/search-overrides.json", "utf8"));
for (const k of Object.keys(ov)) if (!k.startsWith("_") && !slugs.has(k)) err("data/search-overrides.json", k, "unknown slug");

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} problem(s).`);
  process.exit(1);
}
console.log(`OK: ${gpus.length} GPUs, all data files valid.`);
