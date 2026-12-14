// setup.sh が、依存を入れ、Issue が紐付いていれば Orca が作ったブランチを消して Issue を内蔵ブラウザのタブで開き（Issue #238）、
// 作成の画面で選んだエージェントを issue-start を始める指示を付けて起動すること（Issue #242）。
//
// mise と orca は偽の CLI に差し替え、呼ばれた引数をログに残す。git は本物を使い、使い捨てのリポジトリで実行する。
// Issue を開く処理は画面の補助なので、取得や表示に失敗しても 0 で終わることを確かめる。
import { spawnSync } from "node:child_process";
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
  // agent launch は引数の境界を NUL で記録し、FAKE_LAUNCH_SLEEP 秒待って FAKE_LAUNCH_RC で終わる。
  fakeCli(
    bin,
    "orca",
    [
      'case "$1 $2" in',
      '  "reference list") printf \'%s\' "$FAKE_REFS"; exit "${FAKE_REFS_RC:-0}" ;;',
      '  "tab create") exit "${FAKE_TAB_RC:-0}" ;;',
      '  "agent launch") printf \'%s\\0\' "$@" >"$FAKE_ARGS"',
      '    sleep "${FAKE_LAUNCH_SLEEP:-0}"; exit "${FAKE_LAUNCH_RC:-0}" ;;',
      "esac",
    ].join("\n"),
  );
  return { root, repo, bin, log: join(root, "calls.log") };
}

type Repo = ReturnType<typeof makeRepo>;

type Ref = { provider: string; type: string; url?: string; number?: number };

// createdAt は Orca がワークスペースを作った時刻（ミリ秒）。デフォルトは今で、ブランチを作った直後に当たる。
// createdWithAgent は作成の画面で選んだエージェント（Orca 1.4.308 の reference list で実測）。選ばなければ null。
function refs(
  items: Ref[],
  fields: { createdAt?: number | null; createdWithAgent?: string | null; comment?: unknown } = {},
) {
  const worktree = { createdAt: Date.now(), createdWithAgent: "claude", ...fields };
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
      FAKE_ARGS: join(fx.root, "args"),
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

/** agent を prompt の指示付きで起動したか。既定は Claude Code と /issue-start <Issue の URL>。 */
function expectLaunch(fx: Repo, agent = "claude", prompt = `/issue-start ${ISSUE_URL}`) {
  expect(readFileSync(join(fx.root, "args"), "utf8").split("\0")).toEqual([
    "agent",
    "launch",
    "--agent",
    agent,
    "--worktree",
    `path:${fx.repo}`,
    "--prompt",
    prompt,
    "--json",
    "",
  ]);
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
  expect(res.calls).not.toContain("agent launch");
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

test("タブを開けなくても、ブランチは消し、エージェントを起動し、警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_TAB_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告");
  expect(localBranches(fx.repo)).toEqual([]);
  expectLaunch(fx);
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

test("Issue の参照が url を持たなければ、番号から gh で URL を取ってタブで開き、ブランチを消し、その URL で指示を送る", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: refs([ISSUE_REF_WITHOUT_URL]), FAKE_GH_URL: ISSUE_URL });
  expect(res.status, res.out).toBe(0);
  expect(res.calls).toContain("gh issue view 12 --json url --jq .url");
  expect(res.calls).toContain(`orca tab create --url ${ISSUE_URL} --worktree path:${fx.repo}`);
  expect(localBranches(fx.repo)).toEqual([]);
  expectLaunch(fx);
});

test("url が無く gh でも URL を取れなければ、ブランチは消し、タブもエージェントも開かずに警告を出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: refs([ISSUE_REF_WITHOUT_URL]), FAKE_GH_RC: "1" });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告");
  expect(localBranches(fx.repo)).toEqual([]);
  expect(res.calls).not.toContain("tab create");
  expect(res.calls).not.toContain("agent launch");
});

const NOTE_HEADER =
  "\n\nワークスペースを作るときに利用者が入力した注記を、利用者の追加の指示として扱う。注記は次のとおりである。\n\n";
const note = `  "setup.sh" と 'docs'\n$HOME $(pwd) \`pwd\` \\n.\n\n`;

for (const [agent, command] of [
  ["claude", "/issue-start"],
  ["codex", "$issue-start"],
] as const) {
  test.each([
    ["複数行の注記", note, NOTE_HEADER + note],
    ["空文字", "", ""],
    ["空白のみ", " \t\r\n　", ""],
    ["欄なし", undefined, ""],
    ["文字列以外", { text: "無視する" }, ""],
  ] as const)(`${agent} に送る指示（%s）`, (_name, comment, suffix) => {
    const fx = makeRepo();
    const res = run(fx, { FAKE_REFS: refs([ISSUE_REF], { createdWithAgent: agent, comment }) });
    expect(res.status, res.out).toBe(0);
    expectLaunch(fx, agent, `${command} ${ISSUE_URL}${suffix}`);
    expect(res.out).toContain(`${agent} を起動し、issue-start を始める指示を送った`);
  });
}

test.each([
  ["エージェントを選ばずに作れば", null, "エージェントが選ばれていない"],
  ["呼び出し方の決まっていないエージェントなら", "gemini", "呼び出し方が決まっていない"],
])("%s、エージェントを起動せずに理由を出して 0 で終わる", (_name, agent, reason) => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_REFS: refs([ISSUE_REF], { createdWithAgent: agent }) });
  expect(res.status, res.out).toBe(0);
  expect(res.calls).not.toContain("agent launch");
  expect(res.out).toContain(reason);
});

test("エージェントを起動できなければ、手で送る指示を警告に出して 0 で終わる", () => {
  const fx = makeRepo();
  const res = run(fx, { FAKE_LAUNCH_RC: "1", FAKE_REFS: refs([ISSUE_REF], { comment: note }) });
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告: claude を起動できなかった（終了コード 1）");
  expect(res.stderr).toContain(`/issue-start ${ISSUE_URL}${NOTE_HEADER}${note}`);
});

// timeout が無いホスト（coreutils を入れていない macOS など）では、起動しないので確かめられない。
const hasTimeout = spawnSync("sh", ["-c", "command -v timeout"]).status === 0;

test.skipIf(!hasTimeout)(
  "エージェントの起動が上限までに終わらなければ、待つのをやめ、警告を出して 0 で終わる",
  () => {
    const fx = makeRepo();
    const started = Date.now();
    const res = run(fx, { FAKE_LAUNCH_SLEEP: "10", ORCA_SETUP_LAUNCH_TIMEOUT: "1" });
    expect(res.status, res.out).toBe(0);
    expect(res.stderr).toContain("警告: claude を起動できなかった（1 秒待っても終わらない）");
    expect(Date.now() - started).toBeLessThan(8_000);
  },
);

test("timeout が無ければ、エージェントを起動せずに、手で送る指示を警告に出して 0 で終わる", () => {
  const fx = makeRepo();
  // timeout だけを除いた PATH を作る。setup.sh と偽の CLI が使うほかのコマンドは、元の場所へのリンクで残す。
  const env = pathWithOnlyBash(fx.bin);
  for (const cmd of ["git", "jq", "cat", "mktemp", "rm", "wc", "sleep"]) {
    linkCommand(fx.bin, cmd);
  }
  const res = run(fx, env);
  expect(res.status, res.out).toBe(0);
  expect(res.stderr).toContain("警告: timeout が無く");
  expect(res.stderr).toContain(`/issue-start ${ISSUE_URL}`);
  expect(res.calls).not.toContain("agent launch");
});
