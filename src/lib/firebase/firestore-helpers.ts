export function chunkArray<T>(items: readonly T[], size = 30): T[][] {
  if (size <= 0) {
    throw new Error("chunkArray size must be positive");
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function isValidFirestoreDocId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value !== "." &&
    value !== ".." &&
    !value.includes("/")
  );
}

export function mapQueryDocs<T extends object>(
  snap: FirebaseFirestore.QuerySnapshot
): (T & { id: string })[] {
  return snap.docs.map((doc) => ({
    ...(doc.data() as T),
    id: doc.id,
  }));
}

export type FirestoreRow<T extends Record<string, unknown> = Record<string, unknown>> = T & {
  id: string;
};

export function mapSnapDocs<T extends Record<string, unknown> = Record<string, unknown>>(
  docs: readonly FirebaseFirestore.QueryDocumentSnapshot[]
): FirestoreRow<T>[] {
  return docs.map((d) => ({ id: d.id, ...(d.data() as T) }) as FirestoreRow<T>);
}

/**
 * Safely fetches unique documents by ID in chunked `getAll` batches,
 * ignoring empty, nullish, or malformed document IDs that would throw in Firestore.
 */
export async function fetchDocsByIds<T = Record<string, unknown>>(
  collection: FirebaseFirestore.CollectionReference,
  ids: readonly (string | null | undefined)[]
): Promise<Map<string, T & { id: string }>> {
  const result = new Map<string, T & { id: string }>();
  const uniqueIds = Array.from(new Set(ids.filter(isValidFirestoreDocId)));
  if (uniqueIds.length === 0) return result;

  for (const batchIds of chunkArray(uniqueIds, 100)) {
    const refs = batchIds.map((id) => collection.doc(id));
    const snaps = await collection.firestore.getAll(...refs);
    for (const snap of snaps) {
      if (snap.exists) {
        result.set(snap.id, { id: snap.id, ...(snap.data() as T) });
      }
    }
  }

  return result;
}
