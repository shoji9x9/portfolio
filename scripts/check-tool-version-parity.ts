#!/usr/bin/env tsx
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { checkToolVersionParity } from "./tool-version-parity";

const root = new URL("../", import.meta.url);

/**
 * mise が導入した vp CLI（npm パッケージ `vite-plus`）の package.json を読む。
 *
 * 導入先は `mise where viteplus`（mise.toml の版の導入ディレクトリー）で、npm バックエンドは
 * その下の `node_modules/vite-plus/` に本体を置く（実測 2026-12-07 / mise・viteplus 1.8.0）。
 * 読めなければ理由を stderr へ出して undefined を返し、検査側に「読めない」と報告させる
 * （黙って検査を省かない）。
 */
async function readViteplusCliPackageJson(): Promise<string | undefined> {
  try {
    const { stdout } = await promisify(execFile)("mise", ["where", "viteplus"], {
      cwd: fileURLToPath(root),
    });
    const file = path.join(stdout.trim(), "node_modules", "vite-plus", "package.json");
    return await readFile(file, "utf8");
  } catch (error) {
    console.error(`viteplus の導入先を読めませんでした: ${String(error)}`);
    return undefined;
  }
}

const [miseToml, packageJson, viteplusCliPackageJson] = await Promise.all([
  readFile(new URL("mise.toml", root), "utf8"),
  readFile(new URL("package.json", root), "utf8"),
  readViteplusCliPackageJson(),
]);

const problems = checkToolVersionParity({ miseToml, packageJson, viteplusCliPackageJson });

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  console.error("");
  console.error(
    "mise.toml の版と package.json の対応する箇所は同じコミットで揃えてください" +
      "（手順は docs/dependency-policy.md）。",
  );
  process.exitCode = 1;
} else {
  console.log(
    "Tool version parity OK: pnpm（mise / packageManager / devEngines）が一致し、" +
      "vite エイリアスが導入済み viteplus の要求する core と一致。",
  );
}
