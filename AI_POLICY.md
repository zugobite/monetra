# AI Policy

**Attackers now use AI to find and exploit weaknesses in software. We use AI to look for them first.**

AI helps us test and build Monetra. It does not make the software safe by itself, and it does not replace the people responsible for it. This page says what we do, what we do not do, and how you can check it.

## How we use AI

- **Attacking our own code.** AI helps us think like an attacker and write tests that try to break Monetra: hostile input, tampered ledgers, forged signatures and changes to amounts that should be fixed. The tests are in [`tests/security`](tests/security). Run them with `pnpm test:security`.
- **Finding and fixing errors.** AI helps review calculations, compare the documentation with what the code does, and write fixes.
- **Writing code, tests and documentation.** Since 27 December 2026, commits made with AI say so in a `Co-Authored-By` line. Older commits may not.

## What we hold to

- **People are responsible.** A maintainer decides what is merged and released, and answers for it.
- **The same rules for all code.** AI-assisted changes need tests and must pass the same checks as any other change. A calculation is accepted because tests show that it is right, not because an AI says so.
- **No secrets in AI tools.** Passwords and publishing tokens must never be given to an AI tool. Private security reports only with the reporter's consent.

## What this does not mean

- **There is no AI in the package.** Monetra makes no network requests and sends your data nowhere. A [test](tests/security/package.test.ts) checks the source for this.
- **It is not an independent audit.** Testing with AI finds some problems and misses others. [Tamper Evidence](docs/guides/tamper-evidence.md) lists what the ledgers cannot detect. Do your own review before you rely on Monetra for real money.

## Contributing with AI

You may use AI tools. Please:

1. Say so in the pull request.
2. Understand every line you submit, and be able to explain it.
3. Add tests that fail without your change.
4. Check financial formulas and rules against a primary source, and link to it.

## Reporting problems found with AI

We welcome them. Follow the [Security Policy](SECURITY.md), and confirm the problem yourself first: include the version, the steps and the wrong result. Reports without a reproducible problem may be closed.

## Questions

If something here is unclear or does not match what you see in the repository, please open an issue. We will update this page when our use of AI changes.
