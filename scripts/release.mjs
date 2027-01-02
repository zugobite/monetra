#!/usr/bin/env node

// Decides what publish.yml may send to npm, from the tag of the GitHub release:
//
//   v4.0.0-rc.1  a trial version. npm gives it to people who ask for
//                "@next", and to nobody else.
//   v4.0.0       the release. Everyone who installs the package gets it.
//
// A trial version is built from the same commit as the release that follows, so
// package.json has 4.0.0 in both cases.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @param {object} release
 * @param {string} release.tag - Tag of the GitHub release.
 * @param {boolean} release.prerelease - "Set as a pre-release" on GitHub.
 * @param {string} release.version - Version in package.json.
 * @param {string} release.changelog - Content of CHANGELOG.md.
 * @param {string} release.baseline - Version in tests/published/approved.json.
 * @param {string} release.latest - Version that npm installs now.
 * @returns {{ version: string, channel: "latest" | "next" }}
 */
export function planRelease({
  tag,
  prerelease,
  version,
  changelog,
  baseline,
  latest,
}) {
  const match = /^v(\d+\.\d+\.\d+)(-rc\.[1-9]\d*)?$/.exec(tag);
  if (!match) {
    throw new Error(`The tag ${tag} is not like v1.2.3 or v1.2.3-rc.1`);
  }
  const [, base, trial = ""] = match;
  if (base !== version) {
    throw new Error(`The tag ${tag} does not fit ${version} in package.json`);
  }
  // Both say the same, so a forgotten check box cannot reach everyone
  if (Boolean(trial) !== prerelease) {
    throw new Error(
      trial
        ? `${tag} is a trial version: set the GitHub release as a pre-release`
        : `The GitHub release is a pre-release, but ${tag} has no -rc.1`,
    );
  }
  if (!changelog.includes(`\n## [${version}] - `)) {
    throw new Error(`CHANGELOG.md has no dated section for ${version}`);
  }
  if (baseline !== latest) {
    throw new Error(
      `The tests compare with ${baseline}, but npm installs ${latest}`,
    );
  }
  return { version: base + trial, channel: trial ? "next" : "latest" };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { name, version } = JSON.parse(readFileSync("package.json", "utf8"));
  const plan = planRelease({
    tag: process.env.RELEASE_TAG ?? "",
    prerelease: process.env.RELEASE_IS_PRERELEASE === "true",
    version,
    changelog: readFileSync("CHANGELOG.md", "utf8"),
    baseline: JSON.parse(readFileSync("tests/published/approved.json", "utf8"))
      .baseline,
    latest: execFileSync("npm", ["view", name, "dist-tags.latest"], {
      encoding: "utf8",
    }).trim(),
  });
  console.log(`${name} ${plan.version} goes to "${plan.channel}"`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${plan.version}\nchannel=${plan.channel}\n`,
    );
  }
}
