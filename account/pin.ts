import { parseJson, randomId } from "ziran";
import { decodeHex, encodeHex, isHex } from "ziran/bytes/hex";
import { hmacSha256 } from "ziran/crypto/hmac";
import { isObject } from "ziran/json/json";
import type { KeyProvider } from "ziran/mesh/keys";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import type { Recovery } from "ziran/mesh/recovery";
import type { DocumentStorage, DocumentVersion } from "ziran/storage/documents";
import { encodeUtf8 } from "ziran/text/utf8";
import type { KeyVault } from "./retained";

// The device PIN. While it is set, `account.key` holds the recovery document
// sealed under the device key (Android Keystore or Linux Secret Service), and
// the PIN check is sealed the same way. The PIN only gates local unlocking:
// it never derives or wraps a key. Requiring the key file again after a
// chosen number of mistakes is an optional device preference.

export const lockedHeader = "entity-account-locked-v1\n";
export const pinFile = "account-pin.json";
export const pinLimits = [0, 3, 5, 10, 15, 20];

export interface PinRecord {
  owner: string;
  failures: number;
  limit: number;
  salt: string;
  hash: string;
  version: DocumentVersion;
}

export function validPin(pin: string): boolean {
  if (pin.length < 4 || pin.length > 12) {
    return false;
  }
  for (let i = 0; i < pin.length; i++) {
    const code = pin.charCodeAt(i);
    if (code < 48 || code > 57) {
      return false;
    }
  }
  return true;
}

function line(text: string, prefix: string): string {
  const at = text.indexOf("\n" + prefix);
  if (at < 0) {
    return "";
  }
  const start = at + 1 + prefix.length;
  const end = text.indexOf("\n", start);
  return end < 0 ? "" : text.slice(start, end);
}

/** The public ID of a locked selection, or undefined for any other text. */
export function lockedOwner(text: string): string | undefined {
  if (!text.startsWith(lockedHeader)) {
    return undefined;
  }
  const owner = line(text, "public_id=");
  return isHex(owner, 64) && line(text, "sealed=") !== "" ? owner : undefined;
}

export function lockText(recovery: Recovery, vault: KeyVault): string | undefined {
  const plain = writeRecovery(recovery);
  const sealed = plain === undefined ? undefined : vault.seal(plain);
  return sealed === undefined
    ? undefined
    : lockedHeader + "public_id=" + recovery.keys.accountId + "\nsealed=" + sealed + "\n";
}

export function unlockText(
  text: string,
  vault: KeyVault,
  provider: KeyProvider
): Recovery | undefined {
  const owner = lockedOwner(text);
  const plain = owner === undefined ? undefined : vault.open(line(text, "sealed="));
  if (owner === undefined || plain === undefined) {
    return undefined;
  }
  const read = readRecovery(plain, provider);
  return read.ok && read.recovery.keys.accountId === owner ? read.recovery : undefined;
}

export function pinHash(pin: string, salt: string): string {
  const key = decodeHex(salt);
  const digest =
    key === undefined ? undefined : hmacSha256(key, encodeUtf8("entity-pin-v1\n" + pin));
  return digest === undefined ? "" : encodeHex(digest);
}

/** Undefined when unreadable; a record with owner "" when no PIN is set. */
export function readPin(storage: DocumentStorage, vault: KeyVault | undefined): PinRecord | undefined {
  const saved = storage.read(pinFile);
  if (!saved.ok) {
    return undefined;
  }
  if (saved.missing) {
    return { owner: "", failures: 0, limit: 0, salt: "", hash: "", version: { missing: true } };
  }
  const parsed = parseJson(saved.text);
  const value = parsed.ok && isObject(parsed.value) ? parsed.value : undefined;
  if (
    value === undefined ||
    value.version !== 1 ||
    typeof value.owner !== "string" ||
    !isHex(value.owner, 64) ||
    typeof value.failures !== "number" ||
    !Number.isSafeInteger(value.failures) || value.failures < 0 ||
    typeof value.check !== "string"
  ) {
    return undefined;
  }
  const opened = vault === undefined ? undefined : vault.open(value.check);
  const check = opened === undefined ? undefined : parseJson(opened);
  const secret = check !== undefined && check.ok && isObject(check.value) ? check.value : undefined;
  // A previous record had no user-selected limit. Keep the preference
  // inside the sealed check so updating the counter cannot change it.
  const limit = secret?.limit ?? 0;
  if (typeof limit !== "number" || !pinLimits.includes(limit)) return undefined;
  return {
    limit,
    owner: value.owner,
    failures: value.failures,
    salt: secret !== undefined && typeof secret.salt === "string" ? secret.salt : "",
    hash: secret !== undefined && typeof secret.hash === "string" ? secret.hash : "",
    version: { text: saved.text }
  };
}

export function pinText(
  owner: string,
  pin: string,
  limit: number,
  vault: KeyVault
): string | undefined {
  if (!pinLimits.includes(limit)) return undefined;
  const salt = randomId();
  const check = vault.seal(JSON.stringify({ salt, hash: pinHash(pin, salt), limit }));
  return check === undefined
    ? undefined
    : JSON.stringify({ version: 1, owner, failures: 0, check });
}

export function withFailures(record: PinRecord, failures: number): string {
  const parsed = parseJson(record.version.text ?? "");
  const value = parsed.ok && isObject(parsed.value) ? parsed.value : {};
  return JSON.stringify({ version: 1, owner: record.owner, failures, check: value.check });
}

export function pinMatches(record: PinRecord, pin: string): boolean {
  return record.hash !== "" && record.salt !== "" && pinHash(pin, record.salt) === record.hash;
}
