/* Classic-script bridge: exposed as a WebOS global to avoid ESM/CJS loader conflicts. */
(() => {
  "use strict";
const WEBOS_FS = window.WebOSFileSystem;

function fsError(code, message) {
  const error = new Error(message || code);
  error.code = code;
  error.errno = code;
  return error;
}

function guestPath(value) {
  const raw = String(value || "/").replace(/\\/g, "/");
  if (raw.includes("\0")) throw fsError("EINVAL", "Invalid filesystem path.");
  const parts = raw.split("/").filter(Boolean);
  if (parts.some(part => part === "." || part === "..")) throw fsError("EACCES", "Path traversal is not allowed.");
  return WEBOS_FS.normalize("/" + parts.join("/"));
}

function bytesFromRecord(record, path) {
  if (record?.binary) return WEBOS_FS.readBinary(path);
  return Promise.resolve(new TextEncoder().encode(String(record?.content ?? "")).buffer);
}

function asBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError("Unkernel filesystem writes must contain bytes.");
}

function makeWebOSFs({ write, remove }) {
  if (!WEBOS_FS) throw new Error("WebOS filesystem is unavailable.");

  async function ensureParents(path) {
    const parts = path.split("/").filter(Boolean);
    let current = "";
    for (const part of parts.slice(0, -1)) {
      current += "/" + part;
      if (!(await WEBOS_FS.exists(current))) await WEBOS_FS.makeDirectory(current);
    }
  }

  async function saveBytes(path, data, mimeType) {
    if (!write) throw fsError("EROFS", "WebOS filesystem mount is read-only.");
    const bytes = asBytes(data);
    let text;
    try {
      if (bytes.includes(0)) throw new Error("Binary content");
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (_) {
      return WEBOS_FS.putBinary(path, bytes, mimeType || "application/octet-stream");
    }
    return WEBOS_FS.putText(path, text);
  }

  async function open(path) {
    const normalized = guestPath(path);
    const record = await WEBOS_FS.read(normalized);
    if (!record) throw fsError("ENOENT", "No such file: " + normalized);
    if (record.type !== "file") throw fsError("EISDIR", "Is a directory: " + normalized);
    let content = new Uint8Array(await bytesFromRecord(record, normalized));
    return {
      async read(offset, length) {
        const start = Math.max(0, Number(offset) || 0);
        const count = Math.max(0, Number(length) || 0);
        return content.slice(start, start + count);
      },
      async write(offset, data) {
        if (!write) throw fsError("EROFS", "WebOS filesystem mount is read-only.");
        const start = Math.max(0, Number(offset) || 0);
        const chunk = asBytes(data);
        if (start + chunk.length > 256 * 1024 * 1024) throw fsError("EFBIG", "WebOS file limit exceeded (256 MiB).");
        const latest = await WEBOS_FS.read(normalized);
        const current = latest ? new Uint8Array(await bytesFromRecord(latest, normalized)) : content;
        const next = new Uint8Array(Math.max(current.length, start + chunk.length));
        next.set(current);
        next.set(chunk, start);
        await saveBytes(normalized, next, latest?.mimeType || record.mimeType);
        content = next;
        return chunk.length;
      },
      async truncate(size) {
        if (!write) throw fsError("EROFS", "WebOS filesystem mount is read-only.");
        const length = Math.max(0, Number(size) || 0);
        if (length > 256 * 1024 * 1024) throw fsError("EFBIG", "WebOS file limit exceeded (256 MiB).");
        const latest = await WEBOS_FS.read(normalized);
        const current = latest ? new Uint8Array(await bytesFromRecord(latest, normalized)) : content;
        const next = new Uint8Array(length);
        next.set(current.subarray(0, length));
        await saveBytes(normalized, next, latest?.mimeType || record.mimeType);
        content = next;
      },
      async close() {}
    };
  }

  async function create(path) {
    if (!write) throw fsError("EROFS", "WebOS filesystem mount is read-only.");
    const normalized = guestPath(path);
    if (await WEBOS_FS.exists(normalized)) throw fsError("EEXIST", "File already exists: " + normalized);
    await ensureParents(normalized);
    await WEBOS_FS.putBinary(normalized, new Uint8Array(0), "application/octet-stream");
    return open(normalized);
  }

  return Object.freeze({
    async getattr(path) {
      const normalized = guestPath(path);
      const entry = await WEBOS_FS.read(normalized);
      if (!entry) throw fsError("ENOENT", "No such path: " + normalized);
      const directory = entry.type === "directory";
      return {
        type: directory ? "directory" : "file",
        size: directory ? 0 : Number(entry.size) || 0,
        mtimeMs: Number(entry.modified) || Date.now(),
        mode: directory ? 0o40755 : 0o100644
      };
    },
    async readdir(path) {
      const normalized = guestPath(path);
      const entry = await WEBOS_FS.read(normalized);
      if (!entry) throw fsError("ENOENT", "No such directory: " + normalized);
      if (entry.type !== "directory") throw fsError("ENOTDIR", "Not a directory: " + normalized);
      const children = await WEBOS_FS.list(normalized);
      return children.map(child => ({
        name: child.path.slice(normalized === "/" ? 1 : normalized.length + 1),
        type: child.type
      }));
    },
    open,
    async create(path) { return create(path); },
    async mkdir(path) {
      if (!write) throw fsError("EROFS", "WebOS filesystem mount is read-only.");
      const normalized = guestPath(path);
      if (await WEBOS_FS.exists(normalized)) throw fsError("EEXIST", "Path already exists: " + normalized);
      await ensureParents(normalized);
      await WEBOS_FS.makeDirectory(normalized);
    },
    async rename(from, to) {
      if (!write || !remove) throw fsError("EROFS", "WebOS filesystem rename is not permitted.");
      const source = guestPath(from), destination = guestPath(to);
      if (source === "/" || destination === "/") throw fsError("EBUSY", "The filesystem root cannot be moved.");
      await ensureParents(destination);
      await WEBOS_FS.move(source, destination);
    },
    async unlink(path) {
      if (!remove) throw fsError("EROFS", "WebOS filesystem deletion is not permitted.");
      const normalized = guestPath(path);
      if (normalized === "/") throw fsError("EBUSY", "The filesystem root cannot be deleted.");
      const entry = await WEBOS_FS.read(normalized);
      if (!entry) throw fsError("ENOENT", "No such file: " + normalized);
      if (entry.type === "directory") throw fsError("EISDIR", "Is a directory: " + normalized);
      await WEBOS_FS.remove(normalized);
    },
    async rmdir(path) {
      if (!remove) throw fsError("EROFS", "WebOS filesystem deletion is not permitted.");
      const normalized = guestPath(path);
      if (normalized === "/") throw fsError("EBUSY", "The filesystem root cannot be deleted.");
      const entry = await WEBOS_FS.read(normalized);
      if (!entry) throw fsError("ENOENT", "No such directory: " + normalized);
      if (entry.type !== "directory") throw fsError("ENOTDIR", "Not a directory: " + normalized);
      if ((await WEBOS_FS.list(normalized)).length) throw fsError("ENOTEMPTY", "Directory is not empty: " + normalized);
      await WEBOS_FS.remove(normalized);
    }
  });
}

async function requestAccess(api) {
  if (!api?.permissions?.request) throw new Error("WebOS permission service is unavailable.");
  await api.permissions.request("filesystem.read", "Unkernel wants to read your existing WebOS files through /mnt/webos.");
  let write = false;
  let remove = false;
  try {
    await api.permissions.request("filesystem.write", "Allow Debian to create and edit files in your WebOS filesystem.");
    write = true;
  } catch (_) {}
  if (write) {
    try {
      await api.permissions.request("filesystem.delete", "Allow Debian to rename and delete files in your WebOS filesystem.");
      remove = true;
    } catch (_) {}
  }
  return { write, remove };
}

function createMount(access) {
  const fs = makeWebOSFs(access || { write: false, remove: false });
  return { fs, dispose() {} };
}

window.WebOSUnkernelMount = Object.freeze({ requestAccess, createMount });
})();
