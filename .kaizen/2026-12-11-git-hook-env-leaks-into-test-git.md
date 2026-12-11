---
date: 2026-12-11
type: other
priority: high
status: applied
applied-to:
  - scripts/vitest-setup.ts
  - scripts/vitest-setup.test.ts
  - vite.config.ts
  - scripts/orca/test-support.ts
session: claude-code
---

# git のフックの中では GIT_DIR などが渡されるので、テストやスクリプトが起動する git に引き継がせない

## 事象

Issue #238（PR #240）で、`scripts/orca/*.test.ts`（使い捨てのリポジトリで git と bash スクリプトを実行するテスト）を足し、最初の `git push` をした。

- pre-push（lefthook）の `test` が失敗し、push が止まった。
- 手元で `pnpm test` を流し直すと 143 件すべて通ったので、そのまま原因を追わずに進めかけた。
- 本体を確かめると、次の状態になっていた。
  - primary checkout の `.git/config` の `core.bare` が `true` になり、primary checkout で `git status` が使えなくなった。
  - 作業ブランチに、作者 `t` の空の commit「init」が 14 個積まれた。
- GitHub 側は変わっていなかった。`core.bare` を戻し、空の commit を `git reset --keep` で取り除いた。

## 根本原因

1. なぜ本体が書き換わったか
   - テストの `git init --bare` や `git commit` が、使い捨てのリポジトリではなく、フックを起動したリポジトリに対して走った。
2. なぜそちらに向いたか
   - worktree の中で動く git のフックには、git が `GIT_DIR` を渡す。使い捨てのリポジトリで確かめた結果は次のとおり。
     - 通常の clone の pre-push に渡るのは `GIT_CONFIG_GLOBAL GIT_EDITOR GIT_EXEC_PATH GIT_PREFIX`。
     - worktree の pre-push では、これに `GIT_DIR` が加わる。
   - テストの `spawnSync` は `process.env` をそのまま子プロセスに渡していた。
   - `GIT_DIR` が設定されていると、git は cwd ではなくそのリポジトリを操作する。
3. なぜ手元では起きず、気付けなかったか
   - 手元のシェルには `GIT_DIR` が無い。そのため、同じテストを手で流すと常に通り、フックの中でだけ起きる。
   - push が失敗したとき、失敗した「条件」（フックの中で動いていること）で調べずに、測りやすい手元の実行で「通る」と確かめた。AGENTS.md「調査と実験」の「観測された条件そのもので測る」に反していた。
   - テストの隔離を「一時ディレクトリを cwd にする」ことで成り立つと考え、環境変数による上書きを隔離の条件に入れていなかった ← 根本原因

横断スコープ:

- リポジトリで、テストから子プロセスで git を起動しているのは `scripts/orca/` だけだった（`git grep` で確かめた）。`scripts/preview-url.mjs` も git を起動するが、本体の HEAD を読むためのものでテストではなく、フックからも呼ばれない。
- `GIT_WORK_TREE` / `GIT_INDEX_FILE` / `GIT_OBJECT_DIRECTORY` なども、同じように git の対象を変える。名前で 1 つずつ外すのではなく、`GIT_*` をまとめて外すのが正しい。
- shoji9x9/skills の `scripts/orca/*.test.ts` も同じ形だが、そちらでは起きない（そちらのセッションの回答）。`vitest.config.ts` の `setupFiles` が、`git rev-parse --local-env-vars` の一覧をすべてのテストの前に `process.env` から取り除いているため。このリポジトリの対策は、同じ仕組みを `GIT_*` 全体に広げたものである。

## 提案

テストやフックから起動する子プロセスの git には、親の `GIT_*` を引き継がせない。フックの中で失敗したテストは、手元で流し直すのではなく、フックと同じ環境（`GIT_DIR` など）で調べる。

適用した仕組み:

- `scripts/vitest-setup.ts`（`vite.config.ts` の `test.setupFiles`）: すべてのテストの前に、`process.env` から `GIT_*` を取り除く。子プロセスを起動するテストごとに気を付けなくても効く。
- `scripts/vitest-setup.test.ts`: `GIT_*` が残っていないことを確かめる。`GIT_DIR` を付けてセットアップを外すと落ちることを確かめた。
- `scripts/orca/test-support.ts`: 子プロセスの環境から `GIT_*` を取り除き、`GIT_CONFIG_GLOBAL=/dev/null`・`GIT_CONFIG_NOSYSTEM=1` を付ける（多重の防御）。

効果の確認（ダミーのリポジトリの `GIT_DIR`・`GIT_WORK_TREE`・`GIT_INDEX_FILE` を付けて `vitest run scripts` を実行）:

| 条件                                          | テスト          | ダミーのリポジトリ |
| --------------------------------------------- | --------------- | ------------------ |
| セットアップなし・test-support の取り除きなし | 48 件失敗       | commit 1 → 16      |
| セットアップあり・test-support の取り除きなし | 97 件すべて成功 | 変化なし           |
| どちらもあり                                  | 97 件すべて成功 | 変化なし           |
