// setup.sh が、依存を入れ、Issue が紐付いていれば Orca が作ったブランチを消して Issue を内蔵ブラウザのタブで開くこと（Issue #238）と、
// エージェントを起動しないこと（Orca が作成画面の指示を付けて起動するので、起動すると 2 つ動く）。
//
// mise と orca は偽の CLI に差し替え、呼ばれた引数をログに残す。git は本物を使い、使い捨てのリポジトリで実行する。
// Issue を開く処理は画面の補助なので、取得や表示に失敗しても 0 で終わることを確かめる。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import {
  git,
  localBranches,
  makeTempDir,
  pathWithOnlyBash,
  runScript,
  writeExecutable,
} from "./test-support";

const script = join(dirname(fileURLToPath(import.meta.url)), "setup.sh");
const ISSUE_URL = "https://github.com/o/r/issues/12";
// Orca 1.4.302 の reference list の Issue の参照と同じ形（このワークスペースで実測）。url を返さないこともある（別のワークスペースでの報告）。
const ISSUE_REF = {
  provider: "github",
  type: "issue",
  number: 12,
  title: "t",
  key: "github:issue:12",
  selected: true,
  url: ISSUE_URL,
};
const { url: _url, ...ISSUE_REF_WITHOUT_URL } = ISSUE_REF;

function fakeCli(bin: string, name: string, body: string) {
  writeExecutable(join(bin, name), `echo "${name} $*" >>"$FAKE_LOG"\n${body}`);
}

function makeRepo() {
  const root = makeTempDir("orca-setup-");
  const repo = join(root, "repo");
  const bin = join(root, "bin");
  mkdirSync(repo);
  mkdirSync(bin);
  git(repo, "init", "--quiet", "--initial-branch=orca/initial");
  git(repo, "commit", "--quiet", "--allow-empty", "-m", "init");
  // Orca が作ったブランチと同じく、remote にある commit を指し、upstream を持たない。
  const origin = join(root, "origin.git");
  git(root, "init", "--quiet", "--bare", origin);
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "--quiet", "origin", "HEAD:refs/heads/main");
  git(repo, "fetch", "--quiet", "origin");
  fakeCli(bin, "mise", 'exit "${FAKE_MISE_RC:-0}"');
  // issue view は FAKE_GH_URL を出し、FAKE_GH_RC で終わる。
  fakeCli(bin, "gh", 'printf \'%s\\n\' "$FAKE_GH_URL"; exit "${FAKE_GH_RC:-0}"');
  // reference list は FAKE_REFS を出し、tab create は FAKE_TAB_RC で終わる。
  fakeCli(
    bin,
    "orca",
    [
      'case "$1 $2" in',
      '  "reference list") printf \'%s\' "$FAKE_REFS"; exit "${FAKE_REFS_RC:-0}" ;;',
      '  "tab create") exit "${FAKE_TAB_RC:-0}" ;;',
      "esac",
    ].join("\n"),
  );
  return { root, repo, bin, log: join(root, "calls.log") };
}

type Repo = ReturnType<typeof makeRepo>;

type Ref = { provider: string; type: string; url?: string; number?: number };

// createdAt は Orca がワークスペースを作った時刻（ミリ秒）。デフォルトは今で、ブランチを作った直後に当たる。
// createdWithAgent と comment は、画面でエージェントを選んで注記を書いたときの値。setup.sh が使わないことを確かめるために入れる。
function refs(items: Ref[], fields: { createdAt?: number | null } = {}) {
  const worktree = {
    createdAt: Date.now(),
    createdWithAgent: "claude",
    comment: "注記",
    ...fields,
  };
  return JSON.stringify({ ok: true, result: { worktree, references: items } });
}

function run(fx: Repo, env: NodeJS.ProcessEnv = {}) {
  const res = runScript(script, {
    cwd: fx.root,
    bin: fx.bin,
    worktree: fx.repo,
    env: {
      ORCA_CLI_COMMAND: join(fx.bin, "orca"),
      FAKE_LOG: fx.log,
      FAKE_REFS: refs([ISSUE_REF]),
      ...env,
    },
  });
  const calls = existsSync(fx.log) ? readFileSync(fx.log, "utf8") : "";
  return { ...res, calls };
}

function current(fx: Repo): string {
  return git(fx.repo, "branch", "--show-current").trim();
}

test("Issue が紐付いていれば、Orca のブランチを消して detached HEAD にし、Issue をタブで開き、エージェントは起動しない", () => {
  const fx = makeRepo();
  const head = git(fx.repo, "rev-parse", "HEAD");
  const res = run(fx);
  expect(res.status, res.out).toBe(0);
  expect(res.calls).toContain("mise trust");
  expect(res.calls).toContain("mise install");
  expect(res.calls).toContain("mise exec -- pnpm install --frozen-lockfile");
  expect(localBranches(fx.repo)).toEqual([]);
  expect(current(fx)).toBe("");
  expect(git(fx.repo, "rev-parse", "HEAD")).toBe(head);
  // エージェントを起動する orca のコマンドは 1 つではないので、呼んだ orca のコマンドの全体を比べる。
  expect(res.calls.split("\n").filter((line) => line.startsWith("orca "))).toEqual([
    `orca reference list --worktree path:${fx.repo} --json`,
    `orca tab create --url ${ISSUE_URL} --worktree path:${fx.repo} --json`,
  ]);
});

test("GitHub の Issue が無く PR だけが紐付いていれば、ブランチを残し、タブを開かない", () => {
  const fx = makeRepo();
  const res = run(fx, {
    FAKE_REFS: refs([{ provider: "github", type: "pr", url: "https://github.com/o/r/pull/3" }]),
  });
  expect(res.status, res.out).toBe(0);
  expect(current(fx)).toBe("orca/initial");
  expect(res.calls).not.toContain("tab create");
});

test("Issue が複数紐付いていれば、最初の Issue だけを開く", () => {
  const fx = makeRepo();
  const res = run(fx, {
    FAKE_REFS: refs([
      ISSUE_REF,
      { provider: "github", type: "issue", url: "https://github.com/o/r/issues/13" },
    ]),
  });
  expect(res.status, res.out).toBe(0);
  expect(res.calls.match(/tab create/g)).toHaveLength(1);
  expect(res.calls).toContain(ISSUE_URL);
});

test("紐付きを取得できなければ、ブランチを残し、警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告");
  expect(current(fx)).toBe("orca/initial");
  expect(res.calls).not.toContain("tab create");
});

test("紐付きの出力を JSON として読めなければ、ブランチを残し、警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: "not json" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告");
  expect(current(fx)).toBe("orca/initial");
  expect(res.calls).not.toContain("tab create");
});

test("タブを開けなくても、ブランチは消し、警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_TAB_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告");
  expect(localBranches(fx.repo)).toEqual([]);
});

test.each([
  [
    "remote に無い commit を持つブランチ",
    // reflog が 1 件のブランチにして、remote に無い commit の判定だけで残ることを確かめる。
    (fx: Repo) => {
      git(fx.repo, "commit", "--quiet", "--allow-empty", "-m", "local");
      git(fx.repo, "checkout", "--quiet", "-b", "local-work");
    },
  ],
  [
    "作った後に動かしたブランチ",
    // reflog が 3 件になる。remote に無い commit は残らない。
    (fx: Repo) => {
      git(fx.repo, "commit", "--quiet", "--allow-empty", "-m", "moved");
      git(fx.repo, "reset", "--quiet", "--hard", "HEAD~1");
    },
  ],
  [
    "upstream を持たずに origin へ push したブランチ",
    (fx: Repo) => {
      git(fx.repo, "push", "--quiet", "origin", "orca/initial");
      git(fx.repo, "fetch", "--quiet", "origin");
    },
  ],
  [
    "upstream を持つブランチ",
    // origin に同じ名前のブランチを作らずに upstream を持たせ、upstream の判定だけで残ることを確かめる。
    (fx: Repo) => git(fx.repo, "branch", "--quiet", "--set-upstream-to=origin/main"),
  ],
  [
    "追跡先の参照が消えた upstream の設定を持つブランチ",
    // upstream を設定してから追跡先の参照を消す（[gone] の状態）。@{upstream} は解決できないが、設定は残る。
    (fx: Repo) => {
      git(fx.repo, "push", "--quiet", "origin", "HEAD:refs/heads/gone");
      git(fx.repo, "fetch", "--quiet", "origin");
      git(fx.repo, "branch", "--quiet", "--set-upstream-to=origin/gone");
      git(fx.repo, "update-ref", "-d", "refs/remotes/origin/gone");
    },
  ],
])("Issue が紐付いていても、%s なら残す", (_name, setup) => {
  const fx = makeRepo();
  setup(fx);
  const before = current(fx);
  const res = run(fx);
  expect(res.status, res.out).toBe(0);
  expect(current(fx)).toBe(before);
  expect(localBranches(fx.repo)).toContain(before);
});

test.each([
  ["ワークスペースより 5 分以上前に作られたブランチ", Date.now() + 3600_000],
  ["ワークスペースを作った時刻が無い", null],
])("Issue が紐付いていても、%s なら残す", (_name, createdAt) => {
  const fx = makeRepo();
  const res = run(fx, {
    FAKE_REFS: refs([ISSUE_REF], { createdAt }),
  });
  expect(res.status, res.out).toBe(0);
  expect(current(fx)).toBe("orca/initial");
  expect(res.calls).toContain("tab create");
});

test("detached HEAD で作られていれば、ブランチを消さずに Issue を開く", () => {
  const fx = makeRepo();
  git(fx.repo, "checkout", "--quiet", "--detach");
  const res = run(fx);
  expect(res.status, res.out).toBe(0);
  expect(localBranches(fx.repo)).toEqual(["orca/initial"]);
  expect(res.calls).toContain("tab create");
});

test("依存を入れられなければ、0 以外で終わり、ブランチを残し、タブを開かない", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_MISE_RC: "1" });
  expect(res.status, res.out).not.toBe(0);
  expect(current(fx)).toBe("orca/initial");
  expect(res.calls).not.toContain("orca");
});

test("jq が無ければ、依存を入れずに 0 以外で終わり、ブランチを残し、タブを開かない", () => {
  const fx = makeRepo();
  const res = run(fx, pathWithOnlyBash(fx.bin));
  expect(res.status, res.out).toBe(1);
  expect(res.out).toContain("jq が無い");
  expect(current(fx)).toBe("orca/initial");
  expect(res.calls).toBe("");
});

test("Issue の参照が url を持たなければ、番号から gh で URL を取ってタブで開き、ブランチを消す", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: refs([ISSUE_REF_WITHOUT_URL]), FAKE_GH_URL: ISSUE_URL });
  expect(res.status, res.out).toBe(0);
  expect(res.calls).toContain("gh issue view 12 --json url --jq .url");
  expect(res.calls).toContain(`orca tab create --url ${ISSUE_URL} --worktree path:${fx.repo}`);
  expect(localBranches(fx.repo)).toEqual([]);
});

test("url が無く gh でも URL を取れなければ、ブランチは消し、タブを開かずに警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: refs([ISSUE_REF_WITHOUT_URL]), FAKE_GH_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告");
  expect(localBranches(fx.repo)).toEqual([]);
  expect(res.calls).not.toContain("tab create");
});
