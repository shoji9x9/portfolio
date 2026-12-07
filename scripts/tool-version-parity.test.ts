import { describe, expect, it } from "vitest";

import { extractMiseToolPin } from "./mise-toml";
import { checkToolVersionParity } from "./tool-version-parity";

/** 実際の mise.toml と同じ構造（[tools] の後に [settings] が続く）の最小サンプル。 */
function miseToml(pnpm: string, viteplus: string): string {
  return [
    "# コメント行",
    "[tools]",
    'node = "26.13.1"',
    `pnpm = "${pnpm}"`,
    'wrangler = { version = "4.165.0", allow_builds = ["esbuild"] }',
    `viteplus = "${viteplus}"`,
    '"npm:typescript-language-server" = "6.1.0"',
    "",
    "[settings]",
    'minimum_release_age = "7 days"',
  ].join("\n");
}

type PackageOptions = {
  readonly packageManager?: string;
  readonly devEnginesName?: string;
  readonly devEnginesVersion?: string;
  readonly vite?: string;
};

function packageJson(options: PackageOptions): string {
  return JSON.stringify({
    devDependencies: options.vite === undefined ? {} : { vite: options.vite },
    devEngines: {
      packageManager: {
        name: options.devEnginesName,
        version: options.devEnginesVersion,
        onFail: "warn",
      },
    },
    packageManager: options.packageManager,
  });
}

const CORE_8001 = "npm:@voidzero-dev/vite-plus-core@8.3.8001";

const aligned: PackageOptions = {
  packageManager: "pnpm@12.22.0",
  devEnginesName: "pnpm",
  devEnginesVersion: "12.22.0",
  vite: CORE_8001,
};

type CliOptions = {
  readonly name?: string;
  readonly version?: string;
  readonly vite?: string;
};

/** mise が導入した vp CLI（vite-plus）の package.json。既定は 1.8.0（core 8.3.8001 を要求）。 */
function cliPackageJson(options: CliOptions = {}): string {
  return JSON.stringify({
    name: options.name ?? "vite-plus",
    version: options.version ?? "1.8.0",
    dependencies: { vite: options.vite ?? CORE_8001 },
  });
}

/** 整合している mise.toml（pnpm 12.22.0 / viteplus 1.8.0）。 */
const alignedToml = miseToml("12.22.0", "1.8.0");

type Overrides = {
  readonly toml?: string;
  /** 渡せば CLI の package.json を置き換える（undefined で「読めない」状態を表す）。 */
  readonly cli?: string | undefined;
};

function check(options: PackageOptions, overrides: Overrides = {}): readonly string[] {
  return checkToolVersionParity({
    miseToml: overrides.toml ?? alignedToml,
    packageJson: packageJson(options),
    viteplusCliPackageJson: "cli" in overrides ? overrides.cli : cliPackageJson(),
  });
}

describe("extractMiseToolPin", () => {
  it("[tools] の裸のキーを取り出す", () => {
    expect(extractMiseToolPin(miseToml("12.22.0", "1.6.0"), "viteplus")).toBe("1.6.0");
  });

  it("引用符付きキーを取り出す", () => {
    expect(extractMiseToolPin(miseToml("12.22.0", "1.6.0"), "npm:typescript-language-server")).toBe(
      "6.1.0",
    );
  });

  it("インラインテーブルは対象外", () => {
    expect(extractMiseToolPin(miseToml("12.22.0", "1.6.0"), "wrangler")).toBeUndefined();
  });

  it("キー名の前方一致では拾わない", () => {
    const toml = ["[tools]", 'pnpmx = "1.0.0"'].join("\n");
    expect(extractMiseToolPin(toml, "pnpm")).toBeUndefined();
  });

  it("リテラル文字列（単一引用符）の値も取り出す", () => {
    const toml = ["[tools]", "pnpm = '12.22.0'"].join("\n");
    expect(extractMiseToolPin(toml, "pnpm")).toBe("12.22.0");
  });

  it("[tools] 以外のテーブルの同名キーは拾わない", () => {
    const toml = ["[tools]", 'node = "26.13.1"', "[settings]", 'pnpm = "12.22.0"'].join("\n");
    expect(extractMiseToolPin(toml, "pnpm")).toBeUndefined();
  });
});

describe("checkToolVersionParity", () => {
  it("すべて一致していれば問題なし（CLI 1.8.0 が要求する core 8.3.8001 と一致）", () => {
    expect(check(aligned)).toEqual([]);
  });

  it("mise の pnpm だけ上げた状態を packageManager と devEngines の両方で検出する（Issue #219 の形）", () => {
    const problems = check({
      ...aligned,
      packageManager: "pnpm@12.18.0",
      devEnginesVersion: "12.18.0",
    });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('packageManager = "pnpm@12.18.0"');
    expect(problems[1]).toContain('devEngines.packageManager.version = "12.18.0"');
  });

  it("packageManager の整合性ハッシュは版の比較から除く", () => {
    expect(
      check({
        ...aligned,
        packageManager: "pnpm@12.22.0+sha512.0123abcd",
      }),
    ).toEqual([]);
  });

  it("devEngines だけ取り残された状態を検出する", () => {
    const problems = check({
      ...aligned,
      devEnginesVersion: "12.18.0",
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("devEngines.packageManager.version");
  });

  it("viteplus だけ上げた状態（エイリアスが旧 CLI の要求のまま）を検出する", () => {
    const problems = check(aligned, {
      toml: miseToml("12.22.0", "1.9.0"),
      cli: cliPackageJson({ version: "1.9.0", vite: "npm:@voidzero-dev/vite-plus-core@8.4.0" }),
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('CLI が要求するのは "npm:@voidzero-dev/vite-plus-core@8.4.0"');
  });

  it("旧来の規則（エイリアスを CLI と同じ版）で書いた状態を検出する", () => {
    const problems = check({
      ...aligned,
      vite: "npm:@voidzero-dev/vite-plus-core@1.8.0",
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      'package.json の vite = "npm:@voidzero-dev/vite-plus-core@1.8.0"',
    );
  });

  it("vite エイリアスだけ上げた状態を検出する", () => {
    const problems = check({
      ...aligned,
      vite: "npm:@voidzero-dev/vite-plus-core@8.4.0",
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("@8.4.0");
  });

  it("導入先の CLI が mise.toml の版と異なれば報告する（防御）", () => {
    const problems = check(aligned, { toml: miseToml("12.22.0", "1.9.0") });
    expect(problems).toEqual([
      expect.stringContaining('mise.toml の viteplus = "1.9.0" と異なります'),
    ]);
  });

  it("CLI の package.json を読めなければ報告する（検査を黙って省かない）", () => {
    expect(check(aligned, { cli: undefined })).toEqual([
      expect.stringContaining("package.json を読めません"),
    ]);
  });

  it("CLI の package.json が vite-plus のものでなければ報告する", () => {
    for (const broken of [cliPackageJson({ name: "mise-npm-install" }), "{", "[]"]) {
      expect(check(aligned, { cli: broken })).toEqual([
        expect.stringContaining('"vite-plus" のものとして読めません'),
      ]);
    }
  });

  it("CLI が core をエイリアスで宣言していなければ報告する", () => {
    const problems = check(aligned, { cli: cliPackageJson({ vite: "^8.4.0" }) });
    expect(problems).toEqual([expect.stringContaining("要求する core の版を読み取れません")]);
  });

  it("vite が上流 vite（エイリアスでない）なら形式エラーにする", () => {
    const problems = check({ ...aligned, vite: "^8.3.0" });
    expect(problems).toEqual([expect.stringContaining("devDependencies.vite は")]);
  });

  it("packageManager が pnpm でなければ形式エラーにする", () => {
    const problems = check({
      ...aligned,
      packageManager: "npm@11.0.0",
    });
    expect(problems).toEqual([expect.stringContaining("packageManager は")]);
  });

  it("devEngines の name が pnpm でなければ形式エラーにする", () => {
    const problems = check({ ...aligned, devEnginesName: "npm" });
    expect(problems).toEqual([expect.stringContaining('name は "pnpm"')]);
  });

  it("値が欠落していればそれぞれ報告する", () => {
    const problems = check({});
    expect(problems).toHaveLength(3);
    expect(problems.join("\n")).toContain("未定義");
  });

  it("mise.toml に pnpm / viteplus が無ければ報告する", () => {
    const problems = check(aligned, { toml: ["[tools]", 'node = "26.13.1"'].join("\n") });
    expect(problems).toEqual([
      expect.stringContaining("pnpm のバージョン指定"),
      expect.stringContaining("viteplus のバージョン指定"),
    ]);
  });

  it("package.json が JSON オブジェクトでなければ報告する", () => {
    for (const broken of ["{", "[]", "null"]) {
      expect(
        checkToolVersionParity({
          miseToml: alignedToml,
          packageJson: broken,
          viteplusCliPackageJson: cliPackageJson(),
        }),
      ).toEqual([expect.stringContaining("JSON オブジェクトとして解析できません")]);
    }
  });
});
