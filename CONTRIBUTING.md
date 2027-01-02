# Contributing to Monetra

First off, thanks for taking the time to contribute! Monetra is a critical financial framework, and we value correctness above all else.

## How to Contribute

1.  **Fork the repository**
2.  **Checkout the target version branch**
    *   Identify the version you are working on (e.g., `v2.2.0`).
    *   Checkout that branch from your fork.
    *   *Do not target `main` or `dev` unless specifically instructed.*
3.  **Create your feature branch** from that version branch (`git checkout -b feature/amazing-feature`)
4.  **Commit your changes** (`git commit -m 'feat: add amazing feature'`)
5.  **Push to the branch** (`git push origin feature/amazing-feature`)
6.  **Open a Pull Request** targeting the version branch you started from.

## Guidelines

### Issue Tracking & Roadmap

We use [GitHub Projects](https://github.com/users/zugobite/projects/2) to track our roadmap and active development.

- **Before starting work**: Please check the "In Progress" column to ensure no one else is working on the same task.
- **Picking up an issue**: Comment on the issue asking to be assigned, so we can move it to "In Progress".
- **Status Updates**: Check the board for the latest status on features and bugs.

### Using AI

AI tools are welcome. Say so in the pull request, and read the [AI Policy](AI_POLICY.md) first.

### Code Style

- We use **TypeScript** with `strict: true`.
- No floating-point arithmetic is allowed.
- All operations must be immutable.
- Run `pnpm run lint` to ensure code style compliance.

### Testing

- **Correctness and Rigor are paramount.**
- Since Monetra is a financial framework, we uphold strict standards for testing and reliability.
- All new features must include comprehensive unit tests.
- **Work will not be merged if it does not pass all coverage and mutation tests.**
- Run `pnpm test` to verify your changes.
- Run `pnpm run test:exact` if you change a calculation.
- Run `pnpm test:coverage` to check code coverage.
- Run `pnpm test:mutation` to run mutation testing.
- Ensure 100% test coverage for new logic.

### Documentation

- Update `README.md` or `docs/` if you change public APIs.
- Add TSDoc comments to all exported functions and classes.

### Commits

- Keep commits atomic and well-described.
- We follow [Conventional Commits](https://www.conventionalcommits.org/) (e.g., `feat: add allocation`, `fix: rounding error`).

## Changing What the Package Does

The tests in `tests/published` make thousands of calls on the version that people have installed, `monetra-published`, and on your version. When a result is not the same, they fail and show both results.

- **You did not mean to change it.** Fix your change.
- **You did.** Run `pnpm run compare:update`. It adds the difference to `tests/published/approved.json`. Replace the placeholder with the reason, and add the change to `CHANGELOG.md`. The tests fail until every difference has a reason.

Add a case for each function you add. The tests fail for a function that no case calls, once it is published.

`pnpm run test:exact` compares random calculations with exact answers from a separate Python program. Run `pnpm run build` first. You need Python 3.10 or newer, and nothing else. When you add a calculation, add it in `scripts/exact` as well. Work out the answer from the definition, not from the TypeScript code.

## Releasing

For maintainers. A GitHub release starts `publish.yml`, and its tag decides who gets the version.

1. Merge a pull request with the new version in `package.json` and a dated section in `CHANGELOG.md`.
2. Publish a **trial version**: a GitHub release with a tag such as `v4.0.0-rc.1`, set as a pre-release. npm gives it only to people who run `npm install monetra@next`.
3. Use the trial version in a real application for about a week. If you find a mistake, fix it, publish the next trial version, such as `-rc.2`, and start again.
4. Publish the **release** from the same commit as the last trial version, with a tag such as `v4.0.0`. Everyone who installs the package gets it.
5. Run `npm dist-tag rm monetra next`, so that `@next` does not stay behind on the trial version.
6. Compare with the new version from now on: run `pnpm add -DE monetra-published@npm:monetra@4.0.0`, set `baseline` in `tests/published/approved.json` to `4.0.0`, and empty its two lists.

`publish.yml` stops when the tag, the pre-release setting, `package.json`, the changelog and the version on npm do not agree.

If a release turns out to be broken, run `npm dist-tag add monetra@<last good version> latest` and `npm deprecate monetra@<broken version> "<reason>"`. Do not unpublish it, because that breaks projects that use it.

## Development Workflow

```bash
# Install dependencies
pnpm install

# Run tests
pnpm test

# Build the package
pnpm run build

# Format code
pnpm run format
```
