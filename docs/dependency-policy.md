# 依存導入の方針

既存のサプライチェーン対策とライセンス検査を、依存を追加・更新するときの判断基準として集約する。新たな許容範囲は定めない。

## 導入前の確認

1. 既存の依存または標準 Web API で目的を満たせないかを確認する。
2. 候補の配布元・メンテナンス状況・ライセンスを確認し、[ライセンス方針](../.github/license-policy.json) に反しないことを確かめる。
3. 依存の追加理由、代替候補と不採用理由を `.replace/dependencies.md` に記録する。機能固有の判断は `parity-replace` の実装前に同じ基準で行う。

## 導入と継続的な検査

- JavaScript 依存は pnpm だけで管理し、lockfile を更新する。`pnpm-workspace.yaml` の `minimumReleaseAge: 10080` と build script の許可リストを維持し、例外で緩めない。
- 依存が同梱するエージェントスキルは使わない。扱いは「依存が同梱するエージェントスキル」に従う。
- mise 管理の CLI は `mise.toml` の `minimum_release_age` に従う。緊急のセキュリティ修正だけは例外とし、扱いは「リリース年齢ゲートの例外採用」に従う。
- CI の Dependency Review、ライセンス検査、Dependabot による更新を維持する。AGPL 等のリスクがあるライセンスは許可しない。
- 依存更新であっても、更新内容とライセンスを確認し、通常の品質チェックを通す。

## Dependabot の自動マージ

Dependabot の PR は、次をすべて満たすと merge commit で自動マージする。1 つでも満たさないか、判定できなければ、人がレビューしてマージする。

- 含まれる更新がすべて直接依存（npm / GitHub Actions）で、patch か、更新後のメジャーが 1 以上の minor である。
- CI と Dependency Review が成功している。
- 下の表のワークフローを 1 つも変更していない（Issue #264）。

| 手動マージにするワークフロー                                  | 理由                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------ |
| `ci.yml` / `dependency-review.yml`                            | 自動マージが成功を待つ検査。検査する仕組み自体が変わる       |
| `actions-lint.yml`                                            | ワークフロー自体の検査                                       |
| `dependabot-automerge.yml` / `dependabot-automerge-merge.yml` | 自動マージの判定と、書き込み権限でのマージ                   |
| `deploy.yml`                                                  | 本番デプロイ。更新する Action が Cloudflare の secret を扱う |

検査と判定は PR 側の定義と更新後の Action で動くため、これらを変える PR では成功を信用できない。
`deploy.yml` は Dependabot の PR では Preview も本番も動かないので、更新後の Action はマージ後の本番で初めて実行される。
`outdated.yml` と `ignored-advisories.yml` は PR の合否を決めない週次の通知なので、対象に含めない。

表との照合は、`main` の定義で動く `dependabot-automerge-merge.yml` で行い、該当したファイルをジョブサマリーに残す。
GitHub Actions の更新は、ほぼすべてがこれに当たる。npm の更新はワークフローを変えないので、この条件の影響を受けない。

## pnpm 12 系の採用経緯

pnpm 本体は `mise.toml` の `minimum_release_age`（7 日）を満たす 12 系の最新を採る
（`mise.toml` の `pnpm`・`package.json` の `packageManager` / `devEngines`。3 箇所の一致は `pnpm check:tool-version` が検査する）。12 系は 2 回、
**Dependabot の npm 更新 PR が作られなくなる**ために見送った。経緯は次のとおり。

| 日付       | 出来事                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------- |
| 2026-09-07 | 12.1.0 を見送り 11 系に留めた（Issue #98）。Dependabot がネイティブバイナリを取得できず失敗する    |
| 2026-09-19 | 上流の対応を受けて 12.4.1 を採用した（Issue #105）が、Dependabot が別の理由で全件失敗した          |
| 2026-09-19 | 11.26.0 へ戻した（Issue #109）                                                                     |
| 2026-10-19 | 2 回目の失敗の上流修正を確認し、12.12.1 を採用した（Issue #163）                                   |
| 2026-10-19 | マージ後の Dependabot 実ジョブで 12.12.1 の更新が成功し、PR が作られることを確認した（Issue #167） |

### 1 回目の失敗: ネイティブバイナリを取得できない（2026-09-07、解消済み）

12 系は `@pnpm/exe.<platform>` を optionalDependencies に持ち、`bin` はプレースホルダーで、
初回実行時にネイティブバイナリを取得する。Dependabot は `corepack install pnpm@<version>
--global --cache-only` で導入するため、実行時取得がサンドボックスのネットワーク制限に阻まれた。

```text
pnpm -v → exit 1
  Could not download the pnpm 12.1.0 binary:
    Could not reach https://registry.npmjs.org/@pnpm/exe.linux-x64/12.1.0: fetch failed
WARN pnpm (unknown version) does not support minimumReleaseAge ...
ERROR Dependabot::SharedHelpers::HelperSubprocessFailed
```

pnpm のバージョンを判定できないことで、transitive 依存に対する `minimumReleaseAge` の cooldown も
無効化されていた（WARN 行）。これは上流で解消した。
[dependabot/dependabot-core#16095](https://github.com/dependabot/dependabot-core/issues/16095) が
2026-09-15 に completed でクローズされ、
[#16169](https://github.com/dependabot/dependabot-core/pull/16169)（`SUPPORTED_VERSIONS` に `PNPM_V12`）と
[#16170](https://github.com/dependabot/dependabot-core/pull/16170)（バイナリ取得をプロキシ経由に）が
入った。2026-09-19 の実ジョブでもバイナリ取得は `200` で成功し、WARN も出なかった。

### 2 回目の失敗: `minimumReleaseAgeStrict` と `--no-save` の衝突（2026-09-19、上流で修正済み）

12.4.1 を採用した直後の Dependabot ジョブ（run 35430039172）で、更新候補 8 件がすべて次で失敗し、
PR は 1 件も作られなかった。更新先はいずれも公開から 7 日以上経った版だった。

```text
pnpm update <pkg>@<ver> --lockfile-only --no-save -r → exit 1
ERR_PNPM_STRICT_MIN_RELEASE_AGE_REQUIRES_SAVE
  minimumReleaseAgeStrict cannot be combined with --no-save: approval
  would require writing to minimumReleaseAgeExclude in pnpm-workspace.yaml
```

12 系では `minimumReleaseAgeStrict` が既定で有効として振る舞い、Dependabot が付ける `--no-save` と
両立しない。一時ディレクトリーにこのリポジトリーの `package.json` / `pnpm-lock.yaml` /
`pnpm-workspace.yaml` を複製して測った結果は次のとおり。

| 操作                                                                        | 11.25.0 / 11.26.0                            | 12.4.1（既定）     | 12.4.1 + `minimumReleaseAgeStrict: false` |
| --------------------------------------------------------------------------- | -------------------------------------------- | ------------------ | ----------------------------------------- |
| `pnpm update knip@6.35.1 --lockfile-only --no-save -r`（Dependabot と同形） | 成功                                         | 失敗（上のエラー） | 成功                                      |
| 公開 7 日未満の `wrangler@4.135.0` を明示して `pnpm add -D`                 | `ERR_PNPM_NO_MATURE_MATCHING_VERSION` で拒否 | 未測定             | **追加できる**                            |

`minimumReleaseAgeStrict: false` は Dependabot を通すが、公開直後の版を明示指定したときに待機ゲートを
すり抜ける。11 系より防御が弱くなり、「例外で緩めない」方針とも合わないため採らない。
なお `--config.minimumReleaseAgeStrict=false` のコマンドライン上書きは `pnpm config get` で
読まれていなかったため、測定は `pnpm-workspace.yaml` への記述で行った。

### 12 系を採用した判断（2026-10-19、Issue #163）

当初の上げ直し条件は「Dependabot が strict の下で `--no-save` を使わずに更新できるようになったこと」だった。
上流の修正はこれとは形が違う。上流
[dependabot/dependabot-core#16375](https://github.com/dependabot/dependabot-core/issues/16375) は
2026-10-01 にクローズされ、[#16376](https://github.com/dependabot/dependabot-core/pull/16376) がマージされた。
修正は、**リポジトリー側の `minimumReleaseAge` が効く場合に、Dependabot の `update ... --no-save` にだけ
`--config.minimum-release-age-strict=false` を付ける**というもの（`install` と `audit --fix` は strict の
まま。待機日数は変えない。`--config` を kebab-case で渡すよう改め、pnpm 12 が camelCase を黙って
無視していた問題も直した）。さらに 2026-10-09 には、Dependabot の updater イメージが同梱する pnpm 自体が
12 系へ上がった（[#16513](https://github.com/dependabot/dependabot-core/pull/16513)）。

この修正の形で条件を満たしたとみなした。根拠は、Issue #144 で未確認として残した 2 点を次のとおり測ったこと（2 点目は手元で測れる範囲まで）。
測定は、このリポジトリーの `package.json` / `pnpm-lock.yaml` / `pnpm-workspace.yaml` を一時ディレクトリーへ
複製して行った（`mise.toml` は含めず、cwd と pnpm の版・strict の設定値を最初に出力して確認した）。

| 操作（`pnpm update knip@<ver> --lockfile-only --no-save -r`）                                      | 11.28.4（main）                                         | 12.12.1                     |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------- |
| 公開 1 日の 6.42.0、strict 既定                                                                    | 失敗（`ERR_PNPM_STRICT_MIN_RELEASE_AGE_REQUIRES_SAVE`） | 失敗（同じエラー）          |
| 公開 1 日の 6.42.0、`--config.minimum-release-age-strict=false`（#16376 後の Dependabot と同じ形） | 成功（**6.42.0 が入る**）                               | 成功（**6.42.0 が入る**）   |
| 公開 13 日の 6.40.0（6.39.0 から。`package.json` も 6.40.0 へ書き換え）、strict 既定               | 成功（6.40.0 に更新される）                             | 成功（6.40.0 に更新される） |

1. **strict を外した `--no-save` 更新で公開 7 日未満の版が入り得るか**: 明示した直接依存については入る。
   ただし挙動は 11.28.4 でも 12.12.1 でも同じだった。#16376 以降は 11 系でも strict を外して実行されるので、
   これは 12 系に固有の弱まりではなく、11 系に留めても防げない。直接依存の更新先は Dependabot の `cooldown`（`default-days: 7`）が待機させる。
   transitive 依存がこの経路で公開 7 日未満の版に解決されるかは測っていない（11 系・12 系とも同じ未確認）。
2. **GitHub の Dependabot に修正が反映されたか**: マージ前は手元で確かめられなかった。2026-10-19 に
   Dependabot が npm の更新 PR を 6 件作った（#157〜#162）ことは反映の証拠にならない。Dependabot が
   `cooldown` で選ぶ公開 7 日以上の版は、上の表のとおり strict 既定のままでも 11.28.4 で成功するため。
   ただし同じ表で、12.4.1 で全件失敗した「公開 7 日以上の版への strict 既定の更新」が 12.12.1 では成功した。
   2 回目の失敗の条件は、Dependabot 側の修正の反映を問わず手元の 12.12.1 では再現しない。
   GitHub 上での反映は、マージ後の実ジョブで確認した（次項）。

#### マージ後の確認（2026-10-19、Issue #167）

PR #165 のマージ後に npm の「Check for updates」を手動実行した
（[run 39254446356](https://github.com/shoji9x9/portfolio/actions/runs/39254446356)、main は 12.12.1）。
ジョブは success で、ログから次を確認した。

- `corepack install pnpm@12.12.1 --global --cache-only` が exit 0。1 回目の失敗（ネイティブバイナリを
  取得できない）は起きていない
- 更新コマンドは `pnpm update <pkg>@<ver> --lockfile-only --no-save -r --config.minimum-release-age-strict=false
  --config.trust-lockfile=true` の形で実行され、いずれも exit 0。**#16376 が GitHub 上で動いている**
- ログに `HelperSubprocessFailed` も `ERR_PNPM_*` も無い。`Filtered out N versions due to cooldown` が出ており、
  `cooldown` による除外が働いている
- 更新 PR #166（vitest グループ 5.0.3 → 5.0.4。5.0.4 は 2026-10-12 公開）が作られた

なお、11.28.4 だった同日朝の実ジョブ（run 39179477718）の更新コマンドにも
`--config.minimum-release-age-strict=false` が付いていた。#16376 は 12 系へ切り替える前から GitHub 上に
反映されていたことになる。

同じジョブで、更新の判断前に `pnpm --filter . peers check` が exit 1 で終わっていた。ジョブを止める失敗では
なく、直後の更新処理と PR 作成は進んでいる。経緯は次のとおり（dependabot-core の
`update_checker/version_resolver.rb` と、同じ操作の手元での再現による）。

- Dependabot は更新先の peer 依存の整合を確かめるため、依存を 1 つずつ `pnpm update <dep>@<ver> --lockfile-only`
  で試す。出力に `Run "pnpm peers check" to list them.` が含まれると、続けて `pnpm --filter . peers check` を実行する
- 今回は vitest グループのうち `@vitest/coverage-v8` だけを 5.0.4 にした段階で、peer の版が一時的に食い違った
  （coverage-v8 5.0.4 は vitest 5.0.4 を、vitest 5.0.3 は coverage-v8 5.0.3 を要求する）。グループの PR では
  両方を同時に上げるため、最終的な lockfile では解消している
- PR #165 マージ直後の main（8265b53）を一時ディレクトリーへ複製して同じ 2 コマンドを流すと、12.12.1 で同じ WARN と
  `peers check` の exit 1（unmet peer 2 件）が再現した。マージ前の main（07418e7）を 11.28.4 で流しても同じ結果に
  なり、**12 系に固有の挙動ではない**。11 系の朝のジョブ（2026-10-19T00:09Z 開始）で実行されなかったのは、
  5.0.4（2026-10-12T09:47Z 公開）が公開 7 日に満たず、vitest グループが `cooldown` で更新対象から外れていたため
- Dependabot がこの exit 1 をどう扱って更新を続けたかは、ログに終了コードしか出ないため確かめていない

この確認で、上の 2 点のうち GitHub 上の Dependabot への反映（2 点目）は確認済みになった。1 点目のうち transitive
依存の扱いは引き続き測っていない（11 系・12 系とも同じ）。今後 Dependabot の npm 更新が失敗した場合は、11 系の
最新（`minimum_release_age` を満たすもの）へ戻すかを判断し、この節へ観測したログを追記する。

`mise outdated` ワークフローは方針を読まないので、pnpm のメジャー更新（13 系など）も他のツールと同じく
Issue に出す。採否の判断は上の経緯を踏まえ、Dependabot の対応状況を一次情報で確かめてから行う。
採用した場合は、マージ後に上の「マージ後の確認」と同じく npm の「Check for updates」を手動実行し、
実ジョブのログで更新コマンドの終了コードと PR 作成を確かめる。

## vite は Vite+ core のエイリアスで管理する

`package.json` の `vite` は上流 vite ではなく **Vite+ core のエイリアス**で、版は `mise.toml` の
`viteplus`（vp CLI）が**要求する core の版**と完全一致させる（範囲指定にしない）。

```json
"vite": "npm:@voidzero-dev/vite-plus-core@<CLI が要求する core の版>"
```

要求する版は、CLI 自身の `package.json`（npm パッケージ `vite-plus`）の `dependencies.vite` に書かれている。
viteplus 1.6.0 までは CLI と core が同じ版（CLI 1.6.0 → core 1.6.0）だったが、**1.7.0 から切り離された**
（下の「CLI と core の版の対応」）。

### なぜ必要か

viteplus 0.3.1 以降、`vp dev` / `vp build` / `vp preview` / `vp pack` は `node_modules/vite` が
`@voidzero-dev/vite-plus-core@<CLI が要求する版>` であることを name / version の厳密一致で要求し、上流 vite が
入っていると起動前に失敗する（`packages/cli/src/resolve-core.ts`。PR voidzero-dev/vite-plus#2617）。
狙いは vite ランタイムの同一性（RFC `vite-core-module-identity`）で、上流はこれを 0.3.1 の
「TanStack Start の 404 修正」としてのみ告知し、破壊的変更には挙げていない。0.3.2 / 0.3.3 も main の
同じ実装とスナップショット（`core_resolution_upstream_vite`）を持つため、待っても解消しない。
1.0.0 でも同じ検査が残っていることを下の 2 回目の実測で確かめた（1.0.0 のリリースノートも、この検査の変更や
撤廃には触れていない）。

実測（2026-09-21、Issue #127。node 26.8.2・同一 node_modules・`pnpm run build`）:

| viteplus | `package.json` の `vite`                 | 結果                                                                        |
| -------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| 0.3.0    | `^8.3.0`（上流 vite）                    | 成功                                                                        |
| 0.3.1    | `^8.3.0`（上流 vite）                    | 失敗（`Expected @voidzero-dev/vite-plus-core@0.3.1, but found vite@8.3.0`） |
| 0.3.1    | `npm:@voidzero-dev/vite-plus-core@0.3.1` | 成功                                                                        |

実測（2026-10-12、Issue #149。node 26.10.0・pnpm 11.28.4。本体を複製した一時ディレクトリーで
`package.json` の `vite` だけを変えて `pnpm install` し、`vp build` と `vp dev` を実行。`vp preview` /
`vp pack` は未測定）:

| viteplus（CLI） | `package.json` の `vite`                 | `vp build` / `vp dev`                                                                               |
| --------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1.0.0           | `npm:@voidzero-dev/vite-plus-core@1.0.0` | 成功（対照）                                                                                        |
| 1.0.0           | `^8.3.0`（上流 vite。8.3.2 に解決）      | 失敗（`Expected @voidzero-dev/vite-plus-core@1.0.0, but found vite@8.3.2`）                         |
| 1.0.0           | `npm:@voidzero-dev/vite-plus-core@0.3.3` | 失敗（`Expected @voidzero-dev/vite-plus-core@1.0.0, but found @voidzero-dev/vite-plus-core@0.3.3`） |
| 0.3.3           | `npm:@voidzero-dev/vite-plus-core@1.0.0` | 失敗（`Expected @voidzero-dev/vite-plus-core@0.3.3, but found @voidzero-dev/vite-plus-core@1.0.0`） |

失敗はいずれも起動前で、ずれの向き（CLI だけ上げた・エイリアスだけ上げた）を問わず落ちる。
文言の末尾には CLI 1.0.0 / 0.3.3 とも ``Run `vp migrate` to align the Vite alias, then run `vp install`.``
が付く。このリポジトリーでは下の手順（lockstep）で両方を揃えて直す（`vp migrate` がここで
何を書き換えるかは未確認）。

### CLI と core の版の対応

viteplus 1.7.0 から、CLI と core の版が別系統になった。core は同梱する vite の版に合わせた番号
（`8.3.8000` など）で公開され、`@voidzero-dev/vite-plus-core` には 1.7.0 / 1.8.0 が存在しない。

| viteplus（CLI） | CLI の `dependencies.vite`                  |
| --------------- | ------------------------------------------- |
| 1.6.0           | `npm:@voidzero-dev/vite-plus-core@1.6.0`    |
| 1.7.0           | `npm:@voidzero-dev/vite-plus-core@8.3.8000` |

境界の 2 行だけを記録する。他の版の対応は `pnpm view vite-plus@<版> dependencies.vite` で引ける
（2026-12-07 に確認）。

`vp build` の厳密一致が要求するのは、この `dependencies.vite` の版だった。実測（2026-12-07、Issue #226。
node 26.14.0・pnpm 12.25.1・viteplus 1.8.0。本体を複製した一時ディレクトリーで `vite` だけを変えて
`pnpm install` → `pnpm run build`）:

| `package.json` の `vite`                    | `pnpm install`                            | `vp build`                                                                                             |
| ------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm:@voidzero-dev/vite-plus-core@8.3.8001` | 成功（supply-chain ポリシーの検査も通過） | 成功                                                                                                   |
| `npm:@voidzero-dev/vite-plus-core@1.6.0`    | 成功                                      | 失敗（`Expected @voidzero-dev/vite-plus-core@8.3.8001, but found @voidzero-dev/vite-plus-core@1.6.0`） |

PR #220 で 1.7.0 を見送った理由（依存の `tsrs@7.1.0-beta.tsrs2` が trust policy で拒否された）は、`tsrs` が
CLI 側（`vite-plus`）の依存でプロジェクトには入らないため、1.8.0 では当たらなかった（lockfile に `tsrs` は無い）。
viteplus 1.9.0（core 8.4.0）からは core が `tsrs` を **optional な peerDependency** として宣言するため、
lockfile の core のエントリーに `tsrs` の名前が現れる。ただし optional peer なので解決・導入はされない
（2026-12-14 に `node_modules/tsrs` が無いことと、`pnpm install --frozen-lockfile` が通ることを確認）。
viteplus 1.10.0（core 8.4.2000）からは core が `tsrs` を**通常の依存**として持つため、プロジェクトにも導入される
（2026-12-21、pnpm 12.29.0 で `pnpm why tsrs` に core 経由の `tsrs@7.1.0-rc.1` が出ることと、`pnpm install` の
supply-chain ポリシーの検査・`license:check`（Apache-2.0）が通ることを確認。Issue #258）。

エイリアス先は MIT で、`pnpm audit signatures` と `license:check` も通る。

### 上げるときの手順（lockstep）

1. `mise upgrade viteplus --bump` → `mise install`（`mise.lock` を追従させる）
2. `pnpm check:tool-version` を実行し、表示される「CLI が要求する」値へ `package.json` の `vite` を
   書き換える → `pnpm install`
3. 両方を同じコミットに含める

ずれた組み合わせは `pnpm check:tool-version`（pre-commit と CI）が先に落とす。この検査は、mise が導入した CLI の
`package.json`（`mise where viteplus` 配下の `node_modules/vite-plus/package.json`）の `dependencies.vite` と
`package.json` の `vite` を等値で比べる（[quality-checks.md](quality-checks.md)「mise 管理ツールと package.json の
版の一致検査」）。CI の Build（`vp build`）も上の厳密一致で必ず落とす。更新通知は
`outdated.yml`（mise の `viteplus`）が担い、Issue 本文が `vite` のエイリアスを対で上げるよう促す。
Dependabot 側は `@voidzero-dev/vite-plus-core` を ignore してあるが、既定経路では
エイリアス依存そのものが拾われないため、この ignore は実名へ解く経路が有効になった場合の保険である
（一次情報は [dependabot.yml](../.github/dependabot.yml) のコメント、構図は上流
[voidzero-dev/vite-plus#2356](https://github.com/voidzero-dev/vite-plus/issues/2356)）。

### peer 範囲の許可を外した経緯

viteplus 1.6.0 までは、エイリアス先の版が Vite+ の版（1.6.0 など）で、`vite: ^8.0.0` 等を要求する peer
（@vitejs/plugin-react / @rolldown/plugin-babel / @tailwindcss/vite / vitest / @vitest/mocker の 5 件）を
構造上満たせなかった。そのため `pnpm-workspace.yaml` の `peerDependencyRules.allowedVersions` で、
要求元ごと（`<要求元>>vite`）に許可していた（実測 2026-09-21・pnpm 11.26.0）。

1.7.0 から core の版が vite 8 系の番号（`8.3.8001` など）になり、この peer 範囲を満たすようになったので、
許可を外した。以後は vite の peer 不一致を CI の `pnpm peers check`（`ci.yml` の `check` ジョブ）がそのまま落とす
（`pnpm install` は unmet peer でも exit 0 のため、これが無いと不一致が CI を素通りする）。

実測（2026-12-07、Issue #226。本体を複製した一時ディレクトリーで `peerDependencyRules` を削除し、
`pnpm install` → `pnpm peers check`）:

| 状態                                              | `pnpm peers check`                       |
| ------------------------------------------------- | ---------------------------------------- |
| core 8.3.8001（pnpm 12.25.1）・許可なし           | clean（exit 0）                          |
| core 1.6.0（main の状態・pnpm 12.22.0）・許可なし | 上記 5 件の unmet peer で exit 1（対照） |

2 行目は、この手順で peer 不一致を実際に検出できることの確認。core が再び vite の peer 範囲から外れる番号に
戻った場合は、この検査が落ちて気付ける。そのときは許可を足す前に、上流の版の付け方を一次情報で確かめる。

### 採らなかった手段

- **`vp migrate`**: `vitest` を Vite+ 同梱版（4.x）へ固定し、pnpm の `minimumReleaseAgeExclude` へ
  vitest 系の免除を書き込む（`VITEST_AGE_GATE_EXEMPT_PACKAGES`）。当リポジトリーは vitest 5 系を
  `vitest run` で直接実行しており、年齢ゲートの例外も使わない方針なので、`vite` のエイリアスだけを
  手で入れた。実測でこの形でも build / typecheck / lint / format:check / test / knip /
  audit signatures / license:check がすべて通る。
- **`overrides` による `vite` の強制解決**: 上流の migrate は書き込むが、`pnpm why vite` が core 1 版
  のみを示し上流 vite を持ち込む依存が無いため不要。lockstep させる箇所を増やさない。

## リリース年齢ゲートの例外採用

緊急のセキュリティ修正に限り、公開から 7 日を経ていない版を個別に採用することがある。
例外はその版 1 回だけに限る。`minimum_release_age` / `minimumReleaseAge` の設定値は変えず、採用した事実をこの節の表に残す。

mise の `minimum_release_age` が効くのは、曖昧指定（`node@26` や `latest`）を解決するときと、更新候補を探すときである。
`mise.toml` に完全なバージョンを書いた場合、ゲートが有効なままでも `mise install` はその版を導入する。
そのため、例外採用のときに設定を変えたり上書きしたりする必要はない。
mise 2026.5.16 linux-x64・`minimum_release_age = "7 days"`・2026-10-22（v26.12.1 の公開翌日）の条件で、次のとおり実測した。

| 操作                                               | 結果                                                       |
| -------------------------------------------------- | ---------------------------------------------------------- |
| `mise latest node@26`                              | `26.12.0`（公開 1 日の `26.12.1` を除外）                  |
| `MISE_MINIMUM_RELEASE_AGE=0d mise latest node@26`  | `26.12.1`                                                  |
| `node = "26.12.1"` に書き換えて `mise install`     | 成功（`node --version` が `v26.12.1`、`mise.lock` も追従） |
| `node = "26.11.1"` の状態で `mise outdated --bump` | 更新候補は `26.12.0`（`26.12.1` を除外）                   |

CI の mise は手元と版が違う。mise-action が版を固定せずに解決し、mise 本体にも独自の待機期間（24 時間）をかける。
そのため、完全なバージョンの導入は CI の実ジョブでも確かめた（PR #170、run 39694544633）。
ログでは `Selected mise 2026.10.15 ... with minimum_release_age=24h` の後に `mise install --locked` が `node@26.12.1` を導入しており、
続く「Verify mise.lock is up to date」と「Node version parity」も成功した。
手元では同日時点の最新 mise 2026.10.17 linux-x64（同じ設定・空の data ディレクトリー）でも、`node = "26.12.1"` の `mise install` が成功した。
mise の版が上がって完全なバージョンにもゲートが効くようになった場合、この手順は CI の `mise install` で失敗する。そのときはこの実測をその版で取り直す。

ゲートを経ずに採用する分、配布物の真正性は手で確かめる。`mise.lock` に入ったチェックサムが公式の `SHASUMS256.txt` と一致するかを照合する。

| ツール | 版        | 採用日     | Issue | 理由                                                                                                                                                                                                |
| ------ | --------- | ---------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| node   | `26.12.1` | 2026-10-22 | #169  | [2026 年 10 月のセキュリティリリース](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)。High 4 件（RCE 1 件を含む）。linux-x64 のチェックサムが公式と一致することを確認済み |

## mise.lock の provenance 種別が下がる更新を受け入れるとき

mise は `mise.lock` に記録した provenance の種別に順位を付け（`minisign < cosign < slsa < github-attestations`）、
lock を作り直すときに順位が下がると `lockfile generation would downgrade recorded provenance` で拒否する
（mise v2026.11.4 の `src/lockfile.rs` の `ProvenanceType` と `src/lockfile/generate.rs` の `ensure_no_downgrade`）。
判定は種別の順位だけで行い、配布元が実際にどの署名を出しているかは見ない。

この拒否は、エントリーを `mise.lock` から消して作り直せば回避できる。回避するのは、配布元の署名の実態を確かめ、
種別が下がる理由が mise 側の検証設定（aqua-registry の定義など）にあると分かったときに限る。
回避したら下の表に記録する。

| ツール  | 版            | 採用日     | Issue | 記録の変化    | 理由                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | ------------- | ---------- | ----- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ghalint | 1.5.6 → 1.6.0 | 2026-11-09 | #200  | slsa → cosign | 上流（go-release-workflow v10）は、保守が終わった slsa-github-generator の `multiple.intoto.jsonl` をやめ、cosign と GitHub Artifact Attestations に移った。1.6.0 の linux_amd64 の tarball には、`suzuki-shunsuke/go-release-workflow/.github/workflows/release.yaml` が `refs/tags/v1.6.0` から作った SLSA provenance v1 の attestation が付いている（attestation API で確認）。aqua-registry の ghalint 定義は cosign 検証だけで `github_artifact_attestations` を持たないため（同じワークフローの pinact は持つ）、mise は cosign として記録する |

ghalint の作り直しは、mise 2026.11.4（scratchpad に取得、空の data ディレクトリー）で `mise lock --platform linux-x64 ghalint` を実行して行った。
cosign の検証が通り、チェックサムは公式の `ghalint_1.6.0_checksums.txt` と一致した。同じ mise で `mise install --locked` を実行しても `mise.lock` は変わらなかった。
手元の mise 2026.5.16 は、レジストリー定義が古いため lock が無い状態では導入に失敗する（`no asset found: multiple.intoto.jsonl`）。
一方、記録済みの lock があると、チェックサムの照合だけで導入する（provenance は検証しない）。この場合も `mise.lock` は変わらない。

## transitive 依存を patched 版へ上げるとき

脆弱性対応で transitive dependency を patched 版へ上げるときは、以下を実行知識の起点にする。
詳細な手段の優先順（親の remove + 同一 range での add し直し、surgical hand-edit、lockfile 完全再生成）は
[pnpm-transitive-update.md](../.agents/skills/dependabot-alert-issue/references/pnpm-transitive-update.md) を参照する。

- **バージョンを明示しない `pnpm update <pkg> --depth Infinity` を第一候補にする。** 上げたい版が分かっていても
  range 指定を足さず、「range 内の最新」を pnpm に選ばせる。バージョンを明示すると、無指定なら到達する版へも
  上がらないことがある（実測: 下表の nanoid。plain transitive・ゲート無効条件で観測）。
- **リリース年齢ゲート（`minimumReleaseAge`）に阻まれても `pnpm update` は無言で旧版を据え置く。**
  親の range が既存の成熟版を満たすため、エラーは出ない。「エラーが出ないから更新された」と判断しない。
  判断の権威は `git diff pnpm-lock.yaml`。
- **「ゲートで止まった」のか「経路が効かない」のかは `pnpm add` で切り分ける。** `add` はゲート違反時に
  `ERR_PNPM_NO_MATURE_MATCHING_VERSION` を公開日時と cutoff つきで返すため、待てば解決するのかが分かる。
- ゲートは例外（`minimumReleaseAgeExclude`）で緩めず、cutoff の経過を待つ。`pnpm.overrides` による強制解決も採らない。

実測の条件と結果は次のとおり（いずれも lockfile 差分で判定）。

| 対象            | 条件                                         | コマンド                                                     | 結果                     |
| --------------- | -------------------------------------------- | ------------------------------------------------------------ | ------------------------ |
| nanoid（#62）   | ゲート無効（`--config.minimumReleaseAge=0`） | `pnpm update nanoid --depth Infinity --lockfile-only`        | `3.3.16` → `3.3.18` 到達 |
| nanoid（#62）   | ゲート無効（同上）                           | `pnpm update nanoid@3.3.17 --depth Infinity --lockfile-only` | `3.3.16` 据え置き        |
| fast-uri（#55） | ゲート有効・cutoff 前                        | `pnpm update fast-uri --depth Infinity --lockfile-only`      | `3.1.4` 据え置き（無言） |
| fast-uri（#55） | ゲート有効・cutoff 後                        | `pnpm update fast-uri --depth Infinity --lockfile-only`      | `3.1.4` → `3.1.5` 到達   |

## 修正版が出ない advisory を無視するとき

この節の取り決めは、`pnpm audit` と Dependabot alerts のどちらで脆弱性を確かめるかに関わらず守る。

- 修正版が出る見込みが無く、このリポジトリーでは影響を許容できる advisory は、`pnpm-workspace.yaml` の
  `audit.ignore` に足して `pnpm audit` に報告させない。
- 足すときは、影響を許容できる理由と、判断を記録した Issue をコメントに書く。修正版が公開されたときと、
  どの依存もそのパッケージを使わなくなったときに外す。
- 足した advisory は `pnpm audit` の一覧に出なくなり（末尾の `ignored` 件数にだけ数えられる）、`dependabot-alert-issue` も Issue を作らない。
  外す時期は `ignored-advisories.yml` が毎週月曜に知らせる。修正版の公開か advisory の取り下げを検出すると、
  固定タイトルの Issue「Ignored audit advisories to review」を作成・更新する。通知を受けたら、修正版が依存経路から
  到達できるかを確かめて外す。advisory が取り下げられたときは、無視する理由が無くなるので修正版を待たずに外す
  （実測（2026-10-26 / pnpm 12.12.1・12.14.0、2026-11-02 / pnpm 12.15.0、2026-11-09 / pnpm 12.17.0、2026-11-16 / pnpm 12.18.0、2026-11-26 / pnpm 12.22.0）: 取り下げ済みの GHSA-vfj7-8cjw-p6xm は、無視を外しても `pnpm audit` に出ない。#171）。
  「どの依存もそのパッケージを使わなくなった」はこのワークフローでは検出しないので、
  依存を外す変更のときに `pnpm why <パッケージ>` で確かめる。
- Dependabot alerts は `audit.ignore` を読まないので、同じ advisory を `.config/skills/shoji9x9/skills.yml` の
  `dependabot-alert-issue.dismiss` にも `ghsa` で置く。足すときと外すときは、`audit.ignore` と同じ変更で行う。
  `dismiss` から外しても、GitHub で却下した alert は open に戻らない。外すときは、却下した alert を GitHub で再び開く。
  advisory の取り下げで外すときは、開き直す alert が残っていない（実測（2026-10-26）: GHSA-vfj7-8cjw-p6xm の alert は
  open / dismissed / auto_dismissed / fixed のどの状態にも無かった。#171）。
- `pnpm.overrides` による強制解決や、フォークへの差し替えは品質が保証されないため採らない。

現在無視している advisory は無い。足したときは、次の形の表で一覧にする。

| advisory | パッケージ | 判断した Issue | 無視する理由（要約） |
| -------- | ---------- | -------------- | -------------------- |

過去に無視して外した advisory は次のとおり。

| advisory                                                                 | パッケージ | 判断した Issue | 外した Issue | 外した理由          |
| ------------------------------------------------------------------------ | ---------- | -------------- | ------------ | ------------------- |
| [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | `braces`   | #147           | #171         | advisory の取り下げ |

## 依存が同梱するエージェントスキル

pnpm 12（12.11 以降）は、依存が同梱するエージェントスキル（パッケージ内の `skills/**/SKILL.md`）の提供を、
build script と同じく承認制にしている。パッケージごとの決定は `pnpm-workspace.yaml` の
`permissions.<パッケージ>.skills` に、リンク先は `skills.dirs` に置く。どちらも無いと、スキルを同梱する依存
（現在は `@tanstack/react-router`）について `pnpm install` のたびに「Packages awaiting approval」が出る。

**方針: 依存が同梱するスキルは使わない。** `pnpm-workspace.yaml` に `skills.dirs: []` を置き、リンク先を空にする。
パッケージごとの拒否（`permissions.<パッケージ>.skills: false`）は使わない。新しくスキルを同梱する依存が現れても、
設定を足す必要は無い。`pnpm approve` で誤って承認してもリンクされない。
スキルとして使いたい内容があるときは、依存の承認ではなく、内容を読んだうえで AGENTS.md の配置の決まりに従う
スキルとして取り込む（取り込み方は `multiagent-setup` に従う）。

### 実測

2026-12-11、pnpm 12.25.1・`@tanstack/react-router` 1.170.46 で、作業ツリーの外の複製（`.agents/skills/` と
`.claude/skills/` だけを空で置いたもの）に対して測った（Issue #239）。

| 条件                                | 結果                                                                                                                                                                                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 承認（`skills: true`）: 置き場所    | `.agents/skills/` と `.claude/skills/` の両方に、`node_modules/.pnpm/.../skills/<スキル>` を指すシンボリックリンクが張られる（`react-router` / `router-query` / `migrate-from-react-router` の 3 件）。両ディレクトリーに `# pnpm` ブロックの `.gitignore` も作られる |
| 承認: エージェントが読むか          | 3 件とも読む。Claude Code 2.1.341（`claude -p` でスキル一覧を出させた）、Codex CLI 0.175.0（`codex exec`）、GitHub Copilot CLI 1.0.124（`copilot skill list` の Project skills）で確かめた                                                                            |
| 承認: 更新で承認を求め直すか        | 求め直さない。承認はパッケージ名単位で、版を 1.168.5（スキル無し）→ 1.170.10（同）→ 1.170.46（スキル有り）→ 1.171.0 と動かしても、承認済みのまま新しく現れたスキルがリンクされ、リンク先も新しい版へ切り替わった                                                      |
| 承認: スキルが消えたとき            | スキルを同梱しない版へ戻すと、リンクと `.gitignore` は取り除かれる                                                                                                                                                                                                    |
| 拒否（`skills: false`）             | 既存の `node_modules` での再実行でも作り直した実行でも、警告は出ず、リンクも作られない                                                                                                                                                                                |
| `skills.dirs: []`（決定なし）       | 警告は出ず、`pnpm permissions list` にも承認待ちとして出ない。リンクも作られない                                                                                                                                                                                      |
| `skills.dirs: []` と `skills: true` | `node_modules` を作り直しても、`CLAUDECODE=1` を付けても、リンクは作られない。同じ複製から `skills.dirs` だけを外すと 3 件がリンクされる                                                                                                                              |

1.170.46 と 1.171.0 では SKILL.md の中身が同じだったため、「中身だけが変わる更新」は直接は測れていない。
ただし、スキルが無い版から有る版への更新（中身がまるごと増える変更）でも求め直さなかった。公式ドキュメント
（<https://pnpm.io/agent-skills>）も、`skills: true` は「以後のすべての版」で同梱スキルをリンクすると書いている。

### 使わない理由

- **レビューしていない内容がエージェントの指示として入る。** スキルはエージェントのコンテキストへそのまま入る。
  承認がパッケージ名単位なので、Dependabot の更新で中身が変わっても気付く機会が無い。
  「承認したものだけを許可する」というサプライチェーン対策の方針と合わない。
- **AGENTS.md「参照スキルガイド」の配置の決まりと合わない。** 承認すると、Git 管理下の両ディレクトリーに
  `node_modules` を直接指すリンクと、pnpm が書く `.gitignore` が増え、実体がリポジトリーに無いスキルになる。
- **同梱されたスキルが、このリポジトリーに合うとは限らない。** `@tanstack/react-router` 1.170.46 のスキルは
  `library_version: '1.166.2'` を前提にしており、`@tanstack/router-core` のスキルを先に読む前提で書かれている。
  `migrate-from-react-router` のように、このリポジトリーで使わない手順も含む。

### パッケージごとの拒否を採らなかった理由

`permissions.<パッケージ>.skills: false` でも警告は止まるが、スキルを同梱する依存が増えるたびに警告が出て、
拒否を書く変更が要る。誰かが `pnpm approve` で承認すれば、その操作だけでリンクされる。`skills.dirs: []` は
どちらも起こさない。代わりに、新しくスキルを同梱した依存が警告として見えなくなるが、方針が「すべて使わない」
なので、見えても判断は変わらない。

根拠は [AGENTS.md](../AGENTS.md) の「サプライチェーン対策」と、[pnpm-workspace.yaml](../pnpm-workspace.yaml)、[ライセンス方針](../.github/license-policy.json) である。
