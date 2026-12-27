import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const sources = readdirSync(join(root, "src"), { recursive: true })
  .map(String)
  .filter((file) => file.endsWith(".ts"))
  .map((file) => ({
    file: file.replaceAll("\\", "/"),
    // Without comments, which may well mention these words
    code: readFileSync(join(root, "src", file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, ""),
  }));

const filesWith = (pattern: RegExp) =>
  sources.filter(({ code }) => pattern.test(code)).map(({ file }) => file);

describe("the published package", () => {
  it("brings no other package along", () => {
    for (const field of [
      "dependencies",
      "peerDependencies",
      "optionalDependencies",
      "bundledDependencies",
      "bundleDependencies",
    ]) {
      expect(Object.keys(manifest[field] ?? {}), field).toEqual([]);
    }
  });

  it("runs nothing when it is installed", () => {
    const hooks = ["preinstall", "install", "postinstall", "prepare"];
    expect(hooks.filter((hook) => manifest.scripts[hook])).toEqual([]);
  });

  it("only ships the build, the readme and the license", () => {
    expect([...manifest.files].sort()).toEqual([
      "LICENSE",
      "README.md",
      "dist",
    ]);
  });
});

describe("the source", () => {
  it("imports nothing but itself and the crypto module", () => {
    const imported = sources.flatMap(({ code }) =>
      [
        ...code.matchAll(
          /(?:\bfrom\s+|\bimport\s+|require\(\s*)["']([^"']+)["']/g,
        ),
      ].map((match) => match[1]),
    );
    expect(imported.length).toBeGreaterThan(50);
    expect([
      ...new Set(imported.filter((name) => !name.startsWith("."))),
    ]).toEqual(["crypto"]);
    expect(filesWith(/from ["']crypto["']/)).toEqual(["platform/crypto.ts"]);
  });

  it("does not evaluate text as code", () => {
    expect(
      filesWith(
        /\beval\s*\(|new\s+Function\b|\bimport\s*\(|setTimeout\(\s*["'`]/,
      ),
    ).toEqual([]);
  });

  it("does not use the network, files or processes", () => {
    expect(
      filesWith(
        /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|child_process|process\.(?!env\?\.NODE_ENV)/,
      ),
    ).toEqual([]);
  });

  it("does not use predictable randomness", () => {
    expect(filesWith(/Math\.random/)).toEqual([]);
  });
});
