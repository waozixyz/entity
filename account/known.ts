import { parseJson, signal } from "ziran";
import { isHex } from "ziran/bytes/hex";
import { isObject } from "ziran/json/json";
import type { DocumentStorage } from "ziran/storage/documents";
import { byteLength } from "ziran/text/utf8";

interface KnownAccount {
  id: string;
  username: string;
  used: number;
}

const file = "accounts.json";
const limit = 8;

let storage: DocumentStorage | undefined;
let owner = "";

export const accountUsername = signal(""),
  accountNotice = signal("");

export function usernameText(value: string): boolean {
  return (
    value.length > 0 &&
    byteLength(value) <= 80 &&
    value.indexOf("\u0000") < 0 &&
    !isHex(value, 64)
  );
}

function read(): { list: KnownAccount[]; text: string; missing: boolean } | undefined {
  if (storage === undefined) {
    return undefined;
  }
  const saved = storage.read(file);
  if (!saved.ok) {
    return undefined;
  }
  const list: KnownAccount[] = [];
  if (saved.missing) {
    return { list, text: "", missing: true };
  }
  const parsed = parseJson(saved.text);
  const accounts =
    parsed.ok && isObject(parsed.value) && parsed.value.version === 1
      ? parsed.value.accounts
      : undefined;
  if (Array.isArray(accounts)) {
    for (let i = 0; i < accounts.length && list.length < limit; i++) {
      const item = accounts[i];
      if (
        isObject(item) &&
        typeof item.id === "string" &&
        isHex(item.id, 64) &&
        typeof item.username === "string" &&
        (item.username === "" || usernameText(item.username)) &&
        typeof item.used === "number"
      ) {
        list.push({ id: item.id, username: item.username, used: item.used });
      }
    }
  }
  return { list, text: saved.text, missing: false };
}

function lookup(id: string): string {
  const saved = read();
  if (saved === undefined) {
    return "";
  }
  for (let i = 0; i < saved.list.length; i++) {
    if (saved.list[i].id === id) {
      return saved.list[i].username;
    }
  }
  return "";
}

export function followKnownAccount(id: string) {
  owner = id;
  accountUsername.value = id === "" ? "" : lookup(id);
}

export function connectKnownAccounts(value: DocumentStorage) {
  storage = value;
}

export function rememberAccount(id: string, username: string) {
  const saved = read();
  if (saved === undefined || storage === undefined || !isHex(id, 64)) {
    return;
  }
  let name = usernameText(username) ? username : "";
  const next: KnownAccount[] = [];
  for (let i = 0; i < saved.list.length; i++) {
    if (saved.list[i].id === id) {
      if (name === "") {
        name = saved.list[i].username;
      }
    } else if (next.length < limit - 1) {
      next.push(saved.list[i]);
    }
  }
  const list: KnownAccount[] = [{ id, username: name, used: Date.now() }];
  for (let i = 0; i < next.length; i++) {
    list.push(next[i]);
  }
  storage.writeIf(
    file,
    JSON.stringify({ version: 1, accounts: list }),
    saved.missing ? { missing: true } : { text: saved.text }
  );
  if (id === owner) {
    accountUsername.value = name;
  }
}

/** A deleted account is no longer offered on this device. */
export function forgetKnownAccount(id: string) {
  const saved = read();
  if (saved === undefined || storage === undefined || saved.missing) {
    return;
  }
  const accounts: KnownAccount[] = [];
  for (let i = 0; i < saved.list.length; i++) {
    if (saved.list[i].id !== id) {
      accounts.push(saved.list[i]);
    }
  }
  if (accounts.length < saved.list.length) {
    storage.writeIf(file, JSON.stringify({ version: 1, accounts }), { text: saved.text });
  }
}

export function recentUsername(): string {
  const saved = read();
  if (saved === undefined) {
    return "";
  }
  for (let i = 0; i < saved.list.length; i++) {
    if (saved.list[i].username !== "") {
      return saved.list[i].username;
    }
  }
  return "";
}

export function signedInNotice(id: string, username: string) {
  const name = usernameText(username) ? username : lookup(id);
  accountNotice.value =
    name !== ""
      ? name
      : id.length > 20
        ? id.slice(0, 8) + "…" + id.slice(id.length - 8)
        : id;
}
