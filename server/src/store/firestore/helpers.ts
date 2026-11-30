import type { Firestore } from 'firebase-admin/firestore';

export interface FirestoreContext {
  db: Firestore;
}

export function cleanDoc<T extends object>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}
