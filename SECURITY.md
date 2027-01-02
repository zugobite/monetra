# Security Policy

## Supported Versions

The following versions of Monetra are currently supported with security updates:

| Version | Supported          |
| ------- | ------------------ |
| 4.x.x   | :white_check_mark: |
| 3.x.x   | :white_check_mark: |
| 2.x.x   | :white_check_mark: |
| 1.x.x   | :white_check_mark: |
| 0.x.x   | :x:                |

We recommend always using the latest stable release.

## Reporting a Vulnerability

We take the security of Monetra seriously. If you discover a security vulnerability, please follow these steps:

1. **Do not open a public issue.** Security vulnerabilities should be reported privately.
2. Email the maintainers directly at [info@zasciahugo.com](mailto:info@zasciahugo.com).
3. Include a detailed description of the vulnerability and steps to reproduce it.
4. If possible, provide a proof-of-concept or test case demonstrating the issue.

We will acknowledge your report within 48 hours and provide an estimated timeline for a fix. You can expect:

- **Initial response**: Within 48 hours
- **Status update**: Within 7 days
- **Fix timeline**: Depends on severity (critical: 24-72 hours, high: 1-2 weeks, medium/low: next release)

### Critical Financial Invariants

Since Monetra is a financial library handling monetary calculations, we consider the following to be **critical security vulnerabilities**:

- **Silent Rounding**: Any operation that loses precision without explicit user consent or proper rounding mode specification.
- **Currency Mismatch**: Any operation that allows arithmetic between different currencies without throwing `CurrencyMismatchError`.
- **Overflow/Underflow**: Any operation that results in incorrect values due to integer limits (though BigInt mitigates this, implementation bugs are possible).
- **Ledger Tampering**: Any way to modify entries in memory, or to change a stored snapshot without detection, in `Ledger` or `DoubleEntryLedger`, beyond the limits listed under [Ledger integrity](#ledger-integrity).
- **Allocation Discrepancy**: Any allocation that doesn't sum exactly to the original amount (penny loss/gain).

Each item has tests that try to break it, in [`tests/security`](tests/security). Run them with `pnpm test:security`.

### Ledger Integrity

The ledgers are tamper-**evident**, not tamper-**proof**. The hash chain uses no secret, so it detects edits by someone who does not also recalculate the hashes. On its own it does not detect:

- a complete rewrite of the ledger with every hash recalculated
- the newest entries being cut off, with the balance adjusted to match
- changes to account settings in a `DoubleEntryLedger` (name, type, active flag and so on)
- in entries written by 2.3.0, a changed link between a reversal and the entry it voids

If your threat model includes someone with write access to your storage, sign stored snapshots with `sealLedger()` and keep the latest checksum elsewhere. [Tamper Evidence](docs/guides/tamper-evidence.md) has the full table and a tested example.

### Out of Scope

The following are **not** considered security vulnerabilities:

- Floating-point precision issues when using `Money.fromFloat()` (documented behavior with explicit warning)
- Performance issues or denial of service via large inputs
- Code running in the same process that replaces the hash function or reaches private fields
- Issues in development dependencies that don't affect production builds

## Security Best Practices

When using Monetra in your application:

1. **Always specify rounding modes** explicitly for division and percentage operations.
2. **Validate currency codes** before creating Money objects from user input.
3. **Restore snapshots with `fromSnapshot()`**, which verifies them and throws if they do not match.
4. **Sign stored snapshots** with `sealLedger()` and keep the latest checksum elsewhere, if others can write to your storage.
5. **Keep Monetra updated** to receive the latest security patches.

## Acknowledgments

We appreciate security researchers who responsibly disclose vulnerabilities. Contributors who report valid security issues will be acknowledged in the release notes (unless they prefer to remain anonymous).

Thank you for helping keep Monetra secure!
