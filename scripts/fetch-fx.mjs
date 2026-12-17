// Snapshot ECB reference rates (EUR base) so community prices in any currency convert consistently.
import { writeFile } from "node:fs/promises";
import { loadFx } from "./lib.mjs";

const rates = await loadFx();
await writeFile("data/prices/fx.json", JSON.stringify({ date: new Date().toISOString().slice(0, 10), base: "EUR", source: "ECB", rates }, null, 1) + "\n");
console.log(`fx: ${Object.keys(rates).length} currencies`);
