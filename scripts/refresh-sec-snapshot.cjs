"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const target = path.join(__dirname, "../SEC/data/cups-v1.json");
function validate(data, previous) {
  if (!data || data.version !== 1 || data.dataset !== "sec-cups" ||
      !Number.isFinite(Date.parse(data.exported_at)) || !Array.isArray(data.cups) || data.cups.length < 40) {
    throw Error("Incomplete SEC export; expected at least 40 active cup objects.");
  }
  for (const cup of data.cups) {
    if (!cup || typeof cup !== "object" || !(cup.id || cup.code || cup.name) ||
      (cup.matches != null && !Array.isArray(cup.matches))) throw Error("Invalid cup payload.");
  }
  const key = cup => [cup.id || "", cup.code || cup.name || ""].join("|");
  const keys = new Set(data.cups.map(key));
  if (previous?.cups?.some(cup => !keys.has(key(cup)))) throw Error("Previously published cups are missing; review before replacing.");
  return data;
}
function main() {
  if (!process.env.PGURL) throw Error("Missing SUPABASE_DB_URL secret.");
  const query = `BEGIN READ ONLY;
  SELECT jsonb_build_object('version', 1, 'dataset', 'sec-cups', 'exported_at', now(),
    'cups', coalesce(jsonb_agg(payload ORDER BY sort_order, source_key, cup_key), '[]'::jsonb))
  FROM public.sec_site_cup_sources WHERE is_active;
  COMMIT;`;
  const result = spawnSync("psql", [process.env.PGURL, "-XqAt", "-v", "ON_ERROR_STOP=1", "-c", query], {
    encoding: "utf8", timeout: 180000, maxBuffer: 85 * 1024 * 1024,
    env: {...process.env, PGCONNECT_TIMEOUT: "20", PGOPTIONS: "-c statement_timeout=150000 -c default_transaction_read_only=on"}
  });
  if (result.status !== 0 || result.error) throw Error("Read-only SEC export failed; previous snapshot retained.");
  const previous = fs.existsSync(target) ? JSON.parse(fs.readFileSync(target, "utf8")) : null;
  const data = validate(JSON.parse(result.stdout), previous);
  if (previous && JSON.stringify(previous.cups) === JSON.stringify(data.cups)) {
    console.log("SEC content unchanged; preserving existing snapshot."); return;
  }
  const output = JSON.stringify(data) + "\n";
  if (Buffer.byteLength(output) > 80 * 1024 * 1024) throw Error("SEC snapshot exceeds publication size limit.");
  fs.mkdirSync(path.dirname(target), {recursive:true});
  fs.writeFileSync(target + ".tmp", output, {flag:"w"});
  fs.renameSync(target + ".tmp", target);
  console.log("Validated " + data.cups.length + " active SEC cup objects.");
}
module.exports = {validate};
if (require.main === module) main();
