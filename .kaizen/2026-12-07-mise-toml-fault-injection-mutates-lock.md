---
date: 2026-12-07
type: doc
priority: medium
status: pending
applied-to: []
session: claude-code
---

# mise.toml を書き換える故障注入は mise 経由で実行せず、mise.lock も退避対象に含める

## 事象

Issue #226 で `pnpm check:tool-version` の故障注入を本体の作業ツリーで行った。
`mise.toml` の `viteplus` を未導入の `1.9.0` に書き換え、`mise exec -- ./node_modules/.bin/tsx ...` で実行した。

- `mise exec` が `viteplus@1.9.0` を自動導入した。
- `mise exec` は続けて `mise lock` を走らせ、`mise.lock` の viteplus を 1.9.0 に書き換えた。
- 1.9.0 は公開から 7 日未満で、`minimum_release_age` を満たさない版だった。
- 退避・復元の対象は `package.json` / `mise.toml` / `pnpm-lock.yaml` だけだった。
  - 復元後の `sha1sum -c` は OK を返し、`mise.lock` の汚染は見えなかった。
  - 直後の出力に `mise lock viteplus@1.9.0` が出ていたので気付き、`mise lock` で戻した。
  - 未成熟版のアンインストールも必要になった。
- 意図した「未導入」の条件も成立していなかった。自動導入で導入済みになっていたため、測りたかった失敗経路（`mise where` の失敗）は通っていない。
  - 自動導入を `MISE_AUTO_INSTALL=false MISE_EXEC_AUTO_INSTALL=false` で止め、mise を介さず node を直接起動して測り直した。

## 根本原因

1. なぜ `mise.lock` が汚れたか
   - 書き換えた `mise.toml` を、mise 経由のコマンドに読ませた。
   - `mise exec` は設定の未導入ツールを導入し、lock を更新する。
2. なぜ mise 経由で実行したか
   - `mise exec` を「設定を読んでツールを PATH に載せるだけ」と扱い、書き込み（導入・lock 更新）を持つ操作だと考えなかった。
   - 年齢ゲートも、明示した pin には効かなかった。
3. なぜ退避で防げなかったか
   - 退避対象を「手で書き換えるファイル」から決め、「実行するコマンドが書き換え得るファイル」から決めていなかった。
   - AGENTS.md「調査と実験」には `mise -C` の cwd の罠と `git status` の確認がある。
   - しかし「mise の設定を変えた状態で mise 経由のコマンドを走らせると、導入と lock 更新が起きる」ことは書かれていない ← 根本原因

横断スコープ:

- `mise.toml` を書き換える実験すべてで同じことが起きる（node・pnpm 等の版を変える比較も含む）。
- 退避の照合（`sha1sum -c`）は、対象に入れたファイルしか見ない。
  - ここは「操作の成立確認」と同型の盲点になる。照合の対象外のファイルの変化は「変化なし」として素通りする。
  - 最終確認は `git status`（全ファイル）で行うべきだった。

## 提案

AGENTS.md「調査と実験」の隔離の箇条（`mise -C` の例の隣）に、次を追記する。

- `mise.toml` を書き換えて試すときは、対象コマンドを mise 経由（`mise exec` / shims / `pnpm run`）で起動しない。
  - `mise which <tool>` で実体のパスを先に取り、直接起動する。
  - あわせて `MISE_AUTO_INSTALL=false MISE_EXEC_AUTO_INSTALL=false` を付ける。
  - mise 経由だと未導入版の自動導入と `mise.lock` の書き換えが起き、「未導入」という条件そのものも崩れる。
- 退避対象は「書き換えるファイル」ではなく、「走らせるコマンドが書き換え得るファイル」（`mise.lock` / `pnpm-lock.yaml` を含む）で決める。
  - 復元の確認は、退避対象のハッシュ照合ではなく `git status` / `git diff --stat` で全ファイルを見る。

既存の kaizen `2026-10-12-mise-untrusted-in-copied-dir.md` / `2026-11-16-compare-tool-versions-via-mise-exec.md` と、AGENTS.md の同じ箇所で統合を検討する。
