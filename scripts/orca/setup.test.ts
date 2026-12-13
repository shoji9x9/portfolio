// setup.sh が、依存を入れ、Issue が紐付いていれば Orca が作ったブランチを消して Issue を内蔵ブラウザのタブで開き（Issue #238）、
// 作成の画面で選んだエージェントを issue-start を始める指示を付けて起動すること（Issue #242）。
//
// mise と orca は偽の CLI に差し替え、呼ばれた引数をログに残す。git は本物を使い、使い捨てのリポジトリで実行する。
// Issue を開く処理は画面の補助なので、取得や表示に失敗しても 0 で終わることを確かめる。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import {
  git,
  linkCommand,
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
  // worktree show は FAKE_WORKTREE を出して FAKE_WORKTREE_RC で終わり、agent launch は FAKE_LAUNCH_SLEEP 秒待って FAKE_LAUNCH_RC で終わる。
  fakeCli(
    bin,
    "orca",
    [
      'case "$1 $2" in',
      '  "reference list") printf \'%s\' "$FAKE_REFS"; exit "${FAKE_REFS_RC:-0}" ;;',
      '  "tab create") exit "${FAKE_TAB_RC:-0}" ;;',
      '  "worktree show") printf \'%s\' "$FAKE_WORKTREE"; exit "${FAKE_WORKTREE_RC:-0}" ;;',
      '  "agent launch") sleep "${FAKE_LAUNCH_SLEEP:-0}"; exit "${FAKE_LAUNCH_RC:-0}" ;;',
      "esac",
    ].join("\n"),
  );
  return { root, repo, bin, log: join(root, "calls.log") };
}

type Repo = ReturnType<typeof makeRepo>;

type Ref = { provider: string; type: string; url?: string; number?: number };

// createdAt は Orca がワークスペースを作った時刻（ミリ秒）。デフォルトは今で、ブランチを作った直後に当たる。
function refs(items: Ref[], createdAt: number | null = Date.now()) {
  return JSON.stringify({ ok: true, result: { worktree: { createdAt }, references: items } });
}

// Orca 1.4.302 の worktree show の形のうち、setup.sh が読む項目だけ（shoji9x9/quipcam#224 で実測）。
function worktree(createdWithAgent: string | null) {
  return JSON.stringify({ ok: true, result: { worktree: { createdWithAgent } } });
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
      FAKE_WORKTREE: worktree("claude"),
      ...env,
    },
  });
  const calls = existsSync(fx.log) ? readFileSync(fx.log, "utf8") : "";
  return { ...res, calls };
}

function current(fx: Repo): string {
  return git(fx.repo, "branch", "--show-current").trim();
}

test("Issue が紐付いていれば、Orca のブランチを消して detached HEAD にし、Issue をタブで開く", () => {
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
  expect(res.calls).toContain(`orca tab create --url ${ISSUE_URL} --worktree path:${fx.repo}`);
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
    FAKE_REFS: refs([ISSUE_REF], createdAt),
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

function launchCall(fx: Repo, agent: string, prompt: string): string {
  return `orca agent launch --agent ${agent} --worktree path:${fx.repo} --prompt ${prompt} --json`;
}

test.each([
  ["Claude Code", "claude", `/issue-start ${ISSUE_URL}`],
  ["Codex", "codex", `$issue-start ${ISSUE_URL}`],
])(
  "%s を選んで作れば、そのエージェントを issue-start の指示付きで起動する",
  (_name, agent, prompt) => {
    const fx = makeRepo();
    const res = run(fx, { FAKE_WORKTREE: worktree(agent) });
    expect(res.status, res.out).toBe(0);
    expect(res.calls).toContain(`orca worktree show --worktree path:${fx.repo} --json`);
    expect(res.calls.split("\n")).toContain(launchCall(fx, agent, prompt));
    expect(res.out).toContain(`${agent} を起動し、issue-start を始める指示を送った`);
  },
);

test("タブを開けなくても、エージェントは起動する", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_TAB_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.calls.split("\n")).toContain(launchCall(fx, "claude", `/issue-start ${ISSUE_URL}`));
});

test("Issue の参照が url を持たなければ、gh で取った URL で指示を送る", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: refs([ISSUE_REF_WITHOUT_URL]), FAKE_GH_URL: ISSUE_URL });
  expect(res.status, res.out).toBe(0);
  expect(res.calls.split("\n")).toContain(launchCall(fx, "claude", `/issue-start ${ISSUE_URL}`));
});

test.each([
  [
    "エージェントを選ばずに作れば",
    { FAKE_WORKTREE: worktree(null) },
    "エージェントが選ばれていない",
  ],
  [
    "呼び出し方の決まっていないエージェントなら",
    { FAKE_WORKTREE: worktree("gemini") },
    "呼び出し方が決まっていない",
  ],
  ["作ったエージェントを取得できなければ", { FAKE_WORKTREE_RC: "1" }, "エージェントを取得できない"],
  [
    "worktree show の出力を JSON として読めなければ",
    { FAKE_WORKTREE: "not json" },
    "エージェントを取得できない",
  ],
  [
    "Issue が紐付いていなければ",
    { FAKE_REFS: refs([]) },
    "issue-start を始めるエージェントも起動しない",
  ],
  [
    "url が無く gh でも URL を取れなければ",
    { FAKE_REFS: refs([ISSUE_REF_WITHOUT_URL]), FAKE_GH_RC: "1" },
    "issue-start を始めるエージェントも起動しない",
  ],
])("%s、エージェントを起動せずに理由を出して 0 で終わる", (_name, env, reason) => {
  const fx = makeRepo();
  const res = run(fx, env);
  expect(res.status, res.out).toBe(0);
  expect(res.calls).not.toContain("agent launch");
  expect(res.out).toContain(reason);
});

test("エージェントを起動できなければ、手で送る指示を警告に出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_LAUNCH_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告: claude を起動できなかった（終了コード 1）");
  expect(res.stderr).toContain(`/issue-start ${ISSUE_URL}`);
});

test("エージェントの起動が上限までに終わらなければ、待つのをやめ、警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const started = Date.now();
  const res = run(fx, { FAKE_LAUNCH_SLEEP: "10", ORCA_SETUP_LAUNCH_TIMEOUT: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告: claude を起動できなかった（1 秒待っても終わらない）");
  expect(Date.now() - started).toBeLessThan(8_000);
});

test("timeout が無ければ、警告を出し、上限を置かずにエージェントを起動する", () => {
  const fx = makeRepo();
  // timeout だけを除いた PATH を作る。setup.sh が使うほかのコマンドは、元の場所へのリンクで残す。
  const env = pathWithOnlyBash(fx.bin);
  for (const cmd of ["git", "jq", "cat", "mktemp", "rm", "wc", "sleep"]) {
    linkCommand(fx.bin, cmd);
  }
  const res = run(fx, env);
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告: timeout が無い");
  expect(res.calls.split("\n")).toContain(launchCall(fx, "claude", `/issue-start ${ISSUE_URL}`));
});
