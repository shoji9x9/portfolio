# データ設計（design）

- version: 7
- mode: `static`（設定の `dataset_mode`。実体はリポジトリ内の静的データ）
- base_time: 該当なし（時刻に依存する静的データはない）
- 最終更新: 2026-12-24T17:09:00+09:00
- 現行ソース: なし（version 3 で「現行の再現」から「ポートフォリオの正本」へ役割が変わった。
  version 2 までの出所は `shoji9x9/shoji9x9.github.io` の `b10b54a489fbac94f7bf8beef1a005ffe19ee791`）

## 対象リソース

| リソース                | features.md の機能 |                  件数 | 生成先                | 安定 ID と表示順                                                                  |
| ----------------------- | ------------------ | --------------------: | --------------------- | --------------------------------------------------------------------------------- |
| プロフィール            | `static-page`      |                     4 | `profile.json`        | `occupation` から `education` の順                                                |
| アカウントバッジ        | `static-page`      |                     5 | `badges.json`         | 現行オブジェクトの定義順                                                          |
| 言語バッジ              | `static-page`      |                     9 | `badges.json`         | 現行オブジェクトの定義順（`rust` は `typescript`、`kotlin` は `java` の次へ挿入） |
| フレームワーク等バッジ  | `static-page`      |                    32 | `badges.json`         | 定義順（新規は用途の近い位置へ挿入）                                              |
| 職務経歴                | `static-page`      | 2 社・11 プロジェクト | `careers.json`        | `freelance`、`toyota` と各社内で開始日の降順                                      |
| 製作物                  | `static-page`      |                     5 | `artifacts.json`      | `portfolio`、`recipe-box`、`buzzrigoto`、`qiita-search`、`memo-app`               |
| 自己 PR・資格・希望条件 | `static-page`      |               4・4・1 | `static-content.json` | ページ内の記述順                                                                  |
| LAPRAS                  | `lapras`           |                 1 URL | `lapras.json`         | `publicUrl` のみ。プレビュー本文は gap                                            |

DB・テーブル・外部キーは存在しない。投入先は `dataset_static_paths`（`seed/data/`）で、`seed/golden-dataset.ts` が
検証 → 削除 → 生成の順に実行する（検証に落ちる論理データを生成先へ書き出さないため）。生成物はキー順・インデント・末尾改行を固定した JSON で、
`seed/data/` 配下以外へ書こうとするとツールが停止する（設定由来ゲートの実装）。
生成物は整形の対象外にする（`oxfmt.config.ts` の `ignorePatterns` と `lefthook.yml` の oxfmt ジョブ）。
整形すると生成ツールの出力と食い違い、再生成のたびに差分が出るため、書式の正本は生成ツールに一本化する。
生成物が論理データと一致することは `seed/golden-dataset.test.ts` が検証する（再生成し忘れの検出）。

## 含めたエッジケース

| 観点               | 対応                                                                        |
| ------------------ | --------------------------------------------------------------------------- |
| 空の技術スタック   | `toyota-rideshare` の空配列                                                 |
| 任意項目           | 技術スタックの `comment` の有無、製作物の `article`・`repositoryUrl` の有無 |
| 長い日本語テキスト | 職務・自己 PR・資格・製作物の原文を保持                                     |
| 数値の幅           | チーム人数 1、2、3、4、5、10、15、20、30、50 を保持                         |
| 表示順             | 配列またはオブジェクトの定義順で固定（正本は本ファイルの対象リソース表）    |

## 未カバーの領域と理由

| 未カバーの領域                         | 理由                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| LAPRAS プレビューのタイトル・画像      | `linkpreview.net` の秘密鍵を要する外部レスポンスであり、現行へのアクセス・複製対象外 |
| 外部バッジ画像のバイナリ               | 外部サービスの応答は可変。URL・alt・配置は後続のパリティ検証で扱う                   |
| null、ページネーション、権限・状態遷移 | 現行の静的単一ページに該当するデータモデルがない                                     |

## 値の規律のメモ

- version 2 までは、実データを本番から取得せず、現行リポジトリにコミット済みの公開静的値だけを
  論理データとして再現した。version 3 以降は本人が公開してよいと判断した内容（職務経歴書由来）を正本とする。
- ID は表示文言ではなく、英小文字・数字・ハイフンだけの固定値にした。

## 内容更新の履歴

- 2026-12-24（version 6 → 7、Issue #272）: 製作物へ Android アプリ `buzzrigoto`（バズリゴト）を `recipe-box` の次へ追加した
  （4 → 5 件）。記事を持ち、リポジトリーは非公開のため `repositoryUrl` を任意項目へ変えてキーごと持たせない。
  技術スタックは Kotlin・Jetpack Compose・Android・JavaScript・Firebase・Gemini・GitHub Actions。アプリの依存の定義
  （Gradle の version catalog、Cloud Functions の `package.json`、`.github/workflows/`）で確認した。
  JavaScript は Cloud Functions の実装言語。言語バッジ `kotlin` を `java` の次へ（8 → 9 件）、フレームワーク等バッジ
  `android`・`jetpack-compose` を `drupal` の次、`gemini` を `openai` の次へ追加した（29 → 32 件）。
  追加したバッジは保有スキルにも表示される。fingerprint は `8f9e04ad` → `23eb0ca5`。
  宣言は設定の `intentional_diffs.may_change`「製作物・バッジの追加（新側のみ、Issue #272）」と
  「製作物カードの『リポジトリー』見出しの省略（新側のみ）」。

- 2026-11-17（version 5 → 6、Issue #210）: 製作物へ `recipe-box`（レシピ帳）を `portfolio` の次へ追加した
  （3 → 4 件、記事なし）。技術スタックは Rust・Axum・htmx・JavaScript・TypeScript・SQLite・Vitest・Cloudflare・GitHub Actions。
  言語バッジ `rust` を `typescript` の次へ追加した（7 → 8 件）。フレームワーク等バッジは、メンテナンスが止まった
  `recoil` を削除し（`memo-app` の技術スタックからも削除）、`hono`・`axum`・`htmx`（`nextjs` の次）、
  `vitest`・`playwright`（`storybook` の次）、`sqlite`（`mysql` の次）を追加した（24 → 29 件）。
  `vitest`・`playwright` は、フリーランスの直近 5 案件（`playwright` は `freelance-outsystems-rewrite`・
  `freelance-design-system`・`freelance-case-management` の 3 案件だけ）と、使っている製作物（`portfolio` は双方、
  `recipe-box` は `vitest` だけ。各リポジトリーの依存で確認）の技術スタックへ、職務経歴では `AWS` の直前に追加した。
  あわせて、フリーランスの直近 5 案件の技術スタックを本人の申告どおりに補った（Hono・Vite・TailwindCSS・Storybook・
  Docker・GitHub Actions を追加。フレームワーク類は React / NextJS の後、Docker は AWS の後、GitHub Actions は末尾）。
  `freelance-design-system` では AWS を使っていなかったため削除した。
  自己 PR は、3 項目目へ直近の経験（TypeScript・AWS・フルスタック・LLM・上流～下流の工程）を新設し、
  旧 3・4 項目目（コーディングエージェントの取り組みと品質確保の施策）を 1 項目へ統合して 4 項目目にした。
  「主体的」は「自律的」へ改めた。項目数は 4 のまま。fingerprint は `081947dd` → `8f9e04ad`。
  現行サイトには存在しない内容なので、そのまま現行との差分になる（設定の `intentional_diffs.may_change`
  「製作物・バッジの追加と削除（新側のみ）」と「自己 PR の文言修正（新側のみ、Issue #210）」で宣言）。

- 2026-10-05（version 4 → 5、Issue #145）: 職務経歴のフリーランスへ 2026年8月からの案件
  `freelance-outsystems-rewrite`（OutSystemsを利用したアプリケーションのTypeScriptへのリライトPoC）を
  先頭（開始日の降順）へ追加した。10 → 11 プロジェクト。あわせて `freelance-pharma-ir` の
  「フロントエンド、バックエンドの開発・運用」から誤りだった「運用」を削除し、自己 PR の 3 項目目
  （エージェント主体の開発環境）を職務経歴書の最新の記述（Human-on-the-Loop）へ差し替えた。
  技術スタックは既存バッジ（TypeScript / OutSystems / React / Oracle / AWS）だけで表せるため、
  バッジは追加していない。fingerprint は `978a9784` → `081947dd`。
  現行サイトには存在しない内容なので、そのまま現行との差分になる（設定の `intentional_diffs.may_change`
  「職務経歴の追加・修正（新側のみ）」と「自己 PR の文言修正（新側のみ）」で宣言）。

- 2026-08-07（version 3 → 4、Issue #58）: 資格「AWS Certified Solutions Architect - Associate」を
  取得したため、`staticContent.qualifications` の分類 `AWS` へ追加した。分類は 4 のまま、
  `AWS` の項目が 1 → 2 件。fingerprint は `f1aba402` → `978a9784`。
  現行サイトには存在しない項目なので、そのまま現行との差分になる（設定の `intentional_diffs.may_change`
  「資格の追加（新側のみ）」で宣言。version 3 の「移行完了後のコンテンツ更新（新側のみ）」は
  当時の変更内容を列挙した宣言なので、そこには含まれない）。

- 2026-08-04（version 2 → 3、Issue #31）: 移行（Issue #22 / #23）の収束後、**論理データの役割を
  「現行の忠実な再現」から「ポートフォリオの正本」へ変えた**。現行サイトは追従させないため、以降の
  内容変更はそのまま現行との差分になる（設定の `intentional_diffs.may_change`
  「移行完了後のコンテンツ更新（新側のみ）」で宣言済み。影響の一覧は
  [`../references/static-data-semantics.md`](../references/static-data-semantics.md)）。

  変更点は 4 つ。fingerprint は `f4c8d11a` → `f1aba402`。

  - 職務経歴のフリーランスへ 4 案件を追加（`freelance-pharma-ir` / `freelance-design-system` /
    `freelance-investment` / `freelance-case-management`）。6 → 10 プロジェクト
  - 自己 PR を 4 項目のうち 1 項目（プロジェクト規模・上流の実績）だけ残し、残り 3 項目を
    職務経歴書由来の内容（自律的な推進、AI 前提の開発プロセス、その品質担保）へ差し替え
  - 製作物 `portfolio` を新リポジトリー・新 URL へ差し替え、技術スタックを実態
    （Vite / Cloudflare）へ更新し、記事を持たない形（`article` なし）にした
  - 技術バッジを 10 件追加（`vite` / `shadcnui` / `postgresql` / `mysql` / `dynamodb` / `aws` /
    `cloudflare` / `docker` / `figma` / `openai`）。14 → 24 件。DynamoDB・AWS・OpenAI は
    shields.io（simple-icons）にロゴが無いため文字のみのバッジにした

## gaps 由来の追加履歴

- 2026-07-28（version 1 → 2、`static-page` の `parity-suite`）: 現行サイトの実 DOM と照合したところ、
  GitHub 関連 3 箇所の表記がフェーズ A で一般的な綴りへ正規化されていた。現行の実値へ戻した。
  - `badges.account.github.label`: `GitHub` → `Github`（現行 `services/badges.ts` のキー = `img` の `alt`）
  - `badges.account.github.imageSrc`: クエリの `logo=github` → `logo=Github`（現行の実 URL）
  - `badges.framework.github-actions.label` と `artifacts.portfolio.techStack`: `GitHubActions` → `GithubActions`

  データセットは現行の論理データを忠実に再現するものであり、綴りの是正は意図的差異である。
  **2026-07-28 に新側での綴り是正が決定し、設定の `intentional_diffs.may_change` へ宣言済み**
  （`Github` → `GitHub`、`GithubActions` → `GitHub Actions`、`logo=Github` → `logo=GitHub`）。
  データセットは現行の実値を保持したままで、新側の期待値はパリティスイートの意図的差異層
  `e2e/parity/lib/intentional-diffs.ts` が side ごとに解決する。フェーズ B で新側へ写像するときも
  データセット側では正規化しない。

  あわせて `staticContent.desiredWorkTitle`（希望条件セクションのリンク文言）を追加した。フェーズ A は
  URL だけを収録していたため、パリティスイートがリンク文言を検証できなかった。件数・安定 ID・表示順は
  変えていない。fingerprint は `8fd94077` → `f4c8d11a`。

## 契約移行の履歴

- 2026-07-28（Issue #21）: `dataset_mode: static` の契約へ移行した。投入ツールがデータを出力するだけの
  検証ツールだったものを、`seed/data/` 配下へ**生成する**形に変えた（`static` の「投入」は生成であり、
  生成先が無いままではフェーズ A の再実行が成立しないため）。あわせて `metadata.json` を新しい記録形
  （`mode` / `current.target: null` / `current.fingerprint`）へ移した。
  **論理データは 1 件も変えていないため `version` は 1 のまま据え置いた**（件数・安定 ID・表示順はすべて再実行前と一致）。
  fingerprint は `711a2cc4` から `8fd94077` へ変わっているが、これは算出対象が「メモリ上の JSON 文字列」から
  「生成物のパスと内容」へ変わったためで、データの変更ではない。
