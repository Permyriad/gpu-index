import { useEffect, useMemo, useState } from "react";
import type { Dataset, Gpu } from "./types";
import { COL, COLUMNS, ENERGY, PRICE_BASES, type Column, type PriceBasis } from "./columns";
import { DEFAULT, FACETS, FACET_LABEL, PRESETS, RANGE_COLS, fromHash, toHash, type Facet, type State } from "./state";

const REPO = import.meta.env.VITE_REPO_URL as string | undefined;

function useHashState(): [State, (u: (s: State) => State) => void] {
  const [s, set] = useState<State>(() => fromHash(location.hash));
  useEffect(() => { history.replaceState(null, "", "#" + toHash(s)); }, [s]);
  useEffect(() => {
    const on = () => set(fromHash(location.hash));
    addEventListener("popstate", on);
    return () => removeEventListener("popstate", on);
  }, []);
  return [s, (u) => set((prev) => u(prev))];
}

const facetValue = (g: Gpu, f: Facet) => (g[f] as string | null) ?? "—";

function matches(g: Gpu, s: State, skipFacet?: Facet) {
  if (s.q) {
    const hay = `${g.name} ${g.vendor} ${g.architecture ?? ""} ${g.family ?? ""}`.toLowerCase();
    if (!s.q.toLowerCase().split(/\s+/).every((t) => hay.includes(t))) return false;
  }
  for (const f of FACETS) {
    if (f === skipFacet) continue;
    const sel = s.facets[f];
    if (sel?.length && !sel.includes(facetValue(g, f))) return false;
  }
  for (const [id, [lo, hi]] of Object.entries(s.ranges)) {
    if (lo == null && hi == null) continue;
    const v = COL[id]?.get(g, s.basis);
    if (typeof v !== "number") return false;
    if (lo != null && v < lo) return false;
    if (hi != null && v > hi) return false;
  }
  if (s.hasPrice && COL.price.get(g, s.basis) == null) return false;
  return true;
}

function cmp(a: Gpu, b: Gpu, s: State) {
  for (const { id, dir } of s.sort) {
    const c = COL[id]; if (!c) continue;
    const x = c.get(a, s.basis), y = c.get(b, s.basis);
    if (x == null && y == null) continue;
    if (x == null) return 1; // nulls always last, regardless of direction
    if (y == null) return -1;
    const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    if (r) return r * dir;
  }
  return 0;
}

const PREC = new Set(["fp64", "fp32", "tf32", "bf16", "fp16", "fp8", "fp4", "int8", "int4"]);
const fieldOf = (id: string) => (PREC.has(id) ? `tflops.${id}` : id);

function aiTip(g: Gpu): string | undefined {
  const a = g.ai; if (!a) return undefined;
  const lines = a.tiers.map((t) => `${t.model} Q4 (${t.needGb} GB): ${t.fits ? `${t.tps} tok/s` : "doesn't fit"}`);
  return [`AI score ${a.score} = 80% decode (${Math.round(a.decode * 100)}%) + 20% prefill (${Math.round(a.prefill * 100)}%${a.noCompute ? ", no FP16 figure" : ""})`, `Usable memory ${a.usableGb} GB`, ...lines].join("\n");
}

function cell(c: Column, g: Gpu, basis: PriceBasis) {
  const v = c.get(g, basis);
  if (c.id === "ai_score" && v != null) return <span title={aiTip(g)}>{c.fmt ? c.fmt(v as number, basis) : String(v)}</span>;
  if (c.id === "power_cost" && v != null && g.est?.includes("tdp_w")) return <span className="est" title={`Estimate: TDP is ${g.spec_notes?.tdp_w ?? "an estimate"}`}>≈{c.fmt!(v as number, basis)}</span>;
  const f = fieldOf(c.id);
  const note = g.spec_notes?.[f];
  const src = g.spec_sources?.[f];
  const tip = [note, src && `Source: ${src}`].filter(Boolean).join("\n") || undefined;
  if (v == null) {
    if (g.na?.includes(f)) return <span className="na" title={tip ?? "Not applicable"}>n/a</span>;
    return <span className="na">—</span>;
  }
  const txt = typeof v === "number" && c.fmt ? c.fmt(v, basis) : String(v);
  if (g.est?.includes(f)) return <span className="est" title={`Estimate: ${tip ?? ""}`}>≈{txt}</span>;
  return tip ? <span title={tip}>{txt}</span> : txt;
}

function exportCsv(rows: Gpu[], cols: Column[], basis: PriceBasis) {
  const esc = (v: unknown) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [["slug", ...cols.map((c) => c.label)].join(","), ...rows.map((g) => [g.slug, ...cols.map((c) => c.get(g, basis))].map(esc).join(","))];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  a.download = "gpus.csv";
  a.click();
}

export default function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [s, update] = useHashState();
  ENERGY.price = s.kwh; ENERGY.hours = s.hours; ENERGY.load = s.load;
  const [showCols, setShowCols] = useState(false);
  const [widths, setWidths] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem("gpuidx_colw") || "{}"); } catch { return {}; } });
  useEffect(() => { try { localStorage.setItem("gpuidx_colw", JSON.stringify(widths)); } catch { /* storage unavailable */ } }, [widths]);
  const startResize = (id: string, e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement as HTMLElement;
    const x0 = e.clientX, w0 = th.getBoundingClientRect().width;
    const move = (ev: PointerEvent) => setWidths((w) => ({ ...w, [id]: Math.max(40, Math.round(w0 + ev.clientX - x0)) }));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const resetWidth = (id: string, e: React.MouseEvent) => { e.stopPropagation(); setWidths((w) => { const n = { ...w }; delete n[id]; return n; }); };
  const wStyle = (id: string) => (widths[id] ? { width: widths[id], minWidth: widths[id], maxWidth: widths[id] } : undefined);

  useEffect(() => { fetch("/data.json").then((r) => r.json()).then(setData); }, []);
  const gpus = data?.gpus ?? [];

  const rows = useMemo(() => gpus.filter((g) => matches(g, s)).sort((a, b) => cmp(a, b, s)), [gpus, s]);
  const facetCounts = useMemo(() => {
    const out = {} as Record<Facet, [string, number][]>;
    for (const f of FACETS) {
      const counts = new Map<string, number>();
      for (const g of gpus) counts.set(facetValue(g, f), 0);
      for (const g of gpus) if (matches(g, s, f)) counts.set(facetValue(g, f), counts.get(facetValue(g, f))! + 1);
      out[f] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    }
    return out;
  }, [gpus, s]);
  const bounds = useMemo(() => Object.fromEntries(RANGE_COLS.map((id) => {
    const vs = gpus.map((g) => COL[id].get(g, s.basis)).filter((v): v is number => typeof v === "number");
    return [id, vs.length ? [Math.floor(Math.min(...vs)), Math.ceil(Math.max(...vs))] : [0, 0]];
  })), [gpus, s.basis]);

  const cols = s.cols.map((id) => COL[id]).filter(Boolean);
  const cmpRows = s.cmp.map((slug) => gpus.find((g) => g.slug === slug)).filter((g): g is Gpu => !!g);

  const toggleFacet = (f: Facet, v: string) => update((p) => {
    const cur = new Set(p.facets[f] ?? []);
    cur.has(v) ? cur.delete(v) : cur.add(v);
    return { ...p, facets: { ...p.facets, [f]: [...cur] } };
  });
  const setRange = (id: string, i: 0 | 1, raw: string) => update((p) => {
    const r: [number | null, number | null] = [...(p.ranges[id] ?? [null, null])];
    r[i] = raw === "" ? null : Number(raw);
    return { ...p, ranges: { ...p.ranges, [id]: r } };
  });
  const clickSort = (id: string, multi: boolean) => update((p) => {
    const existing = p.sort.find((x) => x.id === id);
    const numeric = COL[id].numeric;
    const next = existing ? { id, dir: (existing.dir * -1) as 1 | -1 } : { id, dir: (numeric ? -1 : 1) as 1 | -1 };
    if (!multi) return { ...p, sort: [next] };
    return { ...p, sort: existing ? p.sort.map((x) => (x.id === id ? next : x)) : [...p.sort, next] };
  });
  const toggleCmp = (slug: string) => update((p) => ({
    ...p, cmp: p.cmp.includes(slug) ? p.cmp.filter((x) => x !== slug) : [...p.cmp, slug].slice(-4),
  }));
  const activeFilters = !!(s.q || Object.values(s.facets).some((v) => v?.length) || Object.values(s.ranges).some(([a, b]) => a != null || b != null) || s.hasPrice);

  return (
    <div className="app">
      <header>
        <div className="brand">
          <h1>GPU Index</h1>
          <p>Open specs and real-world purchase prices for AI accelerators. {data?.updated ? `Prices updated ${data.updated}.` : "Price feed not populated yet."}</p>
        </div>
        <nav>
          {REPO && <a href={REPO}>GitHub</a>}
          {REPO && <a href={`${REPO}/blob/main/CONTRIBUTING.md`}>Contribute a price</a>}
        </nav>
      </header>

      <div className="layout">
        <aside>
          <input className="search" placeholder="Search name, arch, vendor…" value={s.q} onChange={(e) => update((p) => ({ ...p, q: e.target.value }))} />

          <section>
            <h3>Presets</h3>
            <div className="presets">
              {PRESETS.map((pr) => (
                <button key={pr.label} title={pr.hint} onClick={() => update((p) => ({ ...DEFAULT, cols: p.cols, basis: p.basis, cmp: p.cmp, ...pr.state }))}>{pr.label}</button>
              ))}
            </div>
          </section>

          <section>
            <h3>Price basis</h3>
            <select value={s.basis} onChange={(e) => update((p) => ({ ...p, basis: e.target.value as PriceBasis }))}>
              {PRICE_BASES.map((b) => <option key={b.id} value={b.id} title={b.hint}>{b.label}</option>)}
            </select>
            <label className="check"><input type="checkbox" checked={s.hasPrice} onChange={(e) => update((p) => ({ ...p, hasPrice: e.target.checked }))} /> Only GPUs with a price</label>
          </section>

          <section>
            <h3>Electricity</h3>
            <div className="energy">
              <label title="Electricity price per kWh in USD">$/kWh <input type="number" step="0.01" min="0" value={s.kwh} onChange={(e) => update((p) => ({ ...p, kwh: Math.max(0, Number(e.target.value) || 0) }))} /></label>
              <label title="Hours per day the card runs">h/day <input type="number" step="1" min="0" max="24" value={s.hours} onChange={(e) => update((p) => ({ ...p, hours: Math.min(24, Math.max(0, Number(e.target.value) || 0)) }))} /></label>
              <label title="Average power draw as a share of TDP while running">load % <input type="number" step="5" min="0" max="100" value={Math.round(s.load * 100)} onChange={(e) => update((p) => ({ ...p, load: Math.min(1, Math.max(0, (Number(e.target.value) || 0) / 100)) }))} /></label>
            </div>
            <p className="hint">Power $/yr = TDP × h/day × 365 × load × $/kWh</p>
          </section>

          <section>
            <h3>Ranges</h3>
            {RANGE_COLS.map((id) => {
              const [lo, hi] = s.ranges[id] ?? [null, null];
              const [bmin, bmax] = bounds[id];
              return (
                <div className="range" key={id}>
                  <span title={COL[id].title}>{COL[id].label}</span>
                  <input type="number" placeholder={String(bmin)} value={lo ?? ""} onChange={(e) => setRange(id, 0, e.target.value)} />
                  <span className="dash">–</span>
                  <input type="number" placeholder={String(bmax)} value={hi ?? ""} onChange={(e) => setRange(id, 1, e.target.value)} />
                </div>
              );
            })}
          </section>

          {FACETS.map((f) => (
            <section key={f}>
              <h3>{FACET_LABEL[f]}{s.facets[f]?.length ? <button className="link" onClick={() => update((p) => ({ ...p, facets: { ...p.facets, [f]: [] } }))}>clear</button> : null}</h3>
              <div className={`facet ${facetCounts[f]?.length > 8 ? "scroll" : ""}`}>
                {facetCounts[f]?.map(([v, c]) => (
                  <label key={v} className={`check ${c === 0 ? "zero" : ""}`}>
                    <input type="checkbox" checked={!!s.facets[f]?.includes(v)} onChange={() => toggleFacet(f, v)} />
                    <span>{v}</span><em>{c}</em>
                  </label>
                ))}
              </div>
            </section>
          ))}
        </aside>

        <main>
          <div className="toolbar">
            <strong>{rows.length}</strong>&nbsp;of {gpus.length} GPUs
            {activeFilters && <button className="link" onClick={() => update((p) => ({ ...DEFAULT, cols: p.cols, basis: p.basis, cmp: p.cmp }))}>reset filters</button>}
            <span className="sortinfo">
              Sort: {s.sort.map((x, i) => <span key={x.id}>{i ? " → " : ""}{COL[x.id]?.label} {x.dir < 0 ? "↓" : "↑"}</span>)}
              <small> (shift-click headers to add keys)</small>
            </span>
            <span className="grow" />
            <button onClick={() => setShowCols((v) => !v)}>Columns</button>
            <button onClick={() => exportCsv(rows, cols, s.basis)}>Export CSV</button>
            <button onClick={() => navigator.clipboard.writeText(location.href)}>Copy link</button>
          </div>

          {showCols && (
            <div className="colpicker">
              {(["Identity", "Memory", "Compute", "Power", "Price", "Value"] as const).map((grp) => (
                <div key={grp}>
                  <h4>{grp}</h4>
                  {COLUMNS.filter((c) => c.group === grp).map((c) => (
                    <label key={c.id} className="check">
                      <input type="checkbox" disabled={c.id === "name"} checked={s.cols.includes(c.id)}
                        onChange={() => update((p) => ({ ...p, cols: p.cols.includes(c.id) ? p.cols.filter((x) => x !== c.id) : COLUMNS.map((x) => x.id).filter((x) => x === c.id || p.cols.includes(x)) }))} />
                      {c.label}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}

          {cmpRows.length > 0 && (
            <div className="compare">
              <table>
                <thead><tr><th />{cmpRows.map((g) => <th key={g.slug}>{g.name} <button className="link" onClick={() => toggleCmp(g.slug)}>×</button></th>)}</tr></thead>
                <tbody>
                  {COLUMNS.filter((c) => c.id !== "name").map((c) => {
                    const vals = cmpRows.map((g) => c.get(g, s.basis));
                    const nums = vals.filter((v): v is number => typeof v === "number");
                    const lowerBetter = ["price", "per_gb", "tdp_w", "msrp", "cheapest_used", "cheapest_new", "process_nm"].includes(c.id);
                    const ranked = c.numeric && c.group !== "Identity" && nums.length > 1;
                    const best = ranked ? (lowerBetter ? Math.min(...nums) : Math.max(...nums)) : undefined;
                    return (
                      <tr key={c.id}><th>{c.label}</th>{cmpRows.map((g, i) => <td key={g.slug} className={`${c.numeric ? "num" : ""} ${vals[i] === best ? "best" : ""}`}>{cell(c, g, s.basis)}</td>)}</tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="tablewrap">
            <table className="grid">
              <thead>
                <tr>
                  <th className="pick" title="Compare (up to 4)">⇄</th>
                  {cols.map((c) => {
                    const si = s.sort.findIndex((x) => x.id === c.id);
                    return (
                      <th key={c.id} className={c.numeric ? "num" : ""} title={c.title} style={wStyle(c.id)} onClick={(e) => clickSort(c.id, e.shiftKey)}>
                        {c.label}{si >= 0 && <span className="sorted">{s.sort[si].dir < 0 ? "↓" : "↑"}{s.sort.length > 1 ? si + 1 : ""}</span>}
                        <span className="resizer" title="Drag to resize · double-click to reset" onPointerDown={(e) => startResize(c.id, e)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => resetWidth(c.id, e)} />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((g) => (
                  <tr key={g.slug} className={s.cmp.includes(g.slug) ? "picked" : ""}>
                    <td className="pick"><input type="checkbox" checked={s.cmp.includes(g.slug)} onChange={() => toggleCmp(g.slug)} /></td>
                    {cols.map((c) => (
                      <td key={c.id} className={`${c.numeric ? "num" : ""}${widths[c.id] ? " clip" : ""}`} style={wStyle(c.id)}>
                        {c.id === "name" ? <NameCell g={g} /> : c.id === "price" ? <PriceCell g={g} basis={s.basis} /> : c.id.startsWith("cheapest_") ? <OfferCell offers={c.id === "cheapest_used" ? g.offers?.used : g.offers?.new} /> : cell(c, g, s.basis)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!data && <p className="empty">Loading…</p>}
            {data && !rows.length && <p className="empty">No GPUs match these filters.</p>}
          </div>
        </main>
      </div>
      <footer>Spec data is community-maintained and may contain errors: open a PR to fix it. All prices in USD, as listed by marketplaces and resellers worldwide (eBay, Taobao/Tmall, Ricardo, refurb and enterprise resellers), converted at ECB reference rates; shipping, taxes and import duties are not included. Medians exclude outliers. Not financial advice.</footer>
    </div>
  );
}

function PriceCell({ g, basis }: { g: Gpu; basis: PriceBasis }) {
  const p = g.prices;
  const v = COL.price.get(g, basis);
  if (v == null) return <span className="na">—</span>;
  const tip = [
    p.sold != null && `Sold median $${p.sold} (n=${p.sold_n})`,
    p.used != null && `Used ask median $${p.used} (n=${p.used_n}, min $${p.used_min})`,
    p.new != null && `New ask median $${p.new} (n=${p.new_n}, min $${p.new_min})`,
    p.community_used != null && `Community used $${p.community_used}`,
    p.community_new != null && `Community new $${p.community_new}`,
    p.sources?.length && `Sources: ${p.sources.join(", ")}`,
    p.msrp != null && `MSRP $${p.msrp}`,
  ].filter(Boolean).join("\n");
  return <span title={tip} className="price">{COL.price.fmt!(v as number, basis)}</span>;
}

function OfferCell({ offers }: { offers?: { usd: number; url: string; title: string; source: string }[] }) {
  if (!offers?.length) return <span className="na">—</span>;
  const [best, ...rest] = offers;
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");
  const tip = offers.map((o) => `$${o.usd}  [${host(o.url)}]  ${o.title}`).join("\n");
  return (
    <span className="offers" title={tip}>
      <a href={best.url} target="_blank" rel="noopener noreferrer">${best.usd.toLocaleString("en-US")}</a>
      {rest.map((o, i) => <a key={o.url} className="alt" title={`$${o.usd} on ${host(o.url)}`} href={o.url} target="_blank" rel="noopener noreferrer">{i + 2}</a>)}
    </span>
  );
}

function NameCell({ g }: { g: Gpu }) {
  if (g.sold_as) return <>{g.name} <span className="badge" title={g.sold_as}>{g.sold_in ?? "board"}</span></>;
  if (!g.mod) return <>{g.name}</>;
  const tip = `Method: ${g.mod.method}\nStock: ${g.mod.stock_state}\nUnlocked: ${g.mod.unlocked_state}\nCaveats: ${g.mod.caveats}`;
  return <>{g.name} <span className="badge" title={tip}>mod</span></>;
}
