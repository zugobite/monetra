import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DoubleEntryLedger, Ledger, Money, money } from "../../src";
import {
  canonicalJournalEntry,
  canonicalLedgerEntry,
} from "../../src/ledger/verification";

// The attacker in this file can edit a stored snapshot. They can change any
// field, and, in "a full rewrite", also recompute every hash.

const usd = (amount: string) => money(amount, "USD");
const json = <T>(value: T): any => JSON.parse(JSON.stringify(value));

function simpleLedger() {
  const ledger = new Ledger("USD");
  ledger.record(usd("10.00"), {
    type: "credit",
    description: "Deposit",
    reference: "R1",
    tags: ["a", "b"],
  });
  ledger.record(usd("-3.00"), { type: "debit", details: { shop: 7 } });
  ledger.record(usd("5.00"), { type: "credit" });
  return ledger;
}

function bookkeeping() {
  const ledger = new DoubleEntryLedger("USD");
  for (const [id, type] of [
    ["cash", "asset"],
    ["bank", "asset"],
    ["sales", "revenue"],
  ] as const) {
    ledger.createAccount({
      id,
      name: id,
      type,
      currency: "USD",
      description: "text",
      parentId: "parent",
      accountNumber: "100",
      metadata: { owner: "ops" },
    });
  }
  const post = (debit: string, credit: string, amount: string, memo?: string) =>
    ledger.post({
      lines: [
        { accountId: debit, amount: usd(amount), type: "debit", memo },
        { accountId: credit, amount: usd(amount), type: "credit" },
      ],
      metadata: { description: "Sale", reference: "R", tags: ["t"] },
    });
  const first = post("cash", "sales", "10.00", "till 1");
  post("bank", "sales", "4.00");
  ledger.void(first.id, "Wrong customer");
  post("cash", "bank", "1.00");
  return ledger;
}

type Path = string[];

function pathsOf(value: unknown, path: Path = []): Path[] {
  const own = path.length > 0 ? [path] : [];
  if (value === null || typeof value !== "object") return own;
  return own.concat(
    ...Object.entries(value).map(([key, item]) =>
      pathsOf(item, [...path, key]),
    ),
  );
}

const at = (root: any, path: Path) =>
  path.reduce((value, key) => value[key], root);

function replacements(value: unknown): unknown[] {
  if (typeof value === "string") {
    return [
      "",
      `${value} `,
      "other",
      "liability", // a valid account type
      "999",
      "2001-01-01T00:00:00.000Z",
      '{"amount":"999","currency":"USD","precision":2}',
      null,
    ];
  }
  if (typeof value === "number") return [value + 1, -value, 0, null, "1"];
  if (typeof value === "boolean") return [!value, null];
  if (value === null) return ["f".repeat(64), 0];
  return [null, "text", []];
}

/** Every single-field edit of the snapshot: change, delete, add, reorder. */
function tamperings(snapshot: unknown) {
  const original = JSON.stringify(snapshot);
  const list: Array<{ label: string; path: Path; tampered: any }> = [];
  const add = (label: string, path: Path, edit: (copy: any) => void) => {
    const tampered = JSON.parse(original);
    edit(tampered);
    if (JSON.stringify(tampered) !== original) {
      list.push({ label: `${label} ${path.join(".")}`, path, tampered });
    }
  };

  for (const path of pathsOf(JSON.parse(original))) {
    const parent = path.slice(0, -1);
    const key = path[path.length - 1];
    const value = at(JSON.parse(original), path);

    for (const replacement of replacements(value)) {
      add(`set to ${JSON.stringify(replacement)}`, path, (copy) => {
        at(copy, parent)[key] = replacement;
      });
    }
    add("delete", path, (copy) => {
      const container = at(copy, parent);
      if (Array.isArray(container)) container.splice(Number(key), 1);
      else delete container[key];
    });
    if (Array.isArray(value)) {
      add("reverse", path, (copy) => at(copy, path).reverse());
      add("duplicate last", path, (copy) => {
        const items = at(copy, path);
        items.push(items[items.length - 1]);
      });
    } else if (value !== null && typeof value === "object") {
      add("inject into", path, (copy) => {
        at(copy, path).injected = "x";
      });
    }
  }
  return list;
}

/** Everything a ledger reports, without the time the snapshot was taken. */
function stateOf(ledger: Ledger | DoubleEntryLedger): string {
  const { createdAt: _createdAt, ...state } = ledger.snapshot();
  return JSON.stringify(sortKeys(json(state)));
}

function sortKeys(value: any): any {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sortKeys);
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
}

/** Tamperings that restore into a ledger that differs from the original. */
function undetected(
  original: Ledger | DoubleEntryLedger,
  restore: (snapshot: any) => Ledger | DoubleEntryLedger,
) {
  const expected = stateOf(original);
  const list = tamperings(original.snapshot());
  const missed = list.filter(({ tampered }) => {
    try {
      return stateOf(restore(tampered)) !== expected;
    } catch {
      return false;
    }
  });
  return { tried: list.length, missed };
}

describe("editing any field of a stored snapshot", () => {
  it("is rejected, or has no effect, for a Ledger", () => {
    const { tried, missed } = undetected(simpleLedger(), (snapshot) =>
      Ledger.fromSnapshot(snapshot),
    );
    expect(tried).toBeGreaterThan(250);
    expect(missed.map(({ label }) => label)).toEqual([]);
  });

  it("is rejected by the asynchronous restore as well", async () => {
    const original = simpleLedger();
    const missed: string[] = [];
    for (const { label, tampered } of tamperings(original.snapshot())) {
      const restored = await Ledger.fromSnapshotAsync(tampered).catch(
        () => undefined,
      );
      if (restored && stateOf(restored) !== stateOf(original)) {
        missed.push(label);
      }
    }
    expect(missed).toEqual([]);
  });

  // Documented limit: account settings are not part of any journal entry, so
  // the hash chain cannot cover them. Signing the snapshot does, see below.
  it("is rejected for a DoubleEntryLedger, except account settings", () => {
    const { tried, missed } = undetected(bookkeeping(), (snapshot) =>
      DoubleEntryLedger.fromSnapshot(snapshot),
    );
    expect(tried).toBeGreaterThan(800);

    const fields = new Set(
      missed.map(({ path }) =>
        path[0] === "accounts" ? (path[2] ?? "accounts") : path.join("."),
      ),
    );
    expect([...fields].sort()).toEqual([
      "accountNumber",
      "accounts", // order only
      "description",
      "isActive",
      "metadata",
      "name",
      "parentId",
      "type",
    ]);
  });

  it("is rejected when several fields change at once", async () => {
    const original = json(bookkeeping().snapshot());
    const entryPaths = pathsOf(original.journalEntries).filter(
      (path) => typeof at(original.journalEntries, path) !== "object",
    );
    await fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom(...entryPaths), {
          minLength: 1,
          maxLength: 6,
          selector: (path) => path.join("."),
        }),
        fc.string({ minLength: 1 }),
        (paths, text) => {
          const tampered = json(original);
          let changed = false;
          for (const path of paths) {
            const parent = at(tampered.journalEntries, path.slice(0, -1));
            const key = path[path.length - 1];
            changed ||= parent[key] !== text;
            parent[key] = text;
          }
          fc.pre(changed);
          expect(() => DoubleEntryLedger.fromSnapshot(tampered)).toThrow();
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe("void records", () => {
  const snapshotWithVoid = () => json(bookkeeping().snapshot());

  it("cannot be removed, which would allow a second reversal", () => {
    const snapshot = snapshotWithVoid();
    const [original, , reversal] = snapshot.journalEntries;
    original.isVoided = false;
    delete original.voidedBy;
    delete reversal.voids;
    expect(() => DoubleEntryLedger.fromSnapshot(snapshot)).toThrow(/integrity/);
  });

  it("cannot be invented to hide a real entry", () => {
    const snapshot = snapshotWithVoid();
    const target = snapshot.journalEntries[1];
    const other = snapshot.journalEntries[3];
    target.isVoided = true;
    target.voidedBy = other.id;
    other.voids = target.id;
    expect(() => DoubleEntryLedger.fromSnapshot(snapshot)).toThrow(/integrity/);
  });

  it("cannot be pointed at another entry", () => {
    const snapshot = snapshotWithVoid();
    const [original, target, reversal] = snapshot.journalEntries;
    original.isVoided = false;
    delete original.voidedBy;
    target.isVoided = true;
    target.voidedBy = reversal.id;
    reversal.voids = target.id;
    expect(() => DoubleEntryLedger.fromSnapshot(snapshot)).toThrow(/integrity/);
  });

  it("cannot be used twice", () => {
    const ledger = bookkeeping();
    const id = ledger.getJournalEntries()[0].id;
    expect(() => ledger.void(id, "again")).toThrow(/already voided/);
  });
});

describe.each(["snapshots-v2.3.0.json", "snapshots-v2.3.0-dates.json"])(
  "snapshots in the v2.3.0 format: %s",
  (fixture) => {
    const legacy = JSON.parse(
      readFileSync(resolve(__dirname, "../fixtures", fixture), "utf8"),
    );

    it("cannot be edited in the Ledger", () => {
      const original = Ledger.fromSnapshot(json(legacy.ledger));
      const expected = stateOf(original);
      const missed = tamperings(legacy.ledger).filter(({ tampered }) => {
        try {
          return stateOf(Ledger.fromSnapshot(tampered)) !== expected;
        } catch {
          return false;
        }
      });
      expect(missed.map(({ label }) => label)).toEqual([]);
    });

    it("cannot get new amounts, accounts or text in the journal", () => {
      const edits = tamperings(legacy.doubleEntry).filter(
        ({ path }) => path[0] === "journalEntries",
      );
      const expected = stateOf(
        DoubleEntryLedger.fromSnapshot(json(legacy.doubleEntry)),
      );
      const missed = edits.filter(({ tampered }) => {
        try {
          return stateOf(DoubleEntryLedger.fromSnapshot(tampered)) !== expected;
        } catch {
          return false;
        }
      });
      expect(missed.map(({ label }) => label)).toEqual([]);
    });

    // Documented limit: 2.3.0 did not hash the link between the two entries
    it("can lose a void without detection", () => {
      const snapshot = json(legacy.doubleEntry);
      const voided = snapshot.journalEntries.filter((e: any) => e.isVoided);
      expect(voided).toHaveLength(1);
      for (const entry of snapshot.journalEntries) {
        entry.isVoided = false;
        delete entry.voidedBy;
        delete entry.voids;
      }
      expect(DoubleEntryLedger.fromSnapshot(snapshot).verify()).toBe(true);
    });

    it("cannot be passed off by downgrading a current entry", () => {
      const snapshot = json(simpleLedger().snapshot());
      snapshot.entries.forEach((entry: any) => delete entry.hashVersion);
      expect(() => Ledger.fromSnapshot(snapshot)).toThrow(/integrity/);
    });
  },
);

// Hashes are not secret. These tests state what they cannot do on their own,
// and prove the two countermeasures that SECURITY.md describes.
describe("a full rewrite by someone who recomputes every hash", () => {
  const sha256 = (text: string) =>
    createHash("sha256").update(text).digest("hex");

  function forgeLedger(snapshot: any) {
    snapshot.entries[0].money.amount = "100000";
    let previousHash: string | null = null;
    let balance = 0n;
    for (const entry of snapshot.entries) {
      entry.previousHash = previousHash;
      const minor = BigInt(entry.money.amount);
      entry.hash = previousHash = sha256(
        canonicalLedgerEntry({
          ...entry,
          money: { minor, currency: "USD" },
          createdAt: new Date(entry.createdAt),
        }),
      );
      balance += minor;
    }
    snapshot.balance.amount = balance.toString();
    snapshot.checksum = previousHash;
    return snapshot;
  }

  function forgeBooks(snapshot: any) {
    const entry = snapshot.journalEntries.at(-1);
    for (const line of entry.lines) line.amount.amount = "900";
    entry.hash = sha256(
      canonicalJournalEntry({
        ...entry,
        lines: entry.lines.map((line: any) => ({
          ...line,
          amount: { minor: 900n, currency: "USD" },
        })),
        createdAt: new Date(entry.createdAt),
      }),
    );
    snapshot.checksum = entry.hash;
    const add = (id: string, side: string) => {
      const account = snapshot.accounts.find((a: any) => a.id === id);
      const total = JSON.parse(account[side]);
      total.amount = String(BigInt(total.amount) + 800n);
      account[side] = JSON.stringify(total);
    };
    add("cash", "debits");
    add("bank", "credits");
    return snapshot;
  }

  it("passes verify(), so the chain alone is evidence and not proof", () => {
    const forged = Ledger.fromSnapshot(
      forgeLedger(json(simpleLedger().snapshot())),
    );
    expect(forged.verify()).toBe(true);
    expect(forged.getBalance().format()).toBe("$1,002.00");

    const books = DoubleEntryLedger.fromSnapshot(
      forgeBooks(json(bookkeeping().snapshot())),
    );
    expect(books.verify()).toBe(true);
    expect(books.getAccount("cash")!.getBalance().format()).toBe("$9.00");
  });

  it("is exposed by a checksum that was kept elsewhere", () => {
    const ledger = simpleLedger();
    const kept = ledger.snapshot().checksum;
    const forged = Ledger.fromSnapshot(forgeLedger(json(ledger.snapshot())));
    expect(forged.snapshot().checksum).not.toBe(kept);
    expect(forged.getHistory().some(({ hash }) => hash === kept)).toBe(false);

    const books = bookkeeping();
    const keptBooks = books.snapshot().checksum;
    const forgedBooks = DoubleEntryLedger.fromSnapshot(
      forgeBooks(json(books.snapshot())),
    );
    expect(forgedBooks.snapshot().checksum).not.toBe(keptBooks);
  });

  it("is exposed when the newest entries were cut off", () => {
    const ledger = simpleLedger();
    const kept = ledger.snapshot().checksum;
    const cut = json(ledger.snapshot());
    cut.entries.pop();
    cut.balance.amount = "700";

    const restored = Ledger.fromSnapshot(cut);
    expect(restored.verify()).toBe(true);
    expect(restored.getHistory().some(({ hash }) => hash === kept)).toBe(false);
  });

  it("does not hide behind a ledger that has honestly grown since", () => {
    const ledger = simpleLedger();
    const kept = ledger.snapshot().checksum;
    ledger.record(usd("1.00"), { type: "credit" });
    expect(ledger.getHistory().some(({ hash }) => hash === kept)).toBe(true);
  });

  it("is rejected when the stored snapshot carries an HMAC", () => {
    const key = "test-key-that-the-attacker-does-not-have";
    const sign = (text: string) =>
      createHmac("sha256", key).update(text).digest();
    const isGenuine = (text: string, signature: Buffer) =>
      timingSafeEqual(sign(text), signature);

    const stored = JSON.stringify(bookkeeping().snapshot());
    const signature = sign(stored);
    expect(isGenuine(stored, signature)).toBe(true);

    // This covers every field, including the account settings
    const missed = tamperings(JSON.parse(stored)).filter(({ tampered }) =>
      isGenuine(JSON.stringify(tampered), signature),
    );
    expect(missed).toEqual([]);
    const forged = JSON.stringify(forgeBooks(JSON.parse(stored)));
    expect(isGenuine(forged, signature)).toBe(false);
  });
});

describe("changes to a ledger in memory", () => {
  it("are noticed by verify() when private state is overwritten", async () => {
    const ledger = simpleLedger();
    const entries = (ledger as any).entries;
    entries[1] = { ...entries[1], money: usd("-1.00") };
    expect(ledger.verify()).toBe(false);
    expect(await ledger.verifyAsync()).toBe(false);

    for (const attack of [
      (books: any) => (books.accounts.get("cash").debits = usd("999.00")),
      (books: any) => (books.accounts.get("bank").credits = usd("0.00")),
      (books: any) => books.accounts.delete("bank"),
      (books: any) => books.journalEntries.pop(),
      (books: any) => books.journalEntries.reverse(),
      (books: any) => (books.nextEntryNumber = 1),
    ]) {
      const books = bookkeeping();
      expect(books.verify()).toBe(true);
      attack(books);
      expect(books.verify()).toBe(false);
    }
  });

  it("cannot move money past the journal through an account", () => {
    const books = bookkeeping();
    const restored = DoubleEntryLedger.fromSnapshot(json(books.snapshot()));
    for (const ledger of [books, restored]) {
      for (const account of ledger.getAccounts()) {
        const before = account.getBalance();
        expect(() => account.debit(usd("1.00"))).toThrow(/ledger\.post/);
        expect(() => account.credit(usd("1.00"))).toThrow(/ledger\.post/);
        expect(account.getBalance().equals(before)).toBe(true);
      }
      expect(ledger.verify()).toBe(true);
    }
  });

  it("does not post a line that changes between the check and the posting", () => {
    const books = bookkeeping();
    const before = stateOf(books);
    let reads = 0;
    const shifting = {
      accountId: "cash",
      type: "debit" as const,
      get amount(): Money {
        return usd(++reads === 1 ? "1.00" : "1000000.00");
      },
    };
    const entry = books.post({
      lines: [
        shifting,
        { accountId: "sales", amount: usd("1.00"), type: "credit" },
      ],
      metadata: { description: "Swap" },
    });
    expect(entry.lines[0].amount.format()).toBe("$1.00");
    expect(books.getTrialBalance().isBalanced).toBe(true);
    expect(books.verify()).toBe(true);
    expect(stateOf(books)).not.toBe(before);
  });

  it("leaves nothing behind when an entry is refused", () => {
    const books = bookkeeping();
    const before = stateOf(books);
    const line = (accountId: string, amount: Money, type: any) => ({
      accountId,
      amount,
      type,
    });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    for (const [lines, extra] of [
      [[line("cash", usd("1.00"), "debit")], {}],
      [[], {}],
      [
        [
          line("cash", usd("-1.00"), "debit"),
          line("sales", usd("-1.00"), "credit"),
        ],
        {},
      ],
      [
        [
          line("cash", usd("1.00"), "debit"),
          line("nope", usd("1.00"), "credit"),
        ],
        {},
      ],
      [
        [
          line("cash", usd("1.00"), "debit"),
          line("sales", money("1.00", "EUR"), "credit"),
        ],
        {},
      ],
      [
        [
          line("cash", usd("1.00"), "debit"),
          line("sales", usd("1.00"), "Credit"),
        ],
        {},
      ],
      [
        [
          line("cash", usd("1.00"), "debit"),
          line("sales", usd("1.00"), "credit"),
        ],
        { circular },
      ],
    ] as const) {
      expect(() =>
        books.post({
          lines: [...lines],
          metadata: { description: "x", ...extra },
        }),
      ).toThrow();
      expect(stateOf(books)).toBe(before);
    }
  });
});

describe("snapshot contents", () => {
  it("must have known account types and unique account IDs", () => {
    const wrongType = json(bookkeeping().snapshot());
    wrongType.accounts[0].type = "slush-fund";
    expect(() => DoubleEntryLedger.fromSnapshot(wrongType)).toThrow(/type/);

    const duplicate = json(bookkeeping().snapshot());
    duplicate.accounts.push({ ...duplicate.accounts[0], type: "liability" });
    expect(() => DoubleEntryLedger.fromSnapshot(duplicate)).toThrow(/exists/);
  });
});
