/**
 * mise 管理ツールと `package.json` の版の一致検査（純ロジック）。
 *
 * なぜ必要か:
 *   次の 2 組は、対になる版を複数のファイルへ手で書いている。どちらも 1 か所の更新漏れを
 *   既存の検査では早く・直接には落とせない。
 *
 *   1. pnpm: `mise.toml` の `pnpm`、`package.json` の `packageManager`、
 *      `devEngines.packageManager.version`。`devEngines` は `onFail: "warn"` のため、
 *      ずれても警告が出るだけでコマンドは成功し、CI は green のまま通る
 *      （実測 2026-11-26 / Issue #219: mise を 12.22.0、package.json を 12.18.0 にした状態で
 *      `pnpm --version` は `[WARN] This project is configured to use 12.18.0 of pnpm` を出して成功した）。
 *   2. viteplus: `mise.toml` の `viteplus`（vp CLI）と、`package.json` の `vite`
 *      （`npm:@voidzero-dev/vite-plus-core@<版>` のエイリアス）。ずれると `vp build` が起動前に
 *      厳密一致エラーで落ちるが（docs/dependency-policy.md「vite は Vite+ core のエイリアスで
 *      管理する」）、CI では最後のほうの Build まで進んでから分かり、原因も読み取りにくい。
 *
 * pnpm は 3 か所を等値で比べる。viteplus は CLI と core の版が別系統のため（1.7.0 から。
 * docs/dependency-policy.md「CLI と core の版の対応」）、`mise.toml` の版とは比べず、
 * **mise が導入した CLI 自身の `package.json` が宣言する `vite`**（`vp build` が要求する版）を正として
 * `package.json` の `vite` と文字列で等値比較する。
 *
 * 参照するのは宣言（`mise.toml` / `package.json` / CLI の `package.json`）であり、`pnpm-lock.yaml` の
 * `packageManagerDependencies` や解決済みのエイリアス先は見ない。lockfile は
 * `pnpm install --frozen-lockfile`（CI）が package.json との食い違いを検出する。
 */

import { extractMiseToolPin } from "./mise-toml";

/** 検査対象のファイル内容。呼び出し側（CLI / テスト）が読み込んで渡す。 */
export type ToolVersionSources = {
  /** `mise.toml` の内容。 */
  readonly miseToml: string;
  /** `package.json` の内容。 */
  readonly packageJson: string;
  /**
   * mise が導入した vp CLI（npm パッケージ `vite-plus`）の `package.json` の内容。
   * 見つからない・読めない場合は undefined（呼び出し側が理由を別途出力する）。
   */
  readonly viteplusCliPackageJson: string | undefined;
};

/** `vite` エイリアスの接頭辞。版はこの後ろに続く。 */
const VITE_ALIAS_PREFIX = "npm:@voidzero-dev/vite-plus-core@";

/** mise の npm バックエンドが導入する vp CLI のパッケージ名。 */
const VITEPLUS_CLI_PACKAGE = "vite-plus";

/** `packageManager` の接頭辞。版はこの後ろに続く。 */
const PACKAGE_MANAGER_PREFIX = "pnpm@";

type PackageFields = {
  readonly packageManager: string | undefined;
  readonly devEnginesName: string | undefined;
  readonly devEnginesVersion: string | undefined;
  readonly vite: string | undefined;
};

/** `value` がオブジェクト（配列・null 以外）なら、そのキー `key` の値を返す。 */
function property(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  // 型アサーションを使わず、自身のプロパティだけを unknown として取り出す
  // （oxlint の typescript/no-unsafe-type-assertion に合わせる。any は unknown へ受けて広げない）。
  const found: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return found;
}

function stringProperty(value: unknown, ...path: readonly string[]): string | undefined {
  let current = value;
  for (const key of path) current = property(current, key);
  return typeof current === "string" ? current : undefined;
}

/** JSON をオブジェクト（配列・null 以外）として解析する。それ以外・構文エラーは undefined。 */
function parseJsonObject(json: string): object | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  return parsed;
}

/**
 * `package.json` から検査に使う値を取り出す。JSON 自体が読めない、またはオブジェクトでない
 * 場合は undefined を返して呼び出し側に区別させる。
 */
function readPackageFields(packageJson: string): PackageFields | undefined {
  const parsed = parseJsonObject(packageJson);
  if (parsed === undefined) return undefined;

  return {
    packageManager: stringProperty(parsed, "packageManager"),
    devEnginesName: stringProperty(parsed, "devEngines", "packageManager", "name"),
    devEnginesVersion: stringProperty(parsed, "devEngines", "packageManager", "version"),
    vite: stringProperty(parsed, "devDependencies", "vite"),
  };
}

/** 値を報告用に表示する（未定義はそのまま「未定義」）。 */
function shown(value: string | undefined): string {
  return value === undefined ? "未定義" : `"${value}"`;
}

/** pnpm の 3 か所の一致を検査する。 */
function checkPnpm(miseToml: string, fields: PackageFields): readonly string[] {
  const misePin = extractMiseToolPin(miseToml, "pnpm");
  if (misePin === undefined) {
    return ["mise.toml: [tools] テーブルに pnpm のバージョン指定が見つかりません。"];
  }

  const problems: string[] = [];

  const { packageManager } = fields;
  if (packageManager?.startsWith(PACKAGE_MANAGER_PREFIX) !== true) {
    problems.push(
      `package.json: packageManager は "${PACKAGE_MANAGER_PREFIX}<版>" 形式にしてください` +
        `（実際: ${shown(packageManager)}）。`,
    );
  } else if (
    // corepack 形式の整合性ハッシュ（`pnpm@<版>+sha512.<hex>`）は版の一部ではないので除いて比べる。
    packageManager.slice(PACKAGE_MANAGER_PREFIX.length).split("+")[0] !== misePin
  ) {
    problems.push(
      `pnpm の版が一致していません: mise.toml の pnpm = "${misePin}"、` +
        `package.json の packageManager = "${packageManager}"。`,
    );
  }

  if (fields.devEnginesName !== "pnpm") {
    problems.push('package.json: devEngines.packageManager.name は "pnpm" にしてください。');
  } else if (fields.devEnginesVersion !== misePin) {
    problems.push(
      `pnpm の版が一致していません: mise.toml の pnpm = "${misePin}"、` +
        "package.json の devEngines.packageManager.version = " +
        `${shown(fields.devEnginesVersion)}。`,
    );
  }

  return problems;
}

/**
 * viteplus の検査。mise が導入した CLI の `package.json` が宣言する `vite` と、
 * プロジェクトの `vite` エイリアスを等値で比べる。
 */
function checkViteplus(
  miseToml: string,
  fields: PackageFields,
  cliPackageJson: string | undefined,
): readonly string[] {
  const misePin = extractMiseToolPin(miseToml, "viteplus");
  if (misePin === undefined) {
    return ["mise.toml: [tools] テーブルに viteplus のバージョン指定が見つかりません。"];
  }

  const { vite } = fields;
  if (vite?.startsWith(VITE_ALIAS_PREFIX) !== true) {
    return [
      `package.json: devDependencies.vite は "${VITE_ALIAS_PREFIX}<版>" 形式にしてください` +
        `（実際: ${shown(vite)}）。`,
    ];
  }

  if (cliPackageJson === undefined) {
    return [
      `mise が導入した viteplus ${misePin} の package.json を読めません。` +
        "`mise install` で導入してから再実行してください。",
    ];
  }
  const cli = parseJsonObject(cliPackageJson);
  const cliName = stringProperty(cli, "name");
  const cliVersion = stringProperty(cli, "version");
  if (cli === undefined || cliName !== VITEPLUS_CLI_PACKAGE) {
    return [
      `viteplus の package.json が "${VITEPLUS_CLI_PACKAGE}" のものとして読めません` +
        `（name: ${shown(cliName)}）。mise の導入先の構成が変わった可能性があります。`,
    ];
  }
  // `mise where viteplus` は mise.toml の版の導入先を返し、未導入なら失敗する（上の undefined 経路）。
  // ここに来るのは導入先の中身が別の版だった場合（mise の配置の変化など）で、防御として残す。
  // mise.toml は版を完全一致で固定する前提（mise.toml 冒頭の方針）なので、文字列で比べる。
  if (cliVersion !== misePin) {
    return [
      `導入済みの viteplus（${shown(cliVersion)}）が mise.toml の viteplus = "${misePin}" と` +
        "異なります。mise の導入先の構成が変わった可能性があります。",
    ];
  }

  const required = stringProperty(cli, "dependencies", "vite");
  if (required?.startsWith(VITE_ALIAS_PREFIX) !== true) {
    return [
      `viteplus ${misePin} が要求する core の版を読み取れません` +
        `（dependencies.vite: ${shown(required)}）。上流の配布形式が変わった可能性があります。`,
    ];
  }
  if (vite === required) return [];
  return [
    `vite エイリアスが viteplus ${misePin} の要求と一致していません: ` +
      `package.json の vite = "${vite}"、CLI が要求するのは "${required}"。`,
  ];
}

/**
 * 整合検査を実行し、問題を人が読めるメッセージの配列で返す。
 * 空配列なら整合している。
 */
export function checkToolVersionParity(sources: ToolVersionSources): readonly string[] {
  const fields = readPackageFields(sources.packageJson);
  if (fields === undefined) {
    return ["package.json: JSON オブジェクトとして解析できません（構文を確認してください）。"];
  }
  return [
    ...checkPnpm(sources.miseToml, fields),
    ...checkViteplus(sources.miseToml, fields, sources.viteplusCliPackageJson),
  ];
}
