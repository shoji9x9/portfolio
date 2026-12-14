#!/usr/bin/env bash
# Orca が新しいワークスペースを作った後に、そのワークスペースで実行する（orca.yaml の scripts.setup）。
# 何をするかと、失敗したときの扱いは docs/orca-workspace.md にある。
set -euo pipefail

# jq は mise の管理外なので、無ければ何もせずに失敗させる。成功扱いにすると、Orca のブランチを残したまま Issue も開かずにエージェントが起動する。
if ! command -v jq >/dev/null; then
  echo "エラー: jq が無いので、ワークスペースに紐付いた Issue を読めない。jq を入れてから、ワークスペースを作り直す" >&2
  exit 1
fi

worktree="${ORCA_WORKTREE_PATH:-$PWD}"
cd "$worktree"

# 新しいパスの worktree は mise の信頼の設定を引き継がないので、最初に信頼する。
mise trust
mise install
# Orca が実行する bash は、mise を有効にしたシェルとは限らないので、pnpm を mise exec で起動する。
mise exec -- pnpm install --frozen-lockfile

orca_cli="${ORCA_CLI_COMMAND:-orca}"
rc=0
# stderr を JSON に含めると、成功しても警告を出したときに jq が読めないので、stderr は別に受ける。
err_file="$(mktemp)"
trap 'rm -f "$err_file"' EXIT
refs="$("$orca_cli" reference list --worktree "path:$worktree" --json 2>"$err_file")" || rc=$?
if [ "$rc" = 0 ]; then
  # Orca の版や作り方によって、Issue の参照が url を持たないことがある（number は持つ）。紐付きは参照があるかで判定する。
  issue="$(printf '%s' "$refs" | jq -c 'first(.result.references[]? | select(.provider == "github" and .type == "issue")) // empty')" || rc=$?
fi
if [ "$rc" = 0 ]; then
  # ワークスペースを作った時刻（ミリ秒）。無ければ空にし、ブランチを残す。
  created_ms="$(printf '%s' "$refs" | jq -r '.result.worktree.createdAt // empty | numbers | floor')" || rc=$?
fi
if [ "$rc" = 0 ]; then
  # 作成の画面で選んだエージェント。選ばずに作ったときは空にする（最後の issue-start の起動で使う）。
  agent="$(printf '%s' "$refs" | jq -r '.result.worktree.createdWithAgent // empty | strings')" || rc=$?
fi
if [ "$rc" = 0 ]; then
  # 作成の画面で入力した注記。無いときと、空白と改行だけのときは、入力しなかったとみなして空にする。
  # $(...) は末尾の改行を取り除くので、jq が末尾に . を足し、取り出した後に外す。
  comment="$(printf '%s' "$refs" | jq -j '((.result.worktree.comment | strings | select(test("\\S"))) // "") + "."')" || rc=$?
  comment="${comment%.}"
fi
if [ "$rc" != 0 ]; then
  echo "警告: ワークスペースに紐付いた Issue を取得できないので、ブランチを残し、内蔵ブラウザのタブを開かず、issue-start を始めるエージェントも起動しない: $(cat "$err_file") $refs" >&2
  exit 0
fi
if [ -z "$issue" ]; then
  echo "ワークスペースに GitHub の Issue が紐付いていないので、ブランチを残し、内蔵ブラウザのタブを開かず、issue-start を始めるエージェントも起動しない"
  exit 0
fi

# issue-start が gh issue develop で feature/<番号>-<説明> のブランチを作るので、Orca が作ったブランチは使われずに残る。
# Orca が作ったブランチは、upstream（追跡先の参照が消えていても、設定が残っていれば持つとみなす）も、origin の同じ名前のブランチも、remote に無い commit も持たない。どれかを持つブランチは、既存のブランチで作業するので残す。
# 既存のローカルのブランチでワークスペースを作ったときも残すため、ブランチの reflog が作った記録の 1 件だけで、その時刻がワークスペースを作った時刻の 5 分前より後のときだけ消す。
branch="$(git branch --show-current)"
created_by_orca=false
if [ -n "$branch" ] && [ -n "$created_ms" ]; then
  reflog="$(git reflog show --date=unix --format=%gd "refs/heads/$branch" --)" || reflog=""
  if [ -n "$reflog" ] && [ "$(printf '%s\n' "$reflog" | wc -l)" -eq 1 ]; then
    branch_created="${reflog##*@\{}"
    branch_created="${branch_created%\}}"
    if [ "$branch_created" -ge $((created_ms / 1000 - 300)) ]; then
      created_by_orca=true
    fi
  fi
fi
if [ -z "$branch" ]; then
  echo "detached HEAD なので、消すブランチは無い"
elif [ "$created_by_orca" != true ]; then
  echo "ブランチ $branch はワークスペースと同時に作られたものと確かめられないので残す"
elif git rev-parse --verify --quiet "$branch@{upstream}" >/dev/null \
  || git config --get "branch.$branch.merge" >/dev/null \
  || git rev-parse --verify --quiet "refs/remotes/origin/$branch" >/dev/null \
  || [ "$(git rev-list --count HEAD --not --remotes)" != 0 ]; then
  echo "ブランチ $branch で作業するので残す"
else
  git checkout --quiet --detach
  # 同じ commit で detached HEAD にしたので、-d は消せる。commit を失うブランチなら -d が拒否する。
  git branch -d "$branch"
  echo "Orca が作ったブランチ $branch を消した。issue-start が feature/ のブランチを作る"
fi

url="$(printf '%s' "$issue" | jq -r '.url // empty')"
if [ -z "$url" ]; then
  number="$(printf '%s' "$issue" | jq -r '.number // empty')"
  rc=0
  if [ -n "$number" ]; then
    url="$(gh issue view "$number" --json url --jq .url 2>"$err_file")" || rc=$?
  fi
  if [ "$rc" != 0 ] || [ -z "$url" ]; then
    echo "警告: 紐付いた Issue（${number:-番号なし}）の URL を取得できないので、内蔵ブラウザのタブを開かず、issue-start を始めるエージェントも起動しない: $(cat "$err_file")" >&2
    exit 0
  fi
fi

if "$orca_cli" tab create --url "$url" --worktree "path:$worktree" --json >/dev/null; then
  echo "内蔵ブラウザのタブで Issue を開いた: $url"
else
  echo "警告: 内蔵ブラウザのタブで Issue を開けなかった: $url" >&2
fi

# 作成の画面で選んだエージェントを、issue-start を始める指示を付けて起動する。
# Issue の一覧から作ると、Orca はエージェントのチャットの入力欄に Issue の URL を入れるだけで送らず、orca.yaml の issueCommand も使わない。
# そのチャットは、最初のメッセージを送るまでエージェントのセッションにならず（orca agent list に出ない）、orca agent send で送れない。
# そのため、同じエージェントを orca agent launch で別に起動する（shoji9x9/quipcam#224、Orca 1.4.302 で確かめた）。
# 選んだエージェントは、Orca がワークスペースに記録する createdWithAgent で決める（冒頭の reference list の出力から読んだ）。
case "$agent" in
  claude) prompt="/issue-start $url" ;;
  codex) prompt="\$issue-start $url" ;;
  "")
    echo "ワークスペースを作るときにエージェントが選ばれていないので、issue-start を始めるエージェントを起動しない"
    exit 0
    ;;
  *)
    echo "警告: エージェント $agent では issue-start の呼び出し方が決まっていないので、エージェントを起動しない" >&2
    exit 0
    ;;
esac
# 注記は作成の画面が開いたチャットにだけ入り、そのチャットは使わないので、注記を指示に足して作業するエージェントに渡す。
# 注記は 1 つの引数として渡すので、改行・引用符・$ も元の文字のまま届く。
if [ -n "$comment" ]; then
  prompt="$prompt

ワークスペースを作るときに利用者が入力した注記を、利用者の追加の指示として扱う。注記は次のとおりである。

$comment"
fi

# --surface を付けないので、エージェントを Chat と CLI のどちらで起動するかは、Orca の設定に従う。
# launch がセットアップの終わりを待つと、セットアップが launch を待って止まるので、上限を置く。
# 上限は coreutils の timeout で切る。TERM で終わらない launch でセットアップが止まらないよう、-k で 5 秒後に KILL する（そのときの終了コードは 137）。
# timeout が無い環境（coreutils を入れていない macOS など）では、上限を置けずセットアップが止まり得るので、起動せずに手で送る指示を出す。
if ! command -v timeout >/dev/null; then
  echo "警告: timeout が無く、起動を待つ時間に上限を置けないので、$agent を起動しない。作成の画面が開いたチャットで issue-start を手で送る: $prompt" >&2
  exit 0
fi
launch_timeout="${ORCA_SETUP_LAUNCH_TIMEOUT:-60}"
rc=0
timeout -k 5 "$launch_timeout" "$orca_cli" agent launch --agent "$agent" --worktree "path:$worktree" --prompt "$prompt" --json >/dev/null || rc=$?
if [ "$rc" != 0 ]; then
  if [ "$rc" = 124 ] || [ "$rc" = 137 ]; then
    reason="$launch_timeout 秒待っても終わらない"
  else
    reason="終了コード $rc"
  fi
  echo "警告: $agent を起動できなかった（$reason）。エージェントが起動していないことを確かめてから、作成の画面が開いたチャットで issue-start を手で送る: $prompt" >&2
  exit 0
fi
echo "$agent を起動し、issue-start を始める指示を送った: $prompt"
