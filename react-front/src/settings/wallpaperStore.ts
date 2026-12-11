const DB_NAME = "sparkos-local-assets";
const STORE_NAME = "wallpapers";
const ACTIVE_KEY = "active";
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser does not support local image storage."));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open image storage."));
  });
}
export async function saveWallpaper(blob: Blob): Promise<void> {
  const db = await openDatabase();
  try { await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite"); tx.objectStore(STORE_NAME).put(blob, ACTIVE_KEY);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error || new Error("Could not save the wallpaper."));
    tx.onabort = () => reject(tx.error || new Error("Wallpaper storage was interrupted."));
  }); } finally { db.close(); }
}
export async function readWallpaper(): Promise<Blob | null> {
  const db = await openDatabase();
  try { return await new Promise<Blob | null>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(ACTIVE_KEY);
    request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
    request.onerror = () => reject(request.error || new Error("Could not load the wallpaper."));
  }); } finally { db.close(); }
}
export async function removeWallpaper(): Promise<void> {
  const db = await openDatabase();
  try { await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite"); tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error || new Error("Could not remove the wallpaper."));
  }); } finally { db.close(); }
}
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not export the wallpaper.")); reader.readAsDataURL(blob);
  });
}
