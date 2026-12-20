import { api, ApiError, type Channel, type ResponseData } from "./api";
type Entry = { text: string; channel?: Channel; createdAt: number; clientId?: string };
function transaction<T>(make: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const db = indexedDB.open("workout", 1);
    db.onupgradeneeded = () =>
      db.result.createObjectStore("outbox", { autoIncrement: true });
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const tx = db.result.transaction("outbox", "readwrite");
      const r = make(tx.objectStore("outbox"));
      tx.oncomplete = () => resolve(r.result);
      tx.onabort = () => reject(tx.error);
      db.result.close();
    };
  });
}
export const count = () => transaction((s) => s.count());
/** Drops unsent messages (on sign-out, so nothing carries into the next account). */
export const clear = () => transaction((s) => s.clear());
export function queue(text: string, channel: Channel | undefined, clientId?: string, createdAt = Date.now()) {
  const entry: Entry = { text, channel, createdAt, clientId };
  return transaction((s) => s.add(entry));
}
let flushing = false;
export async function flush(
  sent: (result: ResponseData, channel?: Channel) => void,
) {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    for (const key of await transaction((s) => s.getAllKeys())) {
      const item: Entry = await transaction((s) => s.get(key));
      if (!item) continue;
      let result;
      try {
        result = await api.send(item.text, item.channel, { clientId: item.clientId, createdAt: item.createdAt });
      } catch (e) {
        if (e instanceof ApiError) throw e;
        break;
      }
      await transaction((s) => s.delete(key));
      sent(result, item.channel);
    }
  } finally {
    flushing = false;
  }
}
