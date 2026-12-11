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
  return shared === "granted" || shared === "denied" ? shared : "prompt";
}
async function requestPermission(permission: string, title: string, reason: string): Promise<boolean> {
  if (!window.WebOSPermissions) throw new Error("SparkOS permission service is unavailable. Access was not granted.");
  if (readDecision(permission) === "granted") return true;
  return window.WebOSPermissions.request(APP_ID, permission, title + "\n\n" + reason);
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
