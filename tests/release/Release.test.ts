import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error A script without types
import { planRelease } from "../../scripts/release.mjs";

const release = {
  tag: "v4.0.0",
  prerelease: false,
  version: "4.0.0",
  changelog: "# Changelog\n\n## [4.0.0] - 2027-01-02\n",
  baseline: "3.1.0",
  latest: "3.1.0",
};
const trial = { ...release, tag: "v4.0.0-rc.1", prerelease: true };

describe("what a GitHub release sends to npm", () => {
  it("gives a release to everyone", () => {
    expect(planRelease(release)).toEqual({
      version: "4.0.0",
      channel: "latest",
    });
  });

  it("gives a trial version only to people who ask for it", () => {
    expect(planRelease(trial)).toEqual({
      version: "4.0.0-rc.1",
      channel: "next",
    });
    expect(planRelease({ ...trial, tag: "v4.0.0-rc.12" }).channel).toBe("next");
  });

  it.each([
    [
      "a trial version that is not a pre-release",
      { ...trial, prerelease: false },
      /pre-release/,
    ],
    [
      "a pre-release without a trial version",
      { ...release, prerelease: true },
      /no -rc\.1/,
    ],
    [
      "another version than package.json",
      { ...release, tag: "v4.0.1" },
      /does not fit/,
    ],
    [
      "a trial of another version",
      { ...trial, tag: "v4.1.0-rc.1" },
      /does not fit/,
    ],
    [
      "a version that is not in the changelog",
      { ...release, changelog: "## [Unreleased]\n" },
      /CHANGELOG/,
    ],
    [
      "a comparison with an old version",
      { ...release, latest: "3.2.0" },
      /compare with 3\.1\.0/,
    ],
    ["a tag without a version", { ...release, tag: "latest" }, /is not like/],
    [
      "another kind of trial version",
      { ...trial, tag: "v4.0.0-beta.1" },
      /is not like/,
    ],
    [
      "a tag with a command in it",
      { ...release, tag: "v4.0.0;ls" },
      /is not like/,
    ],
  ])("refuses %s", (_, input, message) => {
    expect(() => planRelease(input)).toThrow(message);
  });
});

describe("publish.yml", () => {
  const workflow = readFileSync(
    resolve(__dirname, "../../.github/workflows/publish.yml"),
    "utf8",
  );

  it("checks everything before it publishes", () => {
    const steps = [
      "node scripts/release.mjs",
      "pnpm test",
      "pnpm run build",
      "pnpm run test:package",
      "pnpm run test:exact",
      "pnpm publish",
    ].map((step) => workflow.indexOf(step));
    expect(steps).not.toContain(-1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  it("never publishes without a channel", () => {
    expect(workflow.match(/pnpm publish.*/g)).toEqual([
      'pnpm publish --tag "$CHANNEL" --provenance --access public --no-git-checks',
    ]);
  });
});
