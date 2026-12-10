import { decodeHex, encodeHex } from "ziran/bytes/hex";
import { open as openChacha } from "ziran/crypto-module/chacha20-poly1305";
import { cancel, poll, start } from "ziran/crypto-module/pbkdf2";
import { open as openXchacha } from "ziran/crypto-module/xchacha20-poly1305";
import { startOpenBackup } from "ziran/mesh-module/backup-operation";
import type {
  BackupOperation,
  BackupResult,
  Derivation
} from "ziran/mesh-module/backup-operation";
import { parseBackup } from "ziran/mesh-module/backup";
import type { KeyProvider } from "ziran/mesh-module/keys";
import { publicId } from "ziran/mesh-module/keys";
import { readRecovery } from "ziran/mesh-module/recovery";
import type { Recovery } from "ziran/mesh-module/recovery";
import { decodeUtf8, encodeUtf8 } from "ziran/text/utf8";

export type KeyFileKind = "sealed" | "encrypted" | "plain" | "unknown";

const sealedHeader = "waozi-account-backup-v3\n";
const pbkdfHeader = "ksync-account-key-v2";
const xchachaHeader = "mesh-account-key-v3";
const fileLimit = 17663;
const iterationLimit = 100000000;

function withoutBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function trimValue(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && (value[start] === " " || value[start] === "\t")) {
    start++;
  }
  while (
    end > start &&
    (value[end - 1] === " " || value[end - 1] === "\t" || value[end - 1] === "\r")
  ) {
    end--;
  }
  return value.slice(start, end);
}

function lineValue(text: string, prefix: string): string {
  let cursor = 0;
  while (cursor < text.length) {
    let end = cursor;
    while (end < text.length && text[end] !== "\n") {
      end++;
    }
    const line = text.slice(cursor, end);
    if (line.startsWith(prefix)) {
      return trimValue(line.slice(prefix.length));
    }
    cursor = end + 1;
  }
  return "";
}

function jsonSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13;
}

function exportedKey(json: string): string | undefined {
  const field = '"exported_key"';
  const found = json.indexOf(field);
  if (found < 0) {
    return undefined;
  }
  let at = found + field.length;
  while (at < json.length && jsonSpace(json.charCodeAt(at))) {
    at++;
  }
  if (json[at] !== ":") {
    return undefined;
  }
  at++;
  while (at < json.length && jsonSpace(json.charCodeAt(at))) {
    at++;
  }
  if (json[at] !== '"') {
    return undefined;
  }
  at++;
  let value = "";
  while (at < json.length && json[at] !== '"') {
    let char = json[at];
    if (char === "\\") {
      at++;
      const escaped = json[at];
      if (escaped === "n") {
        char = "\n";
      } else if (escaped === "r") {
        char = "\r";
      } else if (escaped === "t") {
        char = "\t";
      } else if (escaped === "\\" || escaped === '"') {
        char = escaped;
      } else {
        return undefined;
      }
    }
    if (char === "\u0000") {
      return undefined;
    }
    value += char;
    at++;
  }
  return at < json.length && value !== "" ? value : undefined;
}

function lowerHex(text: string, length: number): string | undefined {
  if (text.length !== length) {
    return undefined;
  }
  let result = "";
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code >= 48 && code <= 57) {
      result += text[at];
    } else if (code >= 97 && code <= 102) {
      result += text[at];
    } else if (code >= 65 && code <= 70) {
      result += String.fromCharCode(code + 32);
    } else {
      return undefined;
    }
  }
  return result;
}

function canonicalKeys(input: string): string | undefined {
  let body = withoutBom(input);
  let start = 0;
  while (start < body.length && jsonSpace(body.charCodeAt(start))) {
    start++;
  }
  if (body[start] === "{") {
    const unwrapped = exportedKey(body);
    if (unwrapped === undefined) {
      return undefined;
    }
    body = unwrapped;
  }
  if (body.startsWith(pbkdfHeader) || body.startsWith(xchachaHeader)) {
    return undefined;
  }
  let id = "";
  let publicKey = "";
  let privateKey = "";
  let cursor = 0;
  while (cursor < body.length) {
    let end = cursor;
    while (end < body.length && body[end] !== "\n") {
      end++;
    }
    const line = body.slice(cursor, end);
    if (line.startsWith("public_id=")) {
      id = trimValue(line.slice(10));
    } else if (line.startsWith("public_key=")) {
      publicKey = trimValue(line.slice(11));
    } else if (line.startsWith("private_key=")) {
      privateKey = trimValue(line.slice(12));
    } else if (line.startsWith("secret_key=")) {
      privateKey = trimValue(line.slice(11));
    }
    cursor = end + 1;
  }
  const key = lowerHex(publicKey, 2624);
  const secret = lowerHex(privateKey, 5120);
  if (key === undefined || secret === undefined) {
    return undefined;
  }
  const derived = publicId(key);
  if (derived === undefined || (id !== "" && id !== derived)) {
    return undefined;
  }
  let text =
    "account-key-v1\nalgorithm=ML-DSA-44\npublic_id=" +
    derived +
    "\npublic_key=" +
    key +
    "\nprivate_key=" +
    secret +
    "\n";
  const context = lineValue(body, "self_context=");
  if (context !== "") {
    const bytes = decodeHex(context);
    if (bytes === undefined || bytes.length >= 128) {
      return undefined;
    }
    for (let at = 0; at < bytes.length; at++) {
      if (bytes[at] < 32 || bytes[at] === 127) {
        return undefined;
      }
    }
    text += "self_context=" + encodeHex(bytes) + "\n";
  }
  return text;
}

function plainRecovery(input: string, keys: KeyProvider): Recovery | undefined {
  const text = canonicalKeys(input);
  if (text === undefined) {
    return undefined;
  }
  const read = readRecovery(text, keys);
  return read.ok ? read.recovery : undefined;
}

export function keyFileKind(text: string): KeyFileKind {
  if (text.length === 0 || text.length > fileLimit || text.indexOf("\u0000") >= 0) {
    return "unknown";
  }
  const body = withoutBom(text);
  if (body.startsWith(sealedHeader)) {
    return parseBackup(text) === undefined ? "unknown" : "sealed";
  }
  if (body.startsWith(pbkdfHeader) || body.startsWith(xchachaHeader)) {
    return "encrypted";
  }
  return canonicalKeys(text) === undefined ? "unknown" : "plain";
}

export function keyFileNeedsPassword(kind: string): boolean {
  return kind === "sealed" || kind === "encrypted";
}

function finished(result: BackupResult): BackupOperation {
  return { poll: () => result, cancel: () => result };
}

function clear(bytes: number[]): void {
  for (let at = 0; at < bytes.length; at++) {
    bytes[at] = 0;
  }
}

function iterations(text: string): number {
  if (text === "" || text.length > 9) {
    return 0;
  }
  let value = 0;
  for (let at = 0; at < text.length; at++) {
    const digit = text.charCodeAt(at) - 48;
    if (digit < 0 || digit > 9) {
      return 0;
    }
    value = value * 10 + digit;
  }
  return value <= iterationLimit ? value : 0;
}

function openEncrypted(
  input: string,
  password: string,
  keys: KeyProvider
): BackupOperation {
  const body = withoutBom(input);
  const extended = body.startsWith(xchachaHeader);
  const nonceBytes = extended ? 24 : 12;
  const rounds = iterations(lineValue(body, "iterations="));
  const salt = decodeHex(lineValue(body, "salt="));
  const nonce = decodeHex(lineValue(body, "nonce="));
  const sealedText = lineValue(body, "ciphertext=");
  const sealed = decodeHex(sealedText);
  const marker = body.indexOf("\nciphertext=");
  if (
    password === "" ||
    rounds === 0 ||
    salt === undefined ||
    salt.length !== 16 ||
    nonce === undefined ||
    nonce.length !== nonceBytes ||
    sealed === undefined ||
    sealed.length <= 16 ||
    sealed.length > 8200 ||
    (extended && marker <= 0)
  ) {
    return finished({ state: "error", error: "format" });
  }
  const label = encodeUtf8(extended ? xchachaHeader : pbkdfHeader);
  const saltLength = extended ? label.length + salt.length : 32;
  const saltInput: number[] = [];
  for (let at = 0; at < label.length && saltInput.length < saltLength; at++) {
    saltInput.push(label[at]);
  }
  for (let at = 0; at < salt.length && saltInput.length < saltLength; at++) {
    saltInput.push(salt[at]);
  }
  const secret = encodeUtf8(password);
  const job = start(secret, saltInput, rounds, 32);
  clear(secret);
  if (job.state !== "started") {
    return finished({ state: "error", error: "derivation" });
  }
  const id = job.id;
  let final: BackupResult | undefined;
  function decrypt(key: number[]): BackupResult {
    const aad = extended ? encodeUtf8(body.slice(0, marker)) : [];
    const plain = extended
      ? openXchacha(key, nonce as number[], sealed as number[], aad)
      : openChacha(key, nonce as number[], sealed as number[], aad);
    clear(key);
    if (plain === undefined) {
      return { state: "error", error: "password" };
    }
    const text = decodeUtf8(plain);
    clear(plain);
    const recovery =
      text === undefined || text.indexOf("\u0000") >= 0
        ? undefined
        : plainRecovery(text, keys);
    return recovery === undefined
      ? { state: "error", error: "format" }
      : { state: "opened", recovery };
  }
  return {
    poll: () => {
      if (final !== undefined) {
        return final;
      }
      const reply = poll(id);
      if (reply.state === "pending" || reply.state === "started") {
        return { state: "pending" };
      }
      const result: BackupResult =
        reply.state === "done" && reply.bytes.length === 32
          ? decrypt(reply.bytes)
          : { state: "error", error: "derivation" };
      final = result;
      return result;
    },
    cancel: () => {
      if (final !== undefined) {
        return final;
      }
      cancel(id);
      const result: BackupResult = { state: "cancelled" };
      final = result;
      return result;
    }
  };
}

export function openKeyFile(
  text: string,
  password: string,
  derivation: Derivation,
  keys: KeyProvider
): BackupOperation {
  const kind = keyFileKind(text);
  if (kind === "sealed") {
    return startOpenBackup(text, password, derivation, keys);
  }
  if (kind === "encrypted") {
    return openEncrypted(text, password, keys);
  }
  if (kind === "plain") {
    const recovery = plainRecovery(text, keys);
    return finished(
      recovery === undefined
        ? { state: "error", error: "format" }
        : { state: "opened", recovery }
    );
  }
  return finished({ state: "error", error: "format" });
}
