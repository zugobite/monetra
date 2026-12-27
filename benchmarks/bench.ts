import { test } from "vitest";

/**
 * Registers one benchmark. Vitest 5 hands `bench` to each test instead of
 * exporting it.
 */
export function bench(name: string, fn: () => void): void {
  test(name, async ({ bench: run }) => {
    await run(name, fn).run();
  });
}
