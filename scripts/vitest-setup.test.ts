// scripts/vitest-setup.ts が、git のフックから渡された GIT_* をテストの環境から取り除くこと（Issue #238）。
// git のフックの外で実行すると GIT_* は元から無いので、GIT_DIR を付けて実行したときに意味を持つ。
import { expect, test } from "vitest";

test("テストの環境に GIT_* が残っていない", () => {
  expect(Object.keys(process.env).filter((key) => key.startsWith("GIT_"))).toEqual([]);
});
