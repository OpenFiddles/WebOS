import * as WebOSFS from "../files/FilesystemService";

type Access = { write: boolean; remove: boolean };
type FileHandle = {
  read: (offset: number, length: number) => Promise<Uint8Array>;
  write: (offset: number, data: Uint8Array | ArrayBuffer | ArrayBufferView) => Promise<number>;
  truncate: (size: number) => Promise<void>;
  close: () => Promise<void>;
};
type GuestFS = {
  getattr: (path: string) => Promise<{ type: "file" | "directory"; size: number; mtimeMs: number; mode: number }>;
  readdir: (path: string) => Promise<Array<{ name: string; type: "file" | "directory" }>>;
  open: (path: string) => Promise<FileHandle>;
  create: (path: string) => Promise<FileHandle>;
  mkdir: (path: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  unlink: (path: string) => Promise<void>;
  rmdir: (path: string) => Promise<void>;
};
const PERMISSION_KEY = "webos-permission-decisions-v1";
const APP_ID = "unkernel";

function fsError(code: string, message: string): Error & { code: string; errno: string } {
  const error = new Error(message) as Error & { code: string; errno: string };
  error.code = code;
  error.errno = code;
  return error;
}
function guestPath(value: string): string {
  const raw = String(value || "/").replace(/\\/g, "/");
  if (raw.includes("\0")) throw fsError("EINVAL", "Invalid filesystem path.");
  const parts = raw.split("/").filter(Boolean);
  if (parts.some(part => part === "." || part === ".." || part.includes(":"))) throw fsError("EACCES", "Path traversal is not allowed.");
  return "/" + parts.join("/");
}
function webosPath(path: string): string {
  const relative = guestPath(path);
  return relative === "/" ? "/Linux" : "/Linux" + relative;
}
function readDecision(permission: string): "granted" | "denied" | "prompt" {
  const shared = window.WebOSPermissions?.query(APP_ID, permission);
  if (shared === "granted" || shared === "denied") return shared;
  try {
    const saved = JSON.parse(localStorage.getItem(PERMISSION_KEY) || "{}");
    return saved[APP_ID + ":" + permission] === "granted" ? "granted" : "prompt";
  } catch { return "prompt"; }
}
async function requestPermission(permission: string, title: string, reason: string): Promise<boolean> {
  if (readDecision(permission) === "granted") return true;
  if (window.WebOSPermissions) {
    return window.WebOSPermissions.request(APP_ID, permission, title + "\n\n" + reason);
  }
  const allowed = window.confirm(title + "\n\n" + reason + "\n\nAllow Unkernel to access this capability?");
  try {
    const saved = JSON.parse(localStorage.getItem(PERMISSION_KEY) || "{}");
    saved[APP_ID + ":" + permission] = allowed ? "granted" : "denied";
    localStorage.setItem(PERMISSION_KEY, JSON.stringify(saved));
  } catch { /* Permission still applies for this launch if storage is unavailable. */ }
  if (!allowed) throw new Error("Permission denied: " + permission);
  return true;
}
export async function requestUnkernelAccess(): Promise<Access> {
  await requestPermission("filesystem.read", "Read SparkOS Linux files", "Debian can browse files stored in Explorer's /Linux folder through /mnt/webos.");
  let write = false;
  let remove = false;
  try {
    await requestPermission("filesystem.write", "Edit SparkOS Linux files", "Debian can create folders and edit files inside Explorer's /Linux folder.");
    write = true;
  } catch { /* Read-only access remains available. */ }
  if (write) {
    try {
      await requestPermission("filesystem.delete", "Delete SparkOS Linux files", "Debian can rename and delete files inside Explorer's /Linux folder.");
      remove = true;
    } catch { /* Write access remains available without deletion. */ }
  }
  return { write, remove };
}
function bytesFromRecord(record: WebOSFS.Entry, path: string): Promise<ArrayBuffer> | ArrayBuffer {
  if (record.binary) return WebOSFS.readBinary(path).then(value => value || new ArrayBuffer(0));
  return new TextEncoder().encode(String(record.content ?? "")).buffer;
}
function asBytes(value: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError("Unkernel filesystem writes must contain bytes.");
}
export function createUnkernelMount(access: Access): { fs: GuestFS; dispose: () => void } {
  async function ensureParents(path: string) {
    const parts = guestPath(path).split("/").filter(Boolean);
    let current = "/Linux";
    for (const part of parts.slice(0, -1)) {
      current += "/" + part;
      const entry = await WebOSFS.read(current);
      if (!entry) await WebOSFS.makeDirectory(current);
      else if (entry.type !== "directory") throw fsError("ENOTDIR", current + " is not a directory.");
    }
  }
  async function saveBytes(path: string, data: Uint8Array, mimeType: string) {
    if (!access.write) throw fsError("EROFS", "The SparkOS filesystem mount is read-only.");
    const target = webosPath(path);
    let text: string;
    try {
      if (data.includes(0)) throw new Error("Binary content");
      text = new TextDecoder("utf-8", { fatal: true }).decode(data);
      await WebOSFS.writeText(target, text, mimeType || "text/plain");
    } catch (error) {
      if (error instanceof Error && error.message !== "Binary content" && !(error instanceof TypeError)) throw error;
      await WebOSFS.writeBinary(target, new Blob([data.slice().buffer as ArrayBuffer], { type: mimeType || "application/octet-stream" }), mimeType || "application/octet-stream");
    }
  }
  async function open(path: string): Promise<FileHandle> {
    const normalized = guestPath(path);
    const target = webosPath(normalized);
    const record = await WebOSFS.read(target);
    if (!record) throw fsError("ENOENT", "No such file: " + normalized);
    if (record.type !== "file") throw fsError("EISDIR", "Is a directory: " + normalized);
    let content = new Uint8Array(await bytesFromRecord(record, target));
    return {
      async read(offset, length) {
        const start = Math.max(0, Number(offset) || 0);
        return content.slice(start, start + Math.max(0, Number(length) || 0));
      },
      async write(offset, data) {
        if (!access.write) throw fsError("EROFS", "The SparkOS filesystem mount is read-only.");
        const start = Math.max(0, Number(offset) || 0);
        const chunk = asBytes(data);
        if (start + chunk.length > 256 * 1024 * 1024) throw fsError("EFBIG", "SparkOS file limit exceeded (256 MiB).");
        const latest = await WebOSFS.read(target);
        const current = latest ? new Uint8Array(await bytesFromRecord(latest, target)) : content;
        const next = new Uint8Array(Math.max(current.length, start + chunk.length));
        next.set(current);
        next.set(chunk, start);
        await saveBytes(normalized, next, latest?.mimeType || record.mimeType || "application/octet-stream");
        content = next;
        return chunk.length;
      },
      async truncate(size) {
        if (!access.write) throw fsError("EROFS", "The SparkOS filesystem mount is read-only.");
        const length = Math.max(0, Number(size) || 0);
        if (length > 256 * 1024 * 1024) throw fsError("EFBIG", "SparkOS file limit exceeded (256 MiB).");
        const latest = await WebOSFS.read(target);
        const current = latest ? new Uint8Array(await bytesFromRecord(latest, target)) : content;
        const next = new Uint8Array(length);
        next.set(current.subarray(0, length));
        await saveBytes(normalized, next, latest?.mimeType || record.mimeType || "application/octet-stream");
        content = next;
      },
      async close() {}
    };
  }
  async function create(path: string) {
    if (!access.write) throw fsError("EROFS", "The SparkOS filesystem mount is read-only.");
    const normalized = guestPath(path);
    const target = webosPath(normalized);
    if (await WebOSFS.read(target)) throw fsError("EEXIST", "File already exists: " + normalized);
    await ensureParents(normalized);
    await WebOSFS.writeBinary(target, new Blob([]), "application/octet-stream");
    return open(normalized);
  }
  const fs: GuestFS = {
    async getattr(path) {
      const normalized = guestPath(path);
      const entry = await WebOSFS.read(webosPath(normalized));
      if (!entry) throw fsError("ENOENT", "No such path: " + normalized);
      const directory = entry.type === "directory";
      return { type: directory ? "directory" : "file", size: directory ? 0 : Number(entry.size) || 0, mtimeMs: Number(entry.modified) || Date.now(), mode: directory ? 0o40755 : 0o100644 };
    },
    async readdir(path) {
      const normalized = guestPath(path);
      const target = webosPath(normalized);
      const entry = await WebOSFS.read(target);
      if (!entry) throw fsError("ENOENT", "No such directory: " + normalized);
      if (entry.type !== "directory") throw fsError("ENOTDIR", "Not a directory: " + normalized);
      return (await WebOSFS.list(target)).map(child => ({ name: child.path.slice(child.path.lastIndexOf("/") + 1), type: child.type }));
    },
    open,
    create,
    async mkdir(path) {
      if (!access.write) throw fsError("EROFS", "The SparkOS filesystem mount is read-only.");
      const normalized = guestPath(path);
      const target = webosPath(normalized);
      if (await WebOSFS.read(target)) throw fsError("EEXIST", "Path already exists: " + normalized);
      await ensureParents(normalized + "/placeholder");
      await WebOSFS.makeDirectory(target);
    },
    async rename(from, to) {
      if (!access.write || !access.remove) throw fsError("EROFS", "SparkOS filesystem rename is not permitted.");
      const source = guestPath(from), destination = guestPath(to);
      if (source === "/" || destination === "/") throw fsError("EBUSY", "The filesystem root cannot be moved.");
      await ensureParents(destination);
      await WebOSFS.move(webosPath(source), webosPath(destination));
    },
    async unlink(path) {
      if (!access.remove) throw fsError("EROFS", "SparkOS filesystem deletion is not permitted.");
      const normalized = guestPath(path);
      if (normalized === "/") throw fsError("EBUSY", "The filesystem root cannot be deleted.");
      const target = webosPath(normalized);
      const entry = await WebOSFS.read(target);
      if (!entry) throw fsError("ENOENT", "No such file: " + normalized);
      if (entry.type === "directory") throw fsError("EISDIR", "Is a directory: " + normalized);
      await WebOSFS.remove(target);
    },
    async rmdir(path) {
      if (!access.remove) throw fsError("EROFS", "SparkOS filesystem deletion is not permitted.");
      const normalized = guestPath(path);
      if (normalized === "/") throw fsError("EBUSY", "The filesystem root cannot be deleted.");
      const target = webosPath(normalized);
      const entry = await WebOSFS.read(target);
      if (!entry) throw fsError("ENOENT", "No such directory: " + normalized);
      if (entry.type !== "directory") throw fsError("ENOTDIR", "Not a directory: " + normalized);
      if ((await WebOSFS.list(target)).length) throw fsError("ENOTEMPTY", "Directory is not empty: " + normalized);
      await WebOSFS.remove(target);
    }
  };
  return { fs, dispose() {} };
}
