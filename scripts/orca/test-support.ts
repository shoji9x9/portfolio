// scripts/orca/ のテストが共有する、使い捨てのリポジトリでスクリプトを実行するための道具（Issue #238）。
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { onTestFinished } from "vitest";

/** 子プロセス 1 つの上限。git や bash が止まっても、テストを待たせ続けない。 */
const CHILD_TIMEOUT_MS = 30_000;

/**
 * テストの git と、テストが実行するスクリプトの中の git に渡す環境変数。
 * - 親の GIT_* を取り除く。git のフック（worktree での pre-push など）は GIT_DIR を渡すので、
 *   引き継ぐと使い捨てのリポジトリではなく、フックを起動したリポジトリを書き換える。
 * - 利用者の git の全体とシステムの設定（署名・フック・既定のブランチ名など）を読ませない。
 */
function childEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  return { ...inherited, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", ...extra };
}

/** commit に要る作者。全体の設定を読ませないので、git に毎回渡す。偽の git から呼ぶときもこの引数を使う。 */
export const GIT_AUTHOR_ARGS = "-c user.name=t -c user.email=t@example.com";

/** テストの中で一時ディレクトリを作り、そのテストの終わりに消す（assertion が落ちても消す）。 */
export function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 利用者の git の設定に左右されずに git を実行し、stdout を返す。失敗したら例外にする。 */
export function git(cwd: string, ...args: string[]): string {
  const res = spawnSync("git", [...GIT_AUTHOR_ARGS.split(" "), ...args], {
    timeout: CHILD_TIMEOUT_MS,
    cwd,
    encoding: "utf8",
    env: childEnv(),
  });
  if (res.status !== 0) throw new Error(`git ${args.join(" ")}: ${res.stderr}`);
  return res.stdout;
}

/** 偽の CLI などの、sh で実行するファイルを書く。 */
export function writeExecutable(path: string, body: string) {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

/** ローカルのブランチの名前の一覧。 */
export function localBranches(repo: string): string[] {
  return git(repo, "for-each-ref", "--format=%(refname:short)", "refs/heads/")
    .split("\n")
    .filter(Boolean);
}

/**
 * bash で script を実行する。偽の CLI を置いた bin を PATH の先頭にし、ワークスペースを worktree にする。
 * 出力は stdout と stderr をつなげた out でも返す（assertion の失敗時に見せる）。
 */
export function runScript(
  script: string,
  opts: { cwd: string; bin: string; worktree: string; env: NodeJS.ProcessEnv },
) {
  const res = spawnSync("bash", [script], {
    timeout: CHILD_TIMEOUT_MS,
    cwd: opts.cwd,
    encoding: "utf8",
    env: childEnv({
      PATH: `${opts.bin}:${process.env["PATH"]}`,
      ORCA_WORKTREE_PATH: opts.worktree,
      ...opts.env,
    }),
  });
  return { ...res, out: `${res.stdout}${res.stderr}` };
}

/** PATH にある name を探し、bin に同じ名前のリンクを置く（pathWithOnlyBash の bin に、要るコマンドを足す）。 */
export function linkCommand(bin: string, name: string) {
  const dirs = (process.env["PATH"] ?? "").split(delimiter);
  const found = dirs.map((dir) => join(dir, name)).find((path) => existsSync(path));
  if (found === undefined) throw new Error(`PATH に ${name} が無い`);
  symlinkSync(found, join(bin, name));
}

/**
 * bin に bash だけを置き、PATH をその bin だけにする環境変数を返す（jq などのコマンドが無いホストを作る）。
 * runScript の env に渡す。
 */
export function pathWithOnlyBash(bin: string): NodeJS.ProcessEnv {
  linkCommand(bin, "bash");
  return { PATH: bin };
}
