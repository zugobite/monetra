// Makes random calls on the built package and writes each one as a line of
// JSON, for check.py to compare with the exact answer. Run `pnpm run build`
// first, then `pnpm run test:exact`. SEED=123 gives other numbers.

import { once } from "node:events";
import * as lib from "monetra";
import { financialCases } from "./financial.mjs";
import { moneyCases } from "./money.mjs";

let seed = Number(process.env.SEED ?? 20270102);

/** A whole number from min up to and including max. */
function pick(min, max) {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const fraction = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return min + Math.floor(fraction * (max - min + 1));
}

const lines = [];
function add(call, args, run) {
  let result;
  try {
    result = run();
  } catch (error) {
    result = `throws ${error.name}: ${error.message}`;
  }
  lines.push(JSON.stringify([call, args, result]));
}

moneyCases(lib, add, pick);
financialCases(lib, add, pick);

// Shows check.py that nothing is missing when this script fails halfway
lines.push(JSON.stringify(["end", lines.length, null]));
for (const line of lines) {
  if (!process.stdout.write(`${line}\n`)) await once(process.stdout, "drain");
}
