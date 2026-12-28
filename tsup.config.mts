import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/ledger/index.ts',
    'src/financial/index.ts',
    'src/tokens/index.ts',
  ],
  format: ['cjs', 'esm'],
  dts: false,
  // Every entry point has to share one Money class and one currency registry.
  // Without splitting, each gets its own copy and values cannot cross between
  // "monetra" and "monetra/financial".
  splitting: true,
  sourcemap: false,
  // Anyone auditing the package can read what they install. Applications that
  // want smaller files minify them in their own build.
  minify: false,
  // Errors report `constructor.name`, which bundling could otherwise change.
  keepNames: true,
  treeshake: true,
  clean: true,
});
