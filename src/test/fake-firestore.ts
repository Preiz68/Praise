import crypto from "node:crypto";

type DocData = Record<string, unknown>;

interface StoredDoc {
  data: DocData;
  version: number;
}

type FilterOp = "==" | "in" | "array-contains";

interface QueryFilter {
  field: string;
  op: FilterOp;
  value: unknown;
}

/**
 * In-memory Cloud Firestore test double with optimistic-concurrency transactions
 * (conflict detection + automatic retry on version mismatch), `where`, `limit`,
 * `orderBy`, `getAll`, and `batch`.
 */
export class FakeFirestore {
  private readonly store = new Map<string, Map<string, StoredDoc>>();

  private getCollectionMap(name: string): Map<string, StoredDoc> {
    let col = this.store.get(name);
    if (!col) {
      col = new Map();
      this.store.set(name, col);
    }
    return col;
  }

  public collection(name: string) {
    return new FakeCollectionRef(this, name);
  }

  public async getAll(...refs: FakeDocRef[]) {
    return Promise.all(refs.map((r) => r.get()));
  }

  public batch() {
    const ops: (() => void)[] = [];
    return {
      set: (ref: FakeDocRef, data: DocData, opts?: { merge?: boolean }) => {
        ops.push(() => this._writeDoc(ref.collectionName, ref.id, data, opts?.merge ?? false));
      },
      update: (ref: FakeDocRef, data: DocData) => {
        ops.push(() => this._updateDoc(ref.collectionName, ref.id, data));
      },
      delete: (ref: FakeDocRef) => {
        ops.push(() => this._deleteDoc(ref.collectionName, ref.id));
      },
      commit: async () => {
        for (const op of ops) op();
      },
    };
  }

  public async runTransaction<T>(fn: (tx: FakeTransaction) => Promise<T>, maxAttempts = 25): Promise<T> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const readVersions = new Map<string, number>();
      const stagedOps: (() => void)[] = [];

      const getCol = (name: string) => this.getCollectionMap(name);
      async function txGet(target: FakeDocRef): Promise<FakeDocSnap>;
      async function txGet(target: FakeQuery): Promise<FakeQuerySnap>;
      async function txGet(target: FakeDocRef | FakeQuery): Promise<FakeDocSnap | FakeQuerySnap> {
        if (stagedOps.length > 0) {
          throw new Error("Firestore transactions require all reads to be executed before all writes.");
        }
        // Yield microtask to allow genuine interleaving across concurrent async callers
        await Promise.resolve();
        if (target instanceof FakeDocRef) {
          const key = `${target.collectionName}/${target.id}`;
          const col = getCol(target.collectionName);
          const entry = col.get(target.id);
          readVersions.set(key, entry?.version ?? 0);
          return new FakeDocSnap(target, entry ? structuredClone(entry.data) : undefined);
        }
        const snap = await target.get();
        for (const doc of snap.docs) {
          const key = `${target.collectionName}/${doc.id}`;
          const entry = getCol(target.collectionName).get(doc.id);
          if (!readVersions.has(key)) {
            readVersions.set(key, entry?.version ?? 0);
          }
        }
        return snap;
      }

      const tx: FakeTransaction = {
        get: txGet,
        set: (ref: FakeDocRef, data: DocData, opts?: { merge?: boolean }) => {
          stagedOps.push(() =>
            this._writeDoc(ref.collectionName, ref.id, data, opts?.merge ?? false)
          );
        },
        update: (ref: FakeDocRef, data: DocData) => {
          stagedOps.push(() => this._updateDoc(ref.collectionName, ref.id, data));
        },
        delete: (ref: FakeDocRef) => {
          stagedOps.push(() => this._deleteDoc(ref.collectionName, ref.id));
        },
      };

      const result = await fn(tx);

      // Optimistic concurrency check: verify no read document changed version
      let conflict = false;
      for (const [key, expectedVersion] of readVersions.entries()) {
        const [colName, docId] = key.split("/") as [string, string];
        const currentVersion = this.getCollectionMap(colName).get(docId)?.version ?? 0;
        if (currentVersion !== expectedVersion) {
          conflict = true;
          break;
        }
      }

      if (!conflict) {
        for (const op of stagedOps) op();
        return result;
      }
    }

    throw new Error("Transaction aborted after max optimistic concurrency retries");
  }

  public _readDoc(collectionName: string, id: string): DocData | undefined {
    const entry = this.getCollectionMap(collectionName).get(id);
    return entry ? structuredClone(entry.data) : undefined;
  }

  public _writeDoc(collectionName: string, id: string, data: DocData, merge: boolean) {
    const col = this.getCollectionMap(collectionName);
    const existing = col.get(id);
    const nextData =
      merge && existing
        ? { ...structuredClone(existing.data), ...structuredClone(data) }
        : structuredClone(data);
    col.set(id, { data: nextData, version: (existing?.version ?? 0) + 1 });
  }

  public _updateDoc(collectionName: string, id: string, data: DocData) {
    const col = this.getCollectionMap(collectionName);
    const existing = col.get(id);
    if (!existing) {
      throw new Error(`NOT_FOUND: Document ${collectionName}/${id} does not exist`);
    }
    col.set(id, {
      data: { ...structuredClone(existing.data), ...structuredClone(data) },
      version: existing.version + 1,
    });
  }

  public _deleteDoc(collectionName: string, id: string) {
    const col = this.getCollectionMap(collectionName);
    col.delete(id);
  }

  public _queryDocs(
    collectionName: string,
    filters: readonly QueryFilter[],
    sortField?: { field: string; dir: "asc" | "desc" },
    maxCount?: number
  ): FakeDocSnap[] {
    const col = this.getCollectionMap(collectionName);
    let matches: FakeDocSnap[] = [];

    for (const [id, stored] of col.entries()) {
      const ok = filters.every((f) => {
        const val = stored.data[f.field];
        if (f.op === "==") return val === f.value;
        if (f.op === "in" && Array.isArray(f.value)) return f.value.includes(val);
        if (f.op === "array-contains" && Array.isArray(val)) return val.includes(f.value);
        return false;
      });
      if (ok) {
        matches.push(
          new FakeDocSnap(new FakeDocRef(this, collectionName, id), structuredClone(stored.data))
        );
      }
    }

    if (sortField) {
      const mult = sortField.dir === "desc" ? -1 : 1;
      matches.sort((a, b) => {
        const av = a.data()?.[sortField.field];
        const bv = b.data()?.[sortField.field];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult;
        return String(av ?? "").localeCompare(String(bv ?? "")) * mult;
      });
    }

    if (maxCount !== undefined) {
      matches = matches.slice(0, maxCount);
    }

    return matches;
  }
}

export interface FakeTransaction {
  get(ref: FakeDocRef): Promise<FakeDocSnap>;
  get(query: FakeQuery): Promise<FakeQuerySnap>;
  set(ref: FakeDocRef, data: DocData, opts?: { merge?: boolean }): void;
  update(ref: FakeDocRef, data: DocData): void;
  delete(ref: FakeDocRef): void;
}

export class FakeDocRef {
  constructor(
    public readonly firestore: FakeFirestore,
    public readonly collectionName: string,
    public readonly id: string
  ) {}

  public async get() {
    return new FakeDocSnap(this, this.firestore._readDoc(this.collectionName, this.id));
  }

  public async set(data: DocData, opts?: { merge?: boolean }) {
    this.firestore._writeDoc(this.collectionName, this.id, data, opts?.merge ?? false);
  }

  public async update(data: DocData) {
    this.firestore._updateDoc(this.collectionName, this.id, data);
  }

  public async delete() {
    this.firestore._deleteDoc(this.collectionName, this.id);
  }
}

export class FakeDocSnap {
  constructor(
    public readonly ref: FakeDocRef,
    private readonly _data: DocData | undefined
  ) {}

  public get id(): string {
    return this.ref.id;
  }

  public get exists(): boolean {
    return this._data !== undefined;
  }

  public data(): DocData | undefined {
    return this._data;
  }
}

export class FakeQuery {
  constructor(
    public readonly firestore: FakeFirestore,
    public readonly collectionName: string,
    private readonly filters: readonly QueryFilter[] = [],
    private readonly sortSpec?: { field: string; dir: "asc" | "desc" },
    private readonly maxCount?: number
  ) {}

  public where(field: string, op: FilterOp, value: unknown) {
    return new FakeQuery(
      this.firestore,
      this.collectionName,
      [...this.filters, { field, op, value }],
      this.sortSpec,
      this.maxCount
    );
  }

  public orderBy(field: string, dir: "asc" | "desc" = "asc") {
    return new FakeQuery(this.firestore, this.collectionName, this.filters, { field, dir }, this.maxCount);
  }

  public limit(n: number) {
    return new FakeQuery(this.firestore, this.collectionName, this.filters, this.sortSpec, n);
  }

  public async get() {
    const docs = this.firestore._queryDocs(
      this.collectionName,
      this.filters,
      this.sortSpec,
      this.maxCount
    );
    return new FakeQuerySnap(docs);
  }
}

export class FakeCollectionRef extends FakeQuery {
  constructor(firestore: FakeFirestore, collectionName: string) {
    super(firestore, collectionName);
  }

  public doc(id?: string) {
    const resolvedId = id ?? crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    return new FakeDocRef(this.firestore, this.collectionName, resolvedId);
  }

  public async add(data: DocData) {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
}

export class FakeQuerySnap {
  constructor(public readonly docs: FakeDocSnap[]) {}

  public get empty(): boolean {
    return this.docs.length === 0;
  }

  public get size(): number {
    return this.docs.length;
  }
}
