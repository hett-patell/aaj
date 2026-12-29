// Build-time only. Vite filenames include their contents but the public boot
// script, icons and manifest keep stable URLs and must invalidate the cache too.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

export function shellStamp(dist, assets, workerSource) {
  const hash = createHash("sha256").update(JSON.stringify(assets)).update("\0").update(workerSource);
  const names = readdirSync(dist, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "sw.js" && !entry.name.startsWith("."))
    .map((entry) => entry.name).sort();
  for (const name of names)
    hash.update("\0").update(name).update("\0").update(readFileSync(new URL(name, dist)));
  return hash.digest("hex").slice(0, 8);
}
