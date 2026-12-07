#!/usr/bin/env node
// Licences des paquets npm embarqués dans l'interface (dépendances de production uniquement).
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const app = process.argv[2] ?? "app";
const tree = JSON.parse(execSync("npm ls --omit=dev --all --json", { cwd: app, encoding: "utf8" }));
const seen = new Map();
(function walk(deps) {
  for (const [name, d] of Object.entries(deps ?? {})) {
    const key = `${name}@${d.version}`;
    if (!seen.has(key)) {
      seen.set(key, { name, version: d.version });
      walk(d.dependencies);
    }
  }
})(tree.dependencies);

let out = "## Bibliothèques JavaScript (interface)\n\n";
for (const { name, version } of [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))) {
  const dir = join(app, "node_modules", name);
  const pkg = existsSync(join(dir, "package.json")) ? JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) : {};
  const license = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "voir le paquet";
  const file = existsSync(dir) ? readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\..*)?$/i.test(f)) : undefined;
  out += `### ${name} ${version} — ${license}\n\n`;
  if (file) out += "```\n" + readFileSync(join(dir, file), "utf8").trim() + "\n```\n\n";
}
process.stdout.write(out);
