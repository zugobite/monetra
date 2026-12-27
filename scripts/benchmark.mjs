#!/usr/bin/env node

import { execSync } from "child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";

const RESULTS_FILE = join(process.cwd(), "benchmarks", "history.json");

function getCurrentVersion() {
  try {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    return pkg.version;
  } catch {
    return "unknown";
  }
}

function runBenchmarks() {
  console.log("🚀 Running performance benchmarks...");

  try {
    let report;
    const outputDir = mkdtempSync(join(tmpdir(), "monetra-bench-"));
    const outputFile = join(outputDir, "results.json");
    try {
      execSync(
        `pnpm exec vitest bench --reporter=json --outputFile="${outputFile}"`,
        { stdio: ["ignore", "ignore", "inherit"] },
      );
      report = JSON.parse(readFileSync(outputFile, "utf8"));
    } finally {
      rmSync(outputDir, { recursive: true, force: true });
    }

    const result = {
      timestamp: new Date().toISOString(),
      version: getCurrentVersion(),
      nodeVersion: process.version,
      results: report.testResults
        .flatMap((file) => file.assertionResults)
        .flatMap((test) =>
          (test.benchmarks ?? []).flatMap((benchmark) =>
            benchmark.tasks.map((task) => ({
              name: [...test.ancestorTitles, task.name].join(" - "),
              hz: task.throughput.mean,
              mean: task.latency.mean / 1000, // milliseconds to seconds
            })),
          ),
        ),
    };

    // Load existing results
    let history = [];
    if (existsSync(RESULTS_FILE)) {
      try {
        history = JSON.parse(readFileSync(RESULTS_FILE, "utf8"));
      } catch {
        console.warn("⚠️  Could not parse existing results file");
      }
    }

    // Add new result
    history.push(result);

    // Keep only last 50 runs to avoid file bloat
    if (history.length > 50) {
      history = history.slice(-50);
    }

    // Save results
    writeFileSync(RESULTS_FILE, JSON.stringify(history, null, 2));

    console.log("✅ Benchmark complete!");
    console.log(`📊 Results saved to ${RESULTS_FILE}`);
    console.log(`🔍 Found ${result.results.length} benchmark results`);

    // Show summary of fastest operations
    const topPerformers = result.results
      .filter((r) => r.hz > 0)
      .sort((a, b) => b.hz - a.hz)
      .slice(0, 5);

    console.log("\n🏆 Top 5 Fastest Operations:");
    topPerformers.forEach((perf, i) => {
      const ops =
        perf.hz >= 1000000
          ? `${(perf.hz / 1000000).toFixed(1)}M ops/sec`
          : perf.hz >= 1000
            ? `${(perf.hz / 1000).toFixed(1)}K ops/sec`
            : `${perf.hz.toFixed(0)} ops/sec`;

      console.log(`  ${i + 1}. ${perf.name}: ${ops}`);
    });
  } catch (error) {
    console.error("❌ Benchmark failed:", error.message);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runBenchmarks();
}
