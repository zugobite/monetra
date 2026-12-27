import { describe, expect, it } from "vitest";
import { DoubleEntryLedger, money, USD } from "../../src";
import {
  journalEntryHashSync,
  LEDGER_HASH_VERSION,
} from "../../src/ledger/verification";

const usd = (amount: string) => money(amount, "USD");
const day = (n: number) => new Date(Date.UTC(2026, 0, n));

function build() {
  const ledger = new DoubleEntryLedger("USD");
  for (const [id, type] of [
    ["cash", "asset"],
    ["bank", "asset"],
    ["sales", "revenue"],
  ] as const) {
    ledger.createAccount({ id, name: id, type, currency: "USD" });
  }
  const post = (
    n: number,
    debit: string,
    credit: string,
    extra: { reference?: string; tags?: string[] } = {},
  ) =>
    ledger.post({
      lines: [
        { accountId: debit, amount: usd("10.00"), type: "debit" },
        { accountId: credit, amount: usd("10.00"), type: "credit" },
      ],
      metadata: { description: `entry ${n}`, date: day(n), ...extra },
    });
  post(1, "cash", "sales", { reference: "A", tags: ["x", "y"] });
  post(2, "bank", "cash");
  post(3, "bank", "sales", { reference: "B", tags: ["y"] });
  return ledger;
}

describe("DoubleEntryLedger.query", () => {
  const numbers = (options?: Parameters<DoubleEntryLedger["query"]>[0]) =>
    build()
      .query(options)
      .map((entry) => entry.entryNumber);

  it.each([
    [undefined, [1, 2, 3]],
    [{ accountId: "cash" }, [1, 2]],
    [{ accountId: "sales" }, [1, 3]],
    [{ accountId: "missing" }, []],
    [{ fromDate: day(2) }, [2, 3]],
    [{ toDate: day(2) }, [1, 2]],
    [{ fromDate: day(2), toDate: day(2) }, [2]],
    [{ reference: "B" }, [3]],
    [{ tags: ["y"] }, [1, 3]],
    [{ tags: ["x", "nope"] }, [1]],
    [{ tags: [] }, [1, 2, 3]],
    [{ offset: 1 }, [2, 3]],
    [{ offset: 1, limit: 1 }, [2]],
    [{ accountId: "sales", tags: ["y"], fromDate: day(2) }, [3]],
  ])("filters by %j", (options, expected) => {
    expect(numbers(options)).toEqual(expected);
  });
});

describe("DoubleEntryLedger voids", () => {
  it("keeps the original tags and names the reversed line", () => {
    const ledger = build();
    const reversal = ledger.void(ledger.getJournalEntries()[0].id, "Mistake");

    expect(reversal.metadata.tags).toEqual(["x", "y", "void", "reversal"]);
    expect(reversal.lines[0].memo).toBe("Reversal:");
  });
});

describe("DoubleEntryLedger integrity", () => {
  type Snapshot = ReturnType<DoubleEntryLedger["snapshot"]>;
  const tamper = (change: (snapshot: Snapshot) => void) => {
    const snapshot = JSON.parse(JSON.stringify(build().snapshot()));
    change(snapshot);
    return () => DoubleEntryLedger.fromSnapshot(snapshot);
  };
  const rehash = (entry: any) => {
    entry.hashVersion = LEDGER_HASH_VERSION;
    entry.hash = journalEntryHashSync({
      ...entry,
      createdAt: new Date(entry.createdAt),
      lines: entry.lines.map((line: any) => ({
        ...line,
        amount: { minor: BigInt(line.amount.amount), currency: "USD" },
      })),
    });
  };

  it("accepts the untouched snapshot, also after rehashing an entry", () => {
    expect(tamper(() => {})).not.toThrow();
    expect(tamper((s) => rehash(s.journalEntries[2]))).not.toThrow();
  });

  it("rejects an entry whose hash is right but whose link is not", () => {
    for (const index of [0, 1, 2]) {
      expect(
        tamper((s) => {
          const entry = s.journalEntries[index] as any;
          entry.previousHash = "f".repeat(64);
          rehash(entry);
          const next = s.journalEntries[index + 1] as any;
          if (next) {
            next.previousHash = entry.hash;
            rehash(next);
          }
          const last = s.journalEntries[index + 2] as any;
          if (last) {
            last.previousHash = next.hash;
            rehash(last);
          }
        }),
      ).toThrow();
    }
  });

  it("rejects changed account totals and lines of an unknown account", () => {
    expect(
      tamper((s) => {
        s.accounts[0].debits = "999.00";
      }),
    ).toThrow();
    expect(tamper((s) => void s.accounts.pop())).toThrow();
  });

  it("restores account metadata and accepts a currency object", () => {
    const ledger = new DoubleEntryLedger(USD);
    ledger.createAccount({
      id: "cash",
      name: "Cash",
      type: "asset",
      currency: USD,
      metadata: { branch: "north" },
    });
    expect(ledger.getCurrency()).toBe("USD");

    const restored = DoubleEntryLedger.fromSnapshot(ledger.snapshot());
    expect(restored.snapshot().accounts[0].metadata).toEqual({
      branch: "north",
    });
  });
});
