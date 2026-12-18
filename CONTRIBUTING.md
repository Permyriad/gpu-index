# Contributing

Every change is a pull request against a plain data file. CI (`node scripts/validate.mjs`) checks the schema, and a maintainer merges.

## Add a price you saw

Any legitimate marketplace or reseller anywhere in the world is welcome. For a live listing with a link, add it to `data/prices/listings.csv` (columns `date,slug,condition,price,currency,seller_type,source,url,title`). For a price without a stable link (a forum sale, a quote), use `community.csv` below.

Append a row to `data/prices/community.csv`:

```csv
date,slug,condition,price,currency,country,seller_type,url,note
2026-12-14,nvidia-geforce-rtx-3090-24gb,used,620,EUR,IT,private,https://www.subito.it/...,Founders Edition
```

| Field | Rules |
|---|---|
| `date` | `YYYY-MM-DD`, when you saw it |
| `slug` | Must exist in `data/gpus.json` (it's the last part of the GPU's id) |
| `condition` | `new` or `used` (refurbished counts as used) |
| `price` | Number, for **one** card, exactly as listed (don't add or remove tax/shipping) |
| `currency` | ISO code supported by the ECB (USD, EUR, CNY, GBP, CHF, JPY…); the site converts to USD |
| `country` | ISO 3166 alpha-2 (IT, DE, CH, US…) |
| `seller_type` | `shop`, `private` or `auction` (final hammer price) |
| `url` | Optional but appreciated |

Only the last 90 days count toward the displayed median.

## Fix or add a spec

Edit `data/gpus.json`. Units: `memory_gb` GB, `bandwidth_gbs` GB/s, `tdp_w` W, `tflops.*` dense TFLOPS (TOPS for int8/int4), `tflops_sparse.*` with structured sparsity. Use `null` when the vendor doesn't publish a figure; never estimate. Put the vendor datasheet URL in `datasheet` and in the PR description.

New GPU? Copy an existing entry and give it a unique kebab-case `slug` (`vendor-model-memory`, e.g. `nvidia-rtx-pro-6000-blackwell-96gb`).

## Add an MSRP

Append to `data/msrp.csv` with a source URL (vendor announcement or a reputable review).

## eBay matching is wrong for a GPU

The weekly bot searches eBay from the GPU name and rejects titles with variant words (Ti, Super, XT…) or junk words (defekt, waterblock, box only…). If a card picks up wrong listings, or misses obvious ones, add an entry to `data/search-overrides.json`:

```json
"nvidia-tesla-p40-24gb": { "q": "Tesla P40 24GB", "require": ["p40"], "exclude": ["p4"], "category": false }
```

- `q`: search string
- `require`: tokens that must all appear in the title
- `exclude`: extra reject words
- `category`: eBay category id, or `false` to search all categories (useful for datacenter parts listed under servers)
- `disabled: true`: skip this GPU entirely

Test one GPU locally with `ONLY=<slug> node scripts/fetch-ebay.mjs` (needs your own eBay keys).
