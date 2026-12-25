// Entity inbe-link:2 byte contract from legacy Entity pairing.zi.
import { generate, sharedSecret } from "ziran/x25519/keys";
import {
  mlKem768KeyPair,
  mlKem768Encapsulate,
  mlKem768Decapsulate,
  randomBytes,
  cleanse,
} from "ziran/oqs/keys";
import { blake2b } from "ziran/crypto/blake2b";
import { seal, open } from "ziran/crypto/xchacha20-poly1305";
import { encodeHex, decodeHex } from "ziran/bytes/hex";
import { encodeUtf8, decodeUtf8 } from "ziran/text/utf8";
import { nodeOrigin } from "ziran/mesh/origin";
import { validate } from "ziran/mesh/keys";
import type { KeyProvider } from "ziran/mesh/keys";
import type { Recovery } from "ziran/mesh/recovery";

export interface LinkKeys {
  privateKey: string;
  publicKey: string;
  kemPublic: number[];
  kemSecret: number[];
}
export interface LinkCode {
  id: string;
  commitment: string;
  sends: boolean;
  server: string;
}
const ACCOUNT = 3905;
const HEADER = 1160;
export function hex(value: string, size: number): boolean {
  if (value.length !== size) return false;
  for (let i = 0; i < value.length; i++) {
    if ("0123456789abcdef".indexOf(value[i]) < 0) return false;
  }
  return true;
}
export function serverValid(server: string): boolean {
  return server.length > 0 && server.length <= 511 && nodeOrigin(server) !== "";
}
/** Whether TEXT is the address in a code of a direct pairing: a private IPv4
 * address and a port, spelled in one way only. `serverValid` never accepts it. */
export function lanOrigin(text: string): boolean {
  if (text.length > 28 || text.slice(0, 7) !== "http://") return false;
  const parts: number[] = [];
  let value = -1;
  for (let i = 7; i <= text.length; i++) {
    const digit = i < text.length ? text.charCodeAt(i) - 48 : -1;
    if (digit >= 0 && digit <= 9) {
      if (value === 0) return false;
      value = value < 0 ? digit : value * 10 + digit;
      continue;
    }
    const end =
      parts.length === 4 ? "" : parts.length === 3 ? ":" : ".";
    if (value < 0 || parts.length > 4 || text.slice(i, i + 1) !== end)
      return false;
    parts.push(value);
    value = -1;
  }
  if (parts.length !== 5 || parts[4] < 1 || parts[4] > 65535) return false;
  for (let i = 0; i < 4; i++) if (parts[i] > 255) return false;
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}
function bytes(value: string): number[] {
  const result = decodeHex(value);
  if (result === undefined) throw new Error("invalid-bytes");
  return result;
}
function hash(label: string, input: number[]): number[] {
  const prefix = encodeUtf8(label);
  while (prefix.length < 16) prefix.push(0);
  const material = prefix.concat(input);
  const result = blake2b(material, 32);
  cleanse(material);
  cleanse(input);
  if (result === undefined) throw new Error("unavailable");
  return result;
}
export function newKeys(): LinkKeys {
  const classical = generate();
  const kem = mlKem768KeyPair();
  if (!classical.ok || kem === undefined) throw new Error("unavailable");
  return {
    ...classical.keys,
    kemPublic: kem.public_key,
    kemSecret: kem.secret_key,
  };
}
export function forget(keys: LinkKeys): void {
  keys.privateKey = "";
  cleanse(keys.kemSecret);
}
export function newId(): string {
  const value = randomBytes(16);
  if (value === undefined) throw new Error("unavailable");
  return encodeHex(value);
}
export function bundle(keys: LinkKeys): string {
  return keys.publicKey + encodeHex(keys.kemPublic);
}
export function commitment(value: string): string {
  return encodeHex(hash("inbe-link-hash-2", bytes(value)));
}
export function codeText(
  id: string,
  keys: LinkKeys,
  sends: boolean,
  server: string,
): string {
  if (!hex(id, 32) || (!serverValid(server) && !lanOrigin(server)))
    throw new Error("invalid-code");
  return (
    "inbe-link:2:" +
    id +
    ":" +
    commitment(sends ? keys.publicKey : bundle(keys)) +
    ":" +
    (sends ? "s" : "r") +
    ":" +
    server
  );
}
function readCode(text: string): LinkCode | undefined {
  if (text.length > 640 || text.slice(0, 12) !== "inbe-link:2:")
    return undefined;
  if (text[44] !== ":" || text[109] !== ":" || text[111] !== ":")
    return undefined;
  const id = text.slice(12, 44),
    key = text.slice(45, 109),
    mode = text[110],
    server = text.slice(112);
  if (
    !hex(id, 32) ||
    !hex(key, 64) ||
    (mode !== "s" && mode !== "r")
  )
    return undefined;
  return { id, commitment: key, sends: mode === "s", server };
}
/** A code that a node relays. */
export function parseCode(text: string): LinkCode | undefined {
  const code = readCode(text);
  return code !== undefined && serverValid(code.server) ? code : undefined;
}
/** A code of a device that is paired directly; its `server` is that device. */
export function parseLanCode(text: string): LinkCode | undefined {
  const code = readCode(text);
  return code !== undefined && lanOrigin(code.server) ? code : undefined;
}
export function readBundle(value: string, expected?: string): boolean {
  return (
    hex(value, 2432) &&
    (expected === undefined || commitment(value) === expected)
  );
}
export function confirmation(keyHash: string, scannerBundle: string): string {
  const h = hash("inbe-link-code-2", bytes(keyHash + scannerBundle));
  const value = (h[0] * 16777216 + h[1] * 65536 + h[2] * 256 + h[3]) % 1000000;
  let text = "" + value;
  while (text.length < 6) text = "0" + text;
  return text;
}
function sealingKey(
  keys: LinkKeys,
  peer: string,
  quantum: number[],
  kemPublic: number[],
  ciphertext: number[],
  shows: boolean,
): number[] {
  const shared = sharedSecret(keys.privateKey, peer);
  if (!shared.ok) throw new Error("invalid-peer");
  const classical = bytes(shared.sharedSecret);
  const shower = shows ? keys.publicKey : peer;
  const scanner = shows ? peer : keys.publicKey;
  try {
    return hash(
      "inbe-link-key-2\n",
      classical.concat(quantum, bytes(shower + scanner), kemPublic, ciphertext),
    );
  } finally {
    cleanse(classical);
    cleanse(quantum);
  }
}
export function sealAccount(
  recovery: Recovery,
  server: string,
  id: string,
  keys: LinkKeys,
  receiver: string,
  shows: boolean,
): string {
  if (!readBundle(receiver) || (server !== "" && !serverValid(server)))
    throw new Error("invalid-peer");
  const context = encodeUtf8(recovery.context),
    address = encodeUtf8(server);
  const a = recovery.keys;
  if (
    context.length > 127 ||
    !hex(a.accountId, 64) ||
    !hex(a.publicKey, 2624) ||
    !hex(a.privateKey, 5120)
  )
    throw new Error("invalid-account");
  const plain = [3].concat(
    bytes(a.accountId + a.publicKey + a.privateKey),
    [address.length >> 8, address.length & 255],
    address,
    context,
  );
  let key: number[] = [];
  try {
    const kemPublic = bytes(receiver.slice(64));
    const kem = mlKem768Encapsulate(kemPublic),
      nonce = randomBytes(24);
    if (kem === undefined || nonce === undefined)
      throw new Error("unavailable");
    key = sealingKey(
      keys,
      receiver.slice(0, 64),
      kem.shared_secret,
      kemPublic,
      kem.ciphertext,
      shows,
    );
    const sealed = seal(key, nonce, plain, encodeUtf8(id));
    if (sealed === undefined) throw new Error("unavailable");
    return (
      keys.publicKey +
      encodeHex(
        kem.ciphertext.concat(
          nonce,
          sealed.slice(sealed.length - 16),
          sealed.slice(0, sealed.length - 16),
        ),
      )
    );
  } finally {
    cleanse(plain);
    cleanse(context);
    cleanse(key);
  }
}
export function openAccount(
  message: string,
  id: string,
  keys: LinkKeys,
  shows: boolean,
  provider: KeyProvider,
  expected?: string,
): { recovery: Recovery; server: string } {
  if (
    !hex(message, message.length) ||
    message.length % 2 !== 0 ||
    message.length < (HEADER + ACCOUNT + 2) * 2 ||
    message.length > (HEADER + ACCOUNT + 641) * 2
  )
    throw new Error("invalid-message");
  const sender = message.slice(0, 64);
  if (expected !== undefined && commitment(sender) !== expected)
    throw new Error("invalid-peer");
  const wire = bytes(message),
    ciphertext = wire.slice(32, 1120),
    nonce = wire.slice(1120, 1144);
  const quantum = mlKem768Decapsulate(ciphertext, keys.kemSecret);
  if (quantum === undefined) throw new Error("unavailable");
  const key = sealingKey(
    keys,
    sender,
    quantum,
    keys.kemPublic,
    ciphertext,
    shows,
  );
  let plain: number[] | undefined;
  try {
    plain = open(
      key,
      nonce,
      wire.slice(HEADER).concat(wire.slice(1144, HEADER)),
      encodeUtf8(id),
    );
    if (plain === undefined || plain.length < ACCOUNT + 2 || plain[0] !== 3)
      throw new Error("invalid-message");
    const length = plain[ACCOUNT] * 256 + plain[ACCOUNT + 1],
      at = ACCOUNT + 2 + length;
    if (length > 511 || at > plain.length || plain.length - at > 127)
      throw new Error("invalid-message");
    const server = decodeUtf8(plain.slice(ACCOUNT + 2, at)),
      context = decodeUtf8(plain.slice(at));
    if (
      server === undefined ||
      context === undefined ||
      (server !== "" && !serverValid(server))
    )
      throw new Error("invalid-message");
    const account = {
      accountId: encodeHex(plain.slice(1, 33)),
      publicKey: encodeHex(plain.slice(33, 1345)),
      privateKey: encodeHex(plain.slice(1345, ACCOUNT)),
    };
    const checked = validate(account, provider);
    if (!checked.ok) throw new Error("invalid-account");
    return { recovery: { keys: checked.keys, context }, server };
  } finally {
    cleanse(key);
    if (plain !== undefined) cleanse(plain);
  }
}
