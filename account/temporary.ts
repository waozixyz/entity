import { parseJson, signal } from "ziran";
import { isHex } from "ziran/bytes/hex";
import { isObject } from "ziran/json/json";
import type {
  DocumentStorage,
  DocumentVersion,
  DocumentWrite
} from "ziran/storage/documents";

export const signedInAccount = signal(""),
  accountTemporary = signal(false),
  /** A LAN import or a temporary account made after deletion stays local. */
  accountLocal = signal(false);

export interface TemporaryJoin {
  account: string;
  into: string;
}

export interface TemporaryAccounts {
  accounts: string[];
  joins: TemporaryJoin[];
  /** An account was deleted here and the person has not signed in since. */
  local: boolean;
  /** The deleted account whose records the next local account takes over. */
  deleted: string;
  version: DocumentVersion;
}

export const temporaryFile = "account-temporary.json";
const limit = 8;
let last: { text: string; value: TemporaryAccounts } | undefined;

// Asked several times a second. The same text always gives the same accounts,
// and nobody changes the value itself.
export function readTemporary(storage: DocumentStorage): TemporaryAccounts | undefined {
  const saved = storage.read(temporaryFile);
  if (!saved.ok) {
    return undefined;
  }
  const value: TemporaryAccounts = {
    accounts: [],
    joins: [],
    local: false,
    deleted: "",
    version: saved.missing ? { missing: true } : { text: saved.text }
  };
  if (saved.missing) {
    return value;
  }
  if (last !== undefined && last.text === saved.text) {
    return last.value;
  }
  const parsed = parseJson(saved.text);
  if (
    !parsed.ok ||
    !isObject(parsed.value) ||
    parsed.value.version !== 1 ||
    !Array.isArray(parsed.value.accounts) ||
    !Array.isArray(parsed.value.joins)
  ) {
    return undefined;
  }
  value.local = parsed.value.local === true;
  const deleted = parsed.value.deleted;
  if (typeof deleted === "string" && isHex(deleted, 64)) {
    value.deleted = deleted;
  }
  const accounts = parsed.value.accounts,
    joins = parsed.value.joins;
  for (let i = 0; i < accounts.length && value.accounts.length < limit; i++) {
    const id = accounts[i];
    if (typeof id === "string" && isHex(id, 64)) {
      value.accounts.push(id);
    }
  }
  for (let i = 0; i < joins.length && value.joins.length < limit; i++) {
    const item = joins[i];
    if (
      isObject(item) &&
      typeof item.account === "string" &&
      isHex(item.account, 64) &&
      typeof item.into === "string" &&
      isHex(item.into, 64)
    ) {
      value.joins.push({ account: item.account, into: item.into });
    }
  }
  last = { text: saved.text, value };
  return value;
}

export function isTemporary(saved: TemporaryAccounts, owner: string): boolean {
  for (let i = 0; i < saved.accounts.length; i++) {
    if (saved.accounts[i] === owner) {
      return true;
    }
  }
  return false;
}

export function pendingJoin(saved: TemporaryAccounts, owner: string): string {
  if (owner === "") {
    return "";
  }
  for (let i = 0; i < saved.joins.length; i++) {
    if (saved.joins[i].into === owner) {
      return saved.joins[i].account;
    }
  }
  return "";
}

function write(
  storage: DocumentStorage,
  accounts: string[],
  joins: TemporaryJoin[],
  version: DocumentVersion,
  local = false,
  deleted = ""
): DocumentWrite | undefined {
  const value: { [key: string]: unknown } = { version: 1, accounts, joins };
  if (local) {
    value.local = true;
  }
  if (deleted !== "") {
    value.deleted = deleted;
  }
  return storage.writeIf(temporaryFile, JSON.stringify(value), version);
}

export function addTemporary(
  storage: DocumentStorage,
  saved: TemporaryAccounts,
  owner: string
): DocumentWrite | undefined {
  const accounts: string[] = [];
  for (let i = 0; i < saved.accounts.length; i++) {
    if (saved.accounts[i] !== owner) {
      accounts.push(saved.accounts[i]);
    }
  }
  while (accounts.length >= limit) {
    accounts.shift();
  }
  accounts.push(owner);
  const joins = saved.joins.slice();
  if (saved.deleted !== "") {
    joins.push({ account: saved.deleted, into: owner });
  }
  return write(storage, accounts, joins, saved.version, saved.local);
}

/** The person signed in: accounts made here may use the server again. */
export function endLocal(
  storage: DocumentStorage,
  saved: TemporaryAccounts
): DocumentWrite | undefined {
  return write(storage, saved.accounts, saved.joins, saved.version);
}

export function addJoin(
  storage: DocumentStorage,
  saved: TemporaryAccounts,
  account: string,
  into: string
): DocumentWrite | undefined {
  const joins: TemporaryJoin[] = [];
  for (let i = 0; i < saved.joins.length; i++) {
    const item = saved.joins[i];
    if (item.account !== account || item.into !== into) {
      joins.push(item);
    }
  }
  while (joins.length >= limit) {
    joins.shift();
  }
  joins.push({ account, into });
  return write(storage, saved.accounts, joins, saved.version);
}

export function keepTemporary(
  storage: DocumentStorage,
  saved: TemporaryAccounts,
  owner: string
): DocumentWrite | undefined {
  const accounts: string[] = [],
    joins: TemporaryJoin[] = [];
  for (let i = 0; i < saved.accounts.length; i++) {
    if (saved.accounts[i] !== owner) {
      accounts.push(saved.accounts[i]);
    }
  }
  for (let i = 0; i < saved.joins.length; i++) {
    if (saved.joins[i].account !== owner) {
      joins.push(saved.joins[i]);
    }
  }
  return write(storage, accounts, joins, saved.version);
}

export function hasMarks(saved: TemporaryAccounts, owner: string): boolean {
  for (let i = 0; i < saved.joins.length; i++) {
    if (saved.joins[i].account === owner || saved.joins[i].into === owner) {
      return true;
    }
  }
  return isTemporary(saved, owner);
}

/** Drops every mark of an account that no longer exists. With `replace` the next
 * account made here takes over its records and stays on this device. */
export function forgetTemporary(
  storage: DocumentStorage,
  saved: TemporaryAccounts,
  owner: string,
  replace: boolean
): DocumentWrite | undefined {
  const accounts: string[] = [],
    joins: TemporaryJoin[] = [];
  for (let i = 0; i < saved.accounts.length; i++) {
    if (saved.accounts[i] !== owner) {
      accounts.push(saved.accounts[i]);
    }
  }
  for (let i = 0; i < saved.joins.length; i++) {
    const item = saved.joins[i];
    if (item.account !== owner && item.into !== owner) {
      joins.push(item);
    }
  }
  return write(storage, accounts, joins, saved.version, replace, replace ? owner : "");
}

export function forgetJoin(
  storage: DocumentStorage,
  saved: TemporaryAccounts,
  account: string,
  into: string
): DocumentWrite | undefined {
  const joins: TemporaryJoin[] = [];
  for (let i = 0; i < saved.joins.length; i++) {
    const item = saved.joins[i];
    if (item.account !== account || item.into !== into) {
      joins.push(item);
    }
  }
  return write(
    storage,
    saved.accounts,
    joins,
    saved.version,
    saved.local,
    saved.deleted
  );
}
