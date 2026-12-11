// vitest が各テストファイルの前に読む（vite.config.ts の test.setupFiles）。
//
// git のフックの中（worktree での pre-push など）でテストが走ると、git が渡した GIT_DIR などが
// process.env に入っている。テストが起動する git やスクリプトがそれを引き継ぐと、使い捨てのリポジトリではなく
// フックを起動したリポジトリを書き換える（Issue #238 で core.bare と作業ブランチを壊した）。
// 子プロセスを起動するテストごとに気を付けるのではなく、ここで一度に取り除く。
for (const key of Object.keys(process.env)) {
  if (key.startsWith("GIT_")) {
    delete process.env[key];
  }
}
