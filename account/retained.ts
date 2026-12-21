import { parseJson } from "ziran";
import { isHex } from "ziran/bytes/hex";
import { isObject } from "ziran/json/json";
import type { KeyProvider } from "ziran/mesh/keys";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import type { Recovery } from "ziran/mesh/recovery";
import type {
  DocumentStorage,
  DocumentVersion,
  DocumentWrite
} from "ziran/storage/documents";

// Inactive keys: accounts signed out on this device or switched away from.
// They stay with all owner data until the owner signs in again. With a device
// vault (Android Keystore, Linux Secret Service) every entry is sealed under
// the device's key; without one they are as protected as `account.key`.

export interface KeyVault {
  /** True once the device key is available. */
  ready: () => boolean;
  /** Asks for the device key; it may become ready on a later frame. */
  want: () => void;
  /** Seals text under the device key, or undefined while it is unavailable. */
  seal: (text: string) => string | undefined;
  open: (sealed: string) => string | undefined;
}

interface Entry {
  id: string;
  text?: string;
  sealed?: string;
}

export interface RetainedKeys {
  entries: Entry[];
  version: DocumentVersion;
  provider: KeyProvider;
  vault?: KeyVault;
}

const file = "account-retained.json";
const limit = 16;

export function readRetained(
  storage: DocumentStorage,
  provider: KeyProvider,
  vault?: KeyVault
): RetainedKeys | undefined {
  const saved = storage.read(file);
  if (!saved.ok) {
    return undefined;
  }
  if (saved.missing) {
    return { entries: [], version: { missing: true }, provider, vault };
  }
  const parsed = parseJson(saved.text);
  const keys =
    parsed.ok && isObject(parsed.value) && parsed.value.version === 1
      ? parsed.value.keys
      : undefined;
  if (!Array.isArray(keys) || keys.length > limit) {
    return undefined;
  }
  const entries: Entry[] = [];
  for (let i = 0; i < keys.length; i++) {
    const item = keys[i];
    if (!isObject(item) || typeof item.id !== "string" || !isHex(item.id, 64)) {
      return undefined;
    }
    if (typeof item.text === "string") {
      entries.push({ id: item.id, text: item.text });
    } else if (typeof item.sealed === "string") {
      entries.push({ id: item.id, sealed: item.sealed });
    } else {
      return undefined;
    }
  }
  return { entries, version: { text: saved.text }, provider, vault };
}

export function retainedKey(kept: RetainedKeys, owner: string): Recovery | undefined {
  for (let i = 0; i < kept.entries.length; i++) {
    const entry = kept.entries[i];
    if (entry.id !== owner) {
      continue;
    }
    const text =
      entry.text !== undefined
        ? entry.text
        : kept.vault !== undefined && entry.sealed !== undefined
          ? kept.vault.open(entry.sealed)
          : undefined;
    if (text === undefined) {
      return undefined;
    }
    const read = readRecovery(text, kept.provider);
    return read.ok && read.recovery.keys.accountId === owner ? read.recovery : undefined;
  }
  return undefined;
}

export function retainedOwners(kept: RetainedKeys): string[] {
  const owners: string[] = [];
  for (let i = 0; i < kept.entries.length; i++) {
    owners.push(kept.entries[i].id);
  }
  return owners;
}

/** Adds `add` (newest first) and drops `remove`. Undefined when nothing
 * changes; null when the key cannot be written or the slot is full. */
export function writeRetained(
  storage: DocumentStorage,
  kept: RetainedKeys,
  add: Recovery | undefined,
  remove: string,
  vault?: KeyVault
): DocumentWrite | undefined | null {
  const next: Entry[] = [];
  let changed = false;
  if (add !== undefined) {
    const text = writeRecovery(add);
    if (text === undefined) {
      return null;
    }
    const sealed = vault === undefined ? undefined : vault.seal(text);
    next.push(
      sealed === undefined
        ? { id: add.keys.accountId, text }
        : { id: add.keys.accountId, sealed }
    );
    changed = true;
  }
  for (let i = 0; i < kept.entries.length; i++) {
    const entry = kept.entries[i];
    if (entry.id === remove || (add !== undefined && entry.id === add.keys.accountId)) {
      changed = true;
    } else {
      next.push(entry);
    }
  }
  if (!changed) {
    return undefined;
  }
  if (next.length > limit) {
    return null;
  }
  const write = storage.writeIf(
    file,
    JSON.stringify({ version: 1, keys: next }),
    kept.version
  );
  return write === undefined ? null : write;
}
