// scripts/vitest-setup.ts が、git のフックから渡された GIT_* をテストの環境から取り除くこと（Issue #238）。
import { expect, test } from "vitest";

import { removeGitEnv } from "./vitest-setup";

test("GIT_* だけを取り除き、ほかの環境変数は残す", () => {
  const env: NodeJS.ProcessEnv = {
    GIT_DIR: "/repo/.git",
    GIT_WORK_TREE: "/repo",
    GIT_INDEX_FILE: "/repo/.git/index",
    PATH: "/usr/bin",
    MY_GIT_DIR: "keep",
  };
  removeGitEnv(env);
  expect(env).toEqual({ PATH: "/usr/bin", MY_GIT_DIR: "keep" });
});

// setupFiles に登録していることの確認。git のフックの外では GIT_* は元から無いので、
// GIT_DIR を付けて実行したとき（pre-push など）に意味を持つ。
test("テストの環境に GIT_* が残っていない", () => {
  expect(Object.keys(process.env).filter((key) => key.startsWith("GIT_"))).toEqual([]);
});
