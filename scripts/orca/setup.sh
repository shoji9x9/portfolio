#!/usr/bin/env bash
# Orca が新しいワークスペースを作った後に、そのワークスペースで実行する（orca.yaml の scripts.setup）。
# 何をするかと、失敗したときの扱いは docs/orca-workspace.md にある。
# エージェントは Orca が作成画面の指示を付けて起動するので、ここでは起動しない（起動すると 2 つ動く）。
set -euo pipefail

# jq は mise の管理外なので、無ければ何もせずに失敗させる。成功扱いにすると、Orca のブランチを残し Issue も開いていないことに気付けない。
if ! command -v jq >/dev/null; then
  echo "エラー: jq が無いので、ワークスペースに紐付いた Issue を読めない。エージェントを止め、jq を入れてから、ワークスペースで bash scripts/orca/setup.sh を実行し直す" >&2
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
if [ "$rc" != 0 ]; then
  echo "警告: ワークスペースに紐付いた Issue を取得できないので、ブランチを残し、内蔵ブラウザのタブも開かない: $(cat "$err_file") $refs" >&2
  exit 0
fi
if [ -z "$issue" ]; then
  echo "ワークスペースに GitHub の Issue が紐付いていないので、ブランチを残し、内蔵ブラウザのタブも開かない"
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
    echo "警告: 紐付いた Issue（${number:-番号なし}）の URL を取得できないので、内蔵ブラウザのタブを開かない: $(cat "$err_file")" >&2
    exit 0
  fi
fi

if "$orca_cli" tab create --url "$url" --worktree "path:$worktree" --json >/dev/null; then
  echo "内蔵ブラウザのタブで Issue を開いた: $url"
else
  echo "警告: 内蔵ブラウザのタブで Issue を開けなかった: $url" >&2
fi
