# 品質チェック一覧

このプロジェクトで実行する静的解析・検査ツールと、実行タイミング（pre-commit / pre-push / CI）・
対象ファイルの一覧。設定の実体は各ツールの設定ファイル（`oxlint.config.ts` / `oxfmt.config.ts` /
`knip.ts` / `.markdownlint-cli2.mjs` / `lefthook.yml` / `.github/workflows/`）を参照。

## 実行タイミングの方針

- **pre-commit**: staged（変更）ファイル中心で高速に回す（lefthook）。
- **pre-push**: プロジェクト全体の重い検査（型・テスト・健全性・Actions 検査）。
- **CI**: 全体を多層で検査する。独立した検査群は並列ジョブに分割する。

## ツール × ステージ × 対象ファイル

| ツール                         | 目的                             | pre-commit               | pre-push | CI                                         | 対象ファイル                                                                                                                         |
| ------------------------------ | -------------------------------- | ------------------------ | -------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| oxfmt                          | 整形                             | ✓ staged（自動再 stage） | –        | ✓ `format:check` 全体                      | `*.{js,cjs,mjs,jsx,ts,cts,mts,tsx,json,jsonc,css,md,yaml,yml,html}`（`.agents`/`.claude`・生成物・`pnpm-lock.yaml`・`.config` 除外） |
| oxlint（type-aware）           | 静的解析・循環的複雑度           | ✓ staged                 | –        | ✓ `lint` 全体                              | `*.{js,cjs,mjs,jsx,ts,cts,mts,tsx}`（vendored 除外）                                                                                 |
| Tailwind canonical 検査        | 非 canonical クラス名の検出      | ✓ 全体（関連 staged 時） | –        | ✓ `lint` 内                                | oxlint と同じ `*.{js,cjs,mjs,jsx,ts,cts,mts,tsx}`（vendored・生成物等を除外）                                                        |
| markdownlint-cli2              | Markdown 検査                    | ✓ staged                 | –        | ✓ 全体                                     | `*.md`（vendored 除外）                                                                                                              |
| shfmt                          | シェル整形                       | ✓ staged                 | –        | ✓ `lint:sh` 内                             | `*.{sh,bash}`                                                                                                                        |
| shellcheck                     | シェル静的解析                   | ✓ staged                 | –        | ✓ `lint:sh` 内                             | `*.{sh,bash}`                                                                                                                        |
| gitleaks                       | 秘密情報検出                     | ✓ staged 差分            | –        | ✓ `secret-scan`（全履歴 `fetch-depth: 0`） | git 差分 / 全履歴                                                                                                                    |
| knip                           | 未使用 files/deps/exports        | ✓ 全体（関連 staged 時） | –        | ✓ 全体                                     | `src` / `functions` / `e2e` / `scripts` / `seed` / `playwright.config.ts`（CLI は entry として宣言）                                 |
| jscpd                          | コピー&ペースト検出              | ✓ 全体（関連 staged 時） | –        | ✓                                          | `src` / `functions` / `e2e`（`*.test.*` / `*.spec.*` / vendored は除外）                                                             |
| check-node-version-parity.ts   | Node 実行環境と型の整合          | ✓ 全体（関連 staged 時） | –        | ✓                                          | `mise.toml` / `package.json`                                                                                                         |
| check-tool-version-parity.ts   | mise と package.json の版の一致  | ✓ 全体（関連 staged 時） | –        | ✓                                          | `mise.toml` / `package.json` / 導入済み viteplus の `package.json`                                                                   |
| mise.lock 整合検査             | ツール解決の固定漏れ検出         | –                        | –        | ✓（`ci.yml` の `check`）                   | `mise.toml` / `mise.lock`                                                                                                            |
| commitlint                     | コミットメッセージ規約           | ✓ commit-msg             | –        | –                                          | コミットメッセージ                                                                                                                   |
| tsc                            | 型検査                           | –                        | ✓ 全体   | ✓                                          | tsconfig 対象（`src` / `functions` / `e2e`＋`playwright.config.ts` / 各 config・`scripts`・`seed`）                                  |
| vitest                         | テスト                           | –                        | ✓ 全体   | ✓                                          | `src/**` / `functions/**` / `seed/**` / `scripts/**` / `vite/**` の `*.{test,spec}.{ts,tsx}`（`e2e` は対象外）                       |
| Playwright（パリティスイート） | 現行／新側の等価性検証           | –                        | –        | –（手動実行）                              | `e2e/parity/**/*.spec.ts`                                                                                                            |
| Playwright（Preview smoke）    | 実 API・画像・ブラウザー表示確認 | –                        | –        | ✓ Preview デプロイ直後                     | `e2e/preview/**/*.spec.ts`                                                                                                           |
| react-doctor (`react:doctor`)  | React 健全性                     | –                        | ✓ 全体   | ✓                                          | `src`                                                                                                                                |
| actionlint / ghalint / pinact  | Actions 検査・SHA ピン           | –                        | ✓ 全体   | ✓（`actions-lint.yml`）                    | `.github/workflows/**`                                                                                                               |
| pnpm audit signatures          | レジストリ署名検証               | –                        | –        | ✓（`supply-chain`）                        | 依存全体                                                                                                                             |
| pnpm peers check               | peer 不一致検出                  | –                        | –        | ✓（`ci.yml` の `check`）                   | 依存全体                                                                                                                             |
| check-licenses.ts              | ライセンス（GPL/AGPL/SSPL 拒否） | –                        | –        | ✓（`supply-chain`）                        | 依存全体（`pnpm licenses`）                                                                                                          |
| Dependency Review              | 依存差分の脆弱性・ライセンス     | –                        | –        | ✓（全 PR）                                 | 依存差分（npm / GitHub Actions）                                                                                                     |

## CI ジョブ構成

- `ci.yml`: `check` ジョブが mise セットアップ直後に `mise.lock` の整合を検査してから、各チェック
  （format/lint/typecheck/test/build/knip/jscpd/check:node-version/react:doctor/署名検証/peer 検査/ライセンス）を
  **ネイティブの step 並列（`parallel:`）** で実行し、`secret-scan` ジョブ（全履歴 gitleaks）を並列実行。
  ※ `parallel:` は actionlint 未対応のため `.github/actionlint.yaml` で ci.yml のみ該当メッセージを ignore。
- `actions-lint.yml`: `actionlint` + `ghalint` + `pinact --check`（`.github/workflows/**` 変更時）。
- `outdated.yml`: 週次で `mise outdated` を検出し Issue で通知。minor/patch とメジャーを節に分けて両方通知する
  （メジャーを落とすと Dependabot だけがメジャー PR を出す非対称な状態になり、対で上げるべき依存の片側しか届かない）。
- `ignored-advisories.yml`: 週次で `pnpm-workspace.yaml` の `auditConfig.ignoreGhsas` の各 advisory を GitHub Advisory Database で引き、
  修正版の公開または取り下げを Issue で通知する。pnpm が読んだ一覧とファイルの記載数が食い違うか、API が失敗したらジョブを失敗させる。
  記載が 0 件だと件数照合は pnpm の設定キーの変化を落とせないため、ダミーを 1 件書いた一時設定を `pnpm -C` で読ませる自己検査を先に行う
  （pnpm を上げるたびの手作業の実測は不要）。
- `dependency-review.yml`: 全 PR の依存差分（npm / GitHub Actions）の既知脆弱性・拒否ライセンスを検査する。拒否ライセンスは `.github/license-policy.json` を正本としてローカル検査と共有する。
- `dependabot-automerge.yml`: Dependabot PR が自動マージの対象で、CI と Dependency Review を通過したかを読み取り権限だけで判定する。
- `dependabot-automerge-merge.yml`: 判定を通過した PR を merge commit で自動マージする。`workflow_run` により main の定義で動き、
  PR 側の定義や更新後の Action に書き込み権限を渡さない。検査・自動マージ・本番デプロイのワークフローを変更する PR は自動マージしない
  （対象と理由は [dependency-policy.md](dependency-policy.md)「Dependabot の自動マージ」）。
  `GITHUB_TOKEN` によるマージは `push` のワークフローを起動しないので、マージの成功後に `ci.yml` と `deploy.yml` を `workflow_dispatch` で `main` に対して起動する。
  起動に失敗したら、このワークフローを失敗させる。

## パリティスイート（Playwright）の実行

移行の等価性検証（`parity-suite` / `parity-replace` / `parity-diff`）で使う。URL は設定
（`.config/skills/shoji9x9/skills.yml` の `targets`）から解決して環境変数で渡す。設定ファイルに
URL を直書きしない。

```bash
# 新側（local-dev など）に対して全件実行 ＝ 現在の回帰スイート
PARITY_NEW_UI_URL=http://localhost:5173 pnpm exec playwright test --project=new

# 新側ベースラインの採取（.replace/parity/<slug>/new/<target>/ を作り直す）。
# Issue #31 以降はこれが「新側の変更前 vs 変更後」の比較基準になるため、
# 表示内容を変えたら受け入れ後に採り直す。採取ブラウザーの陳腐化ガード（後述）が先に走る。
# PARITY_NEW_TARGET（必須）は採取先の <target>。PARITY_CAPTURE_PASS=noise にすると
# 自己ノイズ用の 2 回目（noise-pass2/）を採る（既定は baseline）。
PARITY_SLUG=static-page PARITY_NEW_TARGET=local-dev PARITY_NEW_UI_URL=http://localhost:5173 \
  pnpm exec playwright test --project=new-capture
```

**`--project=current` は Issue #31（2026-08-04）以降 green にならない。** 移行完了後のコンテンツ更新で
現行 shoji9x9.github.io を追従させないと決めたため、期待値（ゴールデンデータセット）と現行の表示は
一致しない。現行側の実行・ベースライン再採取は行わず、移行時点の成果物
（`.replace/parity/<slug>/baseline/`）を証跡として凍結する。経緯は
[.replace/features.md](../.replace/features.md)「移行完了後の扱い」。

ブラウザーの導入は `pnpm exec playwright install chromium`（`pnpm install` では入らない）。
CI では実行しない（現行サイト・外部画像 CDN への到達性に依存し、外部要因で不安定になるため）。

### ベースライン採取ブラウザーの陳腐化ガード

視覚ベースラインは採取に使ったブラウザーの描画結果そのもので、比較する 2 つの採取で Chromium が
食い違うと実装差ではない差分が出る。採取条件は `.replace/parity/<slug>/metadata.json` の
`capture_conditions.browser`（`engine` / `playwright_version` / `browser_version`）に機械可読で
記録し、採取・照合の実行時に実行中のバージョンと突き合わせる（`e2e/parity/lib/browser-version.ts`）。
検査するのは現行側の採取（`baseline.spec.ts`）・強度ゲート（`strength.spec.ts`）と、
新側の採取（`baseline-new.spec.ts`）で、不一致なら採り直しの手順を示して失敗する。

Issue #31 以降、**新側の比較相手は現行側ではなく前回の `baseline-new`** なので、新側でガードが
発火したときの手当ては新側で閉じる（`metadata.json` の記録値を更新 → 新側ベースラインを採り直す）。
現行側を採り直す必要はない。

**この一致を CI で検査してはいけない。** CI に置くと Playwright の更新 PR 自体が赤くなり、
更新のたびに全機能のベースライン再採取を強制することになる。Playwright は通常の依存更新として
上げてよく、再採取のコストは次にパリティ比較を行う機能の分だけ、ガードが告げた時点で払う。

## Preview スモークテスト

Cloudflare Pages の Preview デプロイ直後に `deploy.yml` が自動実行する。パリティスイートの固定レスポンスは
使わず、デプロイ固有 URL に対して実際の Pages Function・LAPRAS 公開ページ・
プレビュー画像を Chromium で確認する。ローカルから同じ確認を行う場合は次のように実行する。

```bash
PREVIEW_UI_URL=<deployment-url> pnpm run test:preview
```

外部ページを利用するため通常の CI には含めず、対象 Preview を作成した `Deploy / Preview` ジョブだけで実行する。

### local-production を検証するとき

`local-production` の `pre_commands` は、v1.30.1 以降、`check_urls` が失敗したときだけ実行される。ソースを変更した後に既存の preview サーバーが稼働している場合は、先に停止してから `local-production` の検証を開始する。これにより `pnpm build` が実行され、古い `dist/` を検証対象にしない。

## Node 実行環境と型の整合検査

Node の実行環境は mise（`mise.toml` の `node`）、型は pnpm（`package.json` の `@types/node`）が管理して
おり、管理主体が分かれている。`tsc -b` は「型と実行環境が一致していること」を検査しないため、型だけ
メジャーを上げると**型検査は通るのに実行時に存在しない API を使える**状態になる。実測: `@types/node`
24 → 26 単独の PR #36 は CI が green だった。

`pnpm check:node-version`（`scripts/check-node-version-parity.ts`）が次の 3 点を検査する。

1. `mise.toml` の `node` / `engines.node` / `@types/node` の**メジャーが一致**すること
2. mise が入れる Node が `engines.node` の下限を**満たす**こと
3. `@types/node` の minor が mise の Node の minor を**超えない**こと（片側の制約）

patch は比較しない。`@types/node` の patch は DefinitelyTyped 側の型修正で Node の patch リリースとは
対応しないため。形式は `engines.node` が `>=<x>.<y>.<z>`、`@types/node` が `^<x>.<y>.<z>` に固定されて
いる（形式が違えば検査自身が失敗して知らせる）。参照するのは `package.json` の宣言範囲であり
`pnpm-lock.yaml` の解決済みバージョンではない。Dependabot は範囲ごと書き換えるので更新 PR は捕まえられるが、
lockfile だけが更新される経路（`pnpm update` 等）は対象外。

### 3 を等値ではなく片側にする理由

`@types/node` の minor は Node の minor の API 追加を追う。2026-08-03 の実測（26.0.0 と 26.1.1 の
`.d.ts` 差分と、mise で両 Node を入れて確認）:

| API                                  | Node 26.0.0                     | Node 26.5.0        | `@types/node` 26.1.1 の型 |
| ------------------------------------ | ------------------------------- | ------------------ | ------------------------- |
| `crypto.randomUUIDv7`                | `undefined`                     | `function`         | あり                      |
| `diagnostics_channel.boundedChannel` | `undefined`                     | `function`         | あり                      |
| `node:ffi`                           | `--experimental-ffi` 自体が無い | フラグ付きで利用可 | あり（新規 `ffi.d.ts`）   |

`@types/node` 26.1.1 の型で `randomUUIDv7` を呼ぶコードは `tsc` を通り、Node 26.0.0 では
`SyntaxError: The requested module 'node:crypto' does not provide an export named 'randomUUIDv7'` で
落ちる。メジャーの場合と種類が同じ不整合で、粒度が minor なだけ。逆向き（型のマイナーが古い）は使える
API に型が付かないだけで誤った通過は起きないため許容する。この非対称性ゆえに等値ではなく片側にする。

この検査が必要なのは `dependabot-automerge.yml` が `semver-minor` を自動マージ対象にしているため。
`@types/node` の minor 更新 PR は人のレビューを経ずに入り得るので、機械的な歯止めが要る。
型が先行する更新 PR は、`mise.toml` の `node` を同じ PR で上げるまで CI が red のまま残る。

### なぜ型を mise 側へ寄せないか

mise の npm backend が公開するのは PATH 上の実行ファイルだけで、型定義のみのパッケージは TypeScript から
解決できない（`typeRoots` にユーザー固有の絶対パスを書くことになり可搬性がない）。さらに `@types/node` は
`vite` / `vitest` / `cosmiconfig-typescript-loader` の peer dependency、`@types/pngjs` の実依存であり、
node_modules から外すと peer 解決が壊れる。逆方向（pnpm の `use-node-version` でランタイムも pnpm 管理に
する）も、mise が行っている GPG 署名検証と `minimum_release_age` のゲートを失い、かつ pnpm 経由で起動した
コマンドにしか効かないため採らない。したがって「同じ場所で管理する」のではなく「ずれを機械が検出する」。

### 通知経路を片側だけにしない

この不整合が生まれた原因は検査の不在だけではなく、**通知の非対称性**でもある。Dependabot は npm 依存の
メジャー更新 PR を出すのに、`outdated.yml` は mise 管理ツールのメジャー更新を落としていたため、
`@types/node` 26 系の PR だけが届き Node 26 への更新を促す通知は来なかった。対で上げる依存を扱うときは、
**両側から通知が来る状態を保つ**（`@types/node` のメジャーを Dependabot で ignore しない／`outdated.yml`
はメジャーも通知する）。

## mise 管理ツールと package.json の版の一致検査

対になる版を `mise.toml` と `package.json` の複数箇所へ手で書いている組がある。`pnpm check:tool-version`
（`scripts/check-tool-version-parity.ts`）が次の 2 組を**等値**で検査する。

1. pnpm: `mise.toml` の `pnpm`・`packageManager`（`pnpm@<版>`）・`devEngines.packageManager.version`
2. viteplus: mise が導入した vp CLI の `package.json`（`mise where viteplus` 配下の
   `node_modules/vite-plus/package.json`）の `dependencies.vite`・`devDependencies.vite`
   （`npm:@voidzero-dev/vite-plus-core@<版>`）。CLI と core の版は別系統なので、`mise.toml` の版ではなく
   CLI が要求する版と比べる。導入先を読めない（未導入など）場合も、比較せずに失敗する

既存の検査では、どちらも 1 箇所の更新漏れを早く・直接には落とせない。

- pnpm は `devEngines` が `onFail: "warn"` のため、ずれても警告が出るだけでコマンドは成功する
  （実測 2026-11-26 / Issue #219: mise を 12.22.0、`package.json` を 12.18.0 にした状態で
  `pnpm --version` は `[WARN] This project is configured to use 12.18.0 of pnpm` を出して成功した）。
- viteplus は `vp build` が起動前の厳密一致で落とすが（[dependency-policy.md](dependency-policy.md)
  「vite は Vite+ core のエイリアスで管理する」）、CI では最後のほうの Build まで進まないと分からない。

参照するのは宣言だけで、`pnpm-lock.yaml` は見ない（`package.json` との食い違いは CI の
`pnpm install --frozen-lockfile` が落とす）。故障注入（2026-11-26）: `packageManager` だけ、
`devEngines.packageManager.version` だけ、`vite` エイリアスだけをずらした状態で、いずれも exit 1 になる
ことを確認した（`packageManager` のずれは lefthook の `pre-commit` 経路でも確認）。

viteplus 側の故障注入（2026-12-07、Issue #226・viteplus 1.8.0 導入済み）:

| 状態                                                                 | 結果                                            |
| -------------------------------------------------------------------- | ----------------------------------------------- |
| `vite` = core 8.3.8001（対照）                                       | exit 0                                          |
| `vite` = core 1.8.0（旧規則の「CLI と同じ版」）                      | exit 1（CLI が要求するのは 8.3.8001 と報告）    |
| `vite` = core 1.6.0（CLI だけ上げた状態）                            | exit 1（同上）                                  |
| `mise.toml` の `viteplus` = 1.6.0（導入済み・エイリアスは 8.3.8001） | exit 1（CLI 1.6.0 が要求するのは 1.6.0 と報告） |
| `mise.toml` の `viteplus` = 未導入の版（自動導入を無効化して実行）   | exit 1（`mise where` の失敗理由を出して報告）   |

## 新しいファイル種別を追加するときの確認

リポジトリーへ新しい種類のファイル・ディレクトリ（生成物・採取物・CLI・スクリプト・E2E など）を
足したら、品質チェック各ツールの対象範囲を**両方向**で確認してから追加を完了する。ズレは 2 方向で
起きる——「対象にすべきなのに外れている」（テスト・デッドコード検出・型検査）と、「対象にすべきで
ないのに入っている」（生成物の整形）。

- **生成物・採取物は整形・lint の対象外にする**。整形すると生成ツールの出力と食い違い、再生成の
  たびに差分が出る。書式の正本は生成ツールに一本化し、代わりに「再生成しても差分ゼロ」を
  決定論的に検証するテストを置く（例: `seed/data/` と `seed/golden-dataset.test.ts`）。
- **vendored（外部スキル配布物のコピー）は整形・lint・knip の対象外にする**。このリポジトリーで
  修正しない規約のため（例: `e2e/parity/lib/tools/vendor/`）。
- **整形の対象に入れたら、整形後の差分まで確認して完了とする**。自分が書いた形のまま残る前提で
  判断しない。とくに oxfmt の `sortImports` は**コメントを直後の import 文に付随させて一緒に
  並び替える**ため、ファイル冒頭のモジュール説明コメントは「並び替え後に先頭へ来る import」
  （型 import があればその先頭）の直前へ置く。値 import の直前に書くと、その import が型グループの
  後ろへ移る際にコメントも運ばれ、ファイル先頭が `import` 行になる。

- **JS/TS の import 解析を通らない依存は、未使用依存を見るツール「すべて」で確認する**。CSS の
  `url()` や設定ファイルの文字列参照で使う依存は、静的 import が無いため未使用と誤検知される。
  1 つのツールで抑制しても他のツールが同じ理由で落ちる（`inter-ui` は knip で抑制した後に
  react-doctor の pre-push ゲートで再び落ちた）。依存を足したら、未使用依存を見るツールを洗い出して
  まとめて確認する（現状は knip と react-doctor の 2 つ）。抑制するときは実使用の証拠
  （ビルド成果物・テスト）を併記する。

現状の分類:

| 種別                    | 例                             | oxfmt / oxlint | tsc | vitest                    | knip            | jscpd          |
| ----------------------- | ------------------------------ | -------------- | --- | ------------------------- | --------------- | -------------- |
| アプリコード            | `src/`                         | ✓              | ✓   | ✓                         | ✓               | ✓              |
| Pages Functions         | `functions/`                   | ✓              | ✓   | ✓                         | ✓               | ✓              |
| E2E（パリティスイート） | `e2e/`                         | ✓              | ✓   | –                         | ✓               | ✓（spec 除く） |
| CLI スクリプト          | `scripts/`                     | ✓              | ✓   | –                         | ✓（entry 宣言） | –              |
| 生成ツール              | `seed/*.ts`                    | ✓              | ✓   | ✓                         | ✓（entry 宣言） | –              |
| 生成物                  | `seed/data/`                   | –              | –   | –（生成一致テストで担保） | –               | –              |
| 採取物                  | `.replace/parity/`             | –              | –   | –                         | –               | –              |
| vendored ツール         | `e2e/parity/lib/tools/vendor/` | –              | ✓   | –                         | –               | –              |

## 備考

- lint は最初から厳格（ラチェットなし）。検出はすべて error として失敗させる。
- Tailwind canonical 検査は Tailwind 本体の抽出器と `canonicalizeCandidates()` を使う。
  `oxlint-tailwindcss` の事前計算一覧に含まれない動的数値クラスも対象になり、たとえば
  `w-192` は `w-3xl` を提示して失敗する。
  対象 glob と除外パターンは `scripts/oxlint-scope.ts` を oxlint と共有する。
- `.agents/` / `.claude/`（vendored スキル実体）は lint/format 対象外。
- 循環依存は oxlint `import/no-cycle` で検査する（dependency-cruiser は TypeScript 7 未対応のため撤去）。
- 関数の循環的複雑度は oxlint `complexity`（上限 15）で検査する。
