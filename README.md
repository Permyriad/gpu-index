# GPU Index

Open, community-maintained specs **and real purchase prices** for AI accelerators: datacenter, workstation and consumer GPUs. Faceted filtering, multi-key sorting and value metrics (€/GB VRAM, bandwidth per €, TFLOPS per €).

**Live site:** https://gpu-index-permyriad.vercel.app

## What's in it

| Data | File | Updated by |
|---|---|---|
| Specs (memory, bandwidth, TFLOPS by precision, TDP, form factor…) | `data/gpus.json` | Pull requests |
| Launch MSRP (USD) | `data/msrp.csv` | Pull requests |
| eBay prices: active new/used asks + sold (90 days) | `data/prices/ebay.json` | Weekly GitHub Action |
| Live open offers, one row per listing with a direct link (eBay, Taobao/Tmall, Ricardo, resellers) | `data/prices/listings.csv` | Weekly GitHub Action + pull requests |
| Weekly price history | `data/prices/history.csv` | Weekly GitHub Action |
| Community price observations (shops, classifieds) | `data/prices/community.csv` | Pull requests |
| eBay search tuning per GPU | `data/search-overrides.json` | Pull requests |
| FX rates (ECB reference rates, used to convert everything to USD) | `data/prices/fx.json` | Weekly GitHub Action |

The **Cheapest used / Cheapest new** columns link straight to the listing, and the small numbered links are the 2nd and 3rd cheapest. Listings whose title states a different memory size than the card (mods, mislabels) are rejected.

**This is a database of what cards sell for worldwide, not a shopping guide for one country.** All prices are in **USD**, converted at ECB reference rates, and taken **as listed**: shipping, VAT/sales tax and import duties are not added or removed, and listings from every region feed the same pool. Any legitimate marketplace or reseller anywhere counts as a source (eBay, Taobao/Tmall, Ricardo, refurb and enterprise resellers…). Medians drop outliers (<30% or >300% of the reference median), so parts-only listings, deposits and fantasy asks don't skew them.

### Price basis

The **Price** column and the value ratios use a selectable basis:

- **Best available**: eBay sold median → eBay used ask → community used → new → community new
- **Sold (90d)**: median of completed sales (needs eBay Marketplace Insights access, see below)
- **Used ask**, **New ask**, **MSRP**

## Using the site

- **Filters**: free-text search, facets (vendor, segment, form factor, memory type, architecture) with live counts, numeric min/max ranges on any key metric.
- **Sorting**: click a header to sort. Shift-click adds a secondary/tertiary key. Missing values always sort last.
- **Presets**: one-click views like "Local LLM bang-for-buck" (≥24 GB, sorted by GB/s per €1k).
- **Compare**: tick up to 4 rows for a side-by-side view with the best value per row highlighted.
- **Share**: the full view state lives in the URL. **Export CSV** downloads exactly what you're looking at.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Short version: edit a data file, open a PR, and CI validates it.

## Running locally

```bash
npm install
npm run dev            # site at http://localhost:5173
npm run validate       # check data files
```

Refresh prices locally (needs eBay API keys):

```bash
export EBAY_CLIENT_ID=... EBAY_CLIENT_SECRET=...
node scripts/fetch-fx.mjs
ONLY=nvidia-geforce-rtx-3090-24gb node scripts/fetch-ebay.mjs   # one GPU
node scripts/fetch-ebay.mjs                                     # all
```

## Setup for maintainers

1. **eBay keys**: create an app at [developer.ebay.com](https://developer.ebay.com/my/keys) (Production keyset). Add `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` as repository secrets.
2. **Sold prices**: the Browse API only returns active listings. Sold-price data needs eBay's *Marketplace Insights API*, which is restricted. Request it via the eBay developer portal (Application Growth Check). The weekly job detects the scope automatically and starts filling `sold` once it's granted.
3. **Vercel**: import the repo. The framework preset is Vite and no settings are needed. Every data commit (including the weekly bot) triggers a redeploy.
4. Optional: set the `VITE_REPO_URL` env var in Vercel to show GitHub links in the header.

## Credits

Initial spec dataset seeded from [flopper.io](https://flopper.io), an excellent AI hardware database. Missing memory type, bus width, bandwidth, process node and FP64 values were filled from Wikipedia's GPU list tables ([NVIDIA](https://en.wikipedia.org/wiki/List_of_Nvidia_graphics_processing_units), [AMD](https://en.wikipedia.org/wiki/List_of_AMD_graphics_processing_units), [Intel](https://en.wikipedia.org/wiki/List_of_Intel_graphics_processing_units)). Each filled value records its source in the GPU's `spec_sources` field. Specs are vendor-published figures. Corrections welcome.

## License

Code: MIT. Data: CC BY 4.0.

## AI score (0–100)

How well a card runs local LLM inference. Computed in `scripts/ai-score.mjs`:

    score = 100 × (0.8 × decode + 0.2 × prefill)

- **decode**: weighted credit over reference dense models at ~Q4 (0.6 bytes/param + 10% KV/runtime overhead):
  8B (w 0.5), 14B (0.75), 32B (1.5), 70B (2), 123B (1.5), 405B (1).
  A model scores 0 if it doesn't fit in usable memory. If it fits, decode speed ≈ 0.6 × bandwidth / model bytes,
  and its credit is min(1, tok/s ÷ 25). Unified-memory systems (Apple, Strix Halo, GB10) get 75% of RAM as usable;
  multi-GPU boards (e.g. K80) add capacity but decode at one GPU's bandwidth (layer split).
- **prefill**: log-scaled dense FP16/BF16 tensor TFLOPS, 0 at ≤5 and 1 at ≥400.

So a card with lots of slow memory scores low: it fits big models but can't run them at a usable speed.
**AI per $1k** divides the score by the selected price basis. Hover an AI score cell for the per-model breakdown.

## Power $/yr

`TDP × hours/day × 365 × load × $/kWh`, with the three inputs set in the sidebar (default 24 h, 60%, $0.20/kWh).
For laptops and complete systems the TDP is whole-machine power and is marked as an estimate.
