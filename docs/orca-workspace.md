# Orca でワークスペースを作って削除する

Orca の画面から、Issue に着手するワークスペースを作り、作業が終わったら削除する手順（Issue #238、Issue #242）。
Orca が読む設定は、リポジトリの直下の `orca.yaml` と `.worktreeinclude` に置く。
Orca を使わないときの手順は、`issue-start` スキルにある。

この仕組みは shoji9x9/skills の同じ仕組み（shoji9x9/skills#1278、削除の不具合を直した shoji9x9/skills#1281 の後の形）を基にしている。
選んだエージェントに `issue-start` を始めさせる処理は、shoji9x9/quipcam の同じ仕組み（shoji9x9/quipcam#224。Orca 1.4.302 で確かめた結果は shoji9x9/quipcam#217）を基にしている。
このリポジトリも `issue-start` でブランチを `feature/<番号>-<説明>` にし、PR を merge commit で取り込むので、判定はそのまま使う。

## 設定の中身

| ファイル           | 設定                      | 役割                                                                                                            |
| ------------------ | ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `orca.yaml`        | `scripts.setup`           | ワークスペースを作った後に `scripts/orca/setup.sh` を実行する                                                   |
| `orca.yaml`        | `scripts.archive`         | ワークスペースを削除する前に、primary checkout の `scripts/orca/archive.sh` を実行する                          |
| `orca.yaml`        | `setupAgentStartupPolicy` | `wait-for-setup` にして、依存のインストールが終わってからエージェントを起動する                                 |
| `.worktreeinclude` | —                         | git が無視するファイルのうち、新しいワークスペースにコピーするもの（下の「`.worktreeinclude` で運ぶファイル」） |

設定の項目と書き方は、Orca のドキュメント（<https://orca.dev/docs/model/orca-yaml>）にある。

`issueCommand`（Issue から作るときの最初の指示のテンプレート）は書かない。
Issue の一覧から作ると、Orca は `issueCommand` を使わず、選んだエージェントのチャットの入力欄に Issue の URL を入れるだけで送らない（shoji9x9/quipcam#217 で、Orca 1.4.302 で確かめた）。
そのチャットは、最初のメッセージを送るまでエージェントのセッションにならないので、外から指示を送ることもできない。
そのため、`setup.sh` が同じエージェントを `issue-start` の指示付きで別に起動する（下の「`scripts/orca/setup.sh` が行うこと」の 4）。

### 前提のコマンド

`setup.sh` と `archive.sh` は、mise が入れない `jq` と `gh`（GitHub CLI、認証済み）を使う。`setup.sh` は、エージェントを起動するのを待つ時間の上限に `timeout`（GNU coreutils）も使う。`setup.sh` は、Orca の Issue の参照が URL を持たないときだけ `gh` で URL を取る。
`jq` が無ければ、どちらのスクリプトも何もせずに失敗する（セットアップは失敗と表示され、削除は止まる）。

### Orca 側で一度だけ行う設定

コマンドの出所（`orca.yaml` とローカルの設定のどちらのスクリプトを実行するか）は、`orca.yaml` には書けず、Orca の設定で決める。
設定の「Project Settings」でプロジェクト（`portfolio`）を開き、「Hooks & cleanup」の「詳細設定」の「コマンドソース」で「orca.yaml のみ」を選ぶ。
Orca のドキュメントは、この項目を Settings → Repository の「Command source & orca.yaml」、選択肢を「orca.yaml only」と書いている。
同じ画面の「セットアップが完了するまで待ってから Agent を開始してください」もオンにする。
`orca.yaml` の `setupAgentStartupPolicy` とこの画面のスイッチのどちらが優先されるかは Orca のドキュメントに書かれていないので、両方をそろえる。
選んでいなければ、Orca はローカルの設定の setup が空でないときにローカルのほうを実行し、`orca.yaml` の setup を実行しない。

### `.worktreeinclude` で運ぶファイル

git が無視するファイルは、新しいワークスペースに入らない。そのうち、無いと作業の進め方が変わるものだけを運ぶ。

| ファイル                                | 運ぶか   | 理由                                                                                                        |
| --------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `.claude/settings.local.json`           | 運ぶ     | Claude Code の個人の許可設定。無いとワークスペースごとに許可を確かめ直す                                    |
| `.env` / `.dev.vars`                    | 運ばない | 今のリポジトリは読まない（Cloudflare の秘密を足すときに、運ぶかを決め直す）                                 |
| `.kaizen/.pending-extract*` など        | 運ばない | kaizen のセッションごとの目印。別のワークスペースへ運ぶと、そのワークスペースで起きていない学びの抽出を促す |
| `node_modules/`・ビルドとテストの成果物 | 運ばない | `setup.sh` が入れ直すか、作業の中で作り直す                                                                 |

`.claude/settings.local.json` は、利用者の git の全体の設定で無視していることが多いが、それに頼らないように `.gitignore` にも書いた。
このファイルは、ワークスペースで Claude Code の許可を「常に許可」で足すと書き換わる。書き換わると、削除のときに `archive.sh` が primary checkout との違いを見つけて止まる（「削除する」を参照）。
残したい許可は primary checkout の同じファイルへコピーし、要らなければワークスペースのファイルを消してから削除する。
`.worktreeinclude` に足すときは、`.gitignore` にも足す。

### `scripts/orca/setup.sh` が行うこと

1. `jq` があることを確かめ、`mise trust`・`mise install`・`mise exec -- pnpm install --frozen-lockfile` を実行する。
2. ワークスペースに GitHub の Issue が紐付いていれば（`orca reference list` で確かめる）、Orca が作ったブランチを消し、同じ commit の detached HEAD にする。
   upstream を持つブランチ（追跡先の参照が消えていても、設定が残っていれば持つとみなす）、origin に同じ名前のブランチがあるブランチ、remote に無い commit を持つブランチは、既存のブランチで作業するので残す。
   ブランチの reflog が作った記録の 1 件だけでないとき、作った時刻がワークスペースを作った時刻の 5 分前より前のとき、ワークスペースを作った時刻を取得できないときも、既存のローカルのブランチとして残す。
   Orca は「ブランチを Orca が作ったか」を教えないので、この判定は推定である。ワークスペースを作る 5 分以内に手で作り、commit も upstream も無いブランチは、Orca が作ったものと区別できずに消す。消えるのはブランチの名前だけで、commit は remote にあるものしか指していないので失われない。
3. 紐付いた Issue を、`orca tab create` で内蔵ブラウザのタブに開く。Orca の Issue の参照が URL を持たないときは、番号から `gh issue view` で URL を取る。
4. 作成の画面で選んだエージェントを、`issue-start` を始める指示を付けて `orca agent launch` で起動する。
   選んだエージェントは、Orca がワークスペースに記録する `createdWithAgent`（2 で読む `orca reference list` の出力にある。Orca 1.4.308 で確かめた）で決める。
   指示は、Claude Code なら `/issue-start <Issue の URL>`、Codex なら `$issue-start <Issue の URL>` にする。
   作成画面の注記（`orca reference list` の `.result.worktree.comment`）が空白以外の文字を含む文字列なら、URL の後に、利用者からの追加の指示であることを明記し、注記を原文のまま続ける。
   改行（末尾を含む）や引用符、`$` を保ったまま、全体を `--prompt` の 1 つの引数で渡す。注記が空、空白のみ、文字列以外、または欄がなければ、指示は URL までとする。
   `--surface` を付けないので、Chat と CLI のどちらで起動するかは、Orca のエージェントの設定に従う。
   セットアップの中から呼んだ `orca agent launch` がセットアップの終わりを待つと、セットアップが止まるので、起動を待つ時間に上限を置く。
   上限は環境変数 `ORCA_SETUP_LAUNCH_TIMEOUT`（秒。既定 60）で変えられ、`timeout` で切る（TERM で終わらなければ 5 秒後に KILL する）。
   `timeout` が無い環境（coreutils を入れていない macOS など）では、上限を置けずセットアップが止まり得るので、エージェントを起動せずに、手で送る指示を警告に出して終える。

失敗したときの扱いは、次のとおりである。

| 失敗                                                                            | 扱い                                                           |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `jq` が無い                                                                     | 何もせずにセットアップが失敗する                               |
| 1 の `mise` か `pnpm` が失敗する                                                | セットアップが失敗する（ブランチも Issue のタブもそのまま）    |
| 2 の紐付きを取得できない（`orca reference list` の失敗・JSON として読めない）   | ブランチを残し、Issue のタブも開かず、警告を出して成功で終える |
| 2 のブランチの削除（`git checkout --detach`・`git branch -d`）が失敗する        | セットアップが失敗する                                         |
| 3 の URL を取れない                                                             | タブを開かず、4 も行わずに、警告を出して成功で終える           |
| 3 のタブを開けない                                                              | 画面の補助なので、警告を出して 4 へ進む                        |
| 4 で Claude Code と Codex のほかを選んだ                                        | エージェントを起動せずに、警告を出して成功で終える             |
| 4 でエージェントを選ばずに作った（ブランクターミナルなど）                      | エージェントを起動せずに、理由を出して成功で終える             |
| 4 の `timeout` が無いか、`orca agent launch` が失敗するか、上限までに終わらない | 手で送る指示を警告に出して成功で終える                         |

## 作る

1. Orca の画面で、Issue の一覧から対象の Issue を選ぶ。
2. エージェント（Claude Code か Codex）を選び、作成する。

セットアップの最後に、`setup.sh` が選んだエージェントをもう 1 つ起動し、そのエージェントが `issue-start` を始める。
作成の画面が開いた、入力欄に Issue の URL だけが入ったチャットは使わないので、送らずに閉じる。送ると、同じ Issue で 2 つのエージェントが動く。
このチャットを CLI から送ることも閉じることもできないので、Orca 側の対応（stablyai/orca#9066）を待つ。対応されたら、`setup.sh` が別に起動する処理をやめ、Orca が開くチャットで `issue-start` を始める形に戻すかを決め直す。
`setup.sh` がエージェントを起動しなかったとき（セットアップの出力に理由がある）は、そのチャットで、URL の前に Claude Code なら `/issue-start`、Codex なら `$issue-start` を、空白を挟んで付けて送る。
起動がタイムアウトした場合も、先に別のチャットで作業が始まっていないか確かめる。
注記を入力した場合は、URL の後に利用者からの追加の指示であることを明記し、注記を残して送る。警告に指示の全文があれば、入力欄の内容をその全文で置き換えて送る。
起動に失敗したか上限までに終わらなかったときは、エージェントが起動していないことを確かめてから送る。

Orca は、ワークスペースの名前から作ったブランチ（`<利用者名>/<名前>` の形）を checkout する。
画面から Issue に紐付けて作るときは、このブランチの名前を決められないので、`scripts/orca/setup.sh` が消す。
その後、`issue-start` が `gh issue develop` で `feature/<番号>-<説明>` のブランチを作り、checkout する。
local にある Issue のブランチは、`feature/<番号>-<説明>` の 1 つだけになる。

## 削除する

Orca の画面で、ワークスペースの「ワークツリーを削除」を選ぶ。
Orca は、primary checkout の `orca.yaml` の archive を、ワークスペースを作業ディレクトリにして実行する。
`orca.yaml` は、ブランチで変えたスクリプトで削除を判定しないように、primary checkout の `scripts/orca/archive.sh` を指す。
primary checkout は Orca に登録したフォルダ（`ORCA_ROOT_PATH`）で、この変数が無ければ git の main worktree を使う。primary checkout にこのスクリプトが無ければ、archive が失敗し、Orca はワークスペースを削除しない。
そのため、primary checkout を最新の `main` に保つ（`archive.sh` を変えた PR を merge したら、primary checkout で `git pull` する）。

primary checkout の `.worktreeinclude` に挙げたファイルがワークスペースで primary checkout のものと違うか、ワークスペースにだけあれば、archive.sh は失敗し、Orca はワークスペースを削除しない。archive.sh は、ブランチを確かめる前と、ブランチを消す直前の 2 回比べる。
これらのファイルは git が無視するので、git はワークスペースを消すときに変更を確かめないからである。
ワークスペースに無いファイルは、消しても何も失わないので、削除を止めない（`.worktreeinclude` を入れる前に作ったワークスペースなど）。
止まったときは、残したい変更を primary checkout へコピーするか、要らなければワークスペースのファイルを消してから、もう一度削除する。

削除の前に `scripts/orca/archive.sh` が、`feature/` で始まる今のブランチを、次の 3 つをすべて満たすときに消す。

- このリポジトリの同じ名前のブランチの PR が merge 済みである。fork の PR は数えない。
- このリポジトリの同じ名前のブランチの open の PR が無い。
- ブランチの commit が、すべて PR のベースに取り込まれている。

満たさなければ、archive.sh はブランチを local も remote も消さずに 0 で終わる。その後の Orca の削除で local のブランチがどうなるかは、下の「Orca が消す local のブランチ」にある。
PR を squash merge か rebase merge で取り込むと、ブランチの commit が PR のベースの祖先にならないので、ブランチを残す。このリポジトリの PR は merge commit で取り込む。
このリポジトリは GitHub の「merge したブランチを自動で削除する」（`deleteBranchOnMerge`）を無効にしているので、remote のブランチもこのスクリプトが消す。
同じブランチを別の worktree も checkout しているとき（`git worktree add --force` など）は、その worktree が使っているので、local も remote も残して 0 で終わる。
消すときは、remote を消してから local を消す。remote を消せなければ、local も残してスクリプトが失敗する。
確かめた後に local のブランチへ commit されていれば、local のブランチを消さずにスクリプトが失敗する。
remote のブランチが local と違う commit を指すときは、別の場所から push した commit が取り込まれたかを確かめていないので、merge していないブランチと同じく local も remote も残して 0 で終わる。
merge 済みのときに local もこのスクリプトが消すのは、PR を確かめてから消すためである（Orca の削除は PR を確かめない）。

### Orca が消す local のブランチ

Orca のドキュメント（<https://orca.dev/docs/model/worktrees>）によると、「ワークツリーを削除」はディレクトリと一緒に local のブランチも消す（確認つき）。git が「merge していない commit があるかもしれない」と削除を拒んだときだけ、ブランチを残し、確かめる画面を出す。
ドキュメントは git のどのコマンドで消すかを書いていないが、git の拒否に従うので `git branch -d` 相当とみなす。

`git branch -d` は、upstream を持つブランチなら、upstream に取り込まれていれば消す（main に merge していなくても消す。警告だけ出す）。使い捨てのリポジトリで次を確かめた。

| ブランチ                                  | `git branch -d`              |
| ----------------------------------------- | ---------------------------- |
| upstream あり・push 済み・main に未 merge | 消える（警告だけ出して成功） |
| upstream なし・main に未 merge            | 拒否されて残る               |

そのため、PR を merge していないワークスペースを削除すると、次のようになる見込みである。

- push 済みのブランチ: Orca が local のブランチを消す。remote のブランチは archive.sh も Orca も消さないので、commit は失われない。作業を再開するときは `git switch <ブランチ>` で remote から作り直す。
- push していない commit を持つブランチ: git が拒むので、Orca は local のブランチを残す。

これは許容する（Issue #238 の受け入れ条件「merge していないブランチは削除されない」は、「merge していないブランチの commit を失わない（remote のブランチを残す）」と読む）。
merge した後に、実際の Orca の動作で確かめる。

次のときは、何も消さずにスクリプトが失敗し、Orca はワークスペースを削除しない。

- `jq` が無い。
- PR の一覧を `gh` で取得できないか、JSON の配列として読めない（空の出力を含む）。
- PR のベースを fetch できず、取り込まれたかを判定できない。
- PR は merge 済みだが、commit していない変更が残っている（PR を確かめた直後と、ブランチを消す直前の 2 回確かめる）。
- remote のブランチを消せない。

失敗の理由はスクリプトの出力にある。理由を取り除いてから、もう一度削除する。

## テスト

`scripts/orca/setup.test.ts` と `scripts/orca/archive.test.ts` が、使い捨てのリポジトリと偽の `mise`・`orca`・`gh` で、消す条件と残す条件と、エージェントを起動する条件と起動しない条件を確かめる（`pnpm test` に含まれる）。
