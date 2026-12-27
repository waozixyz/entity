import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { x25519 } from "../../../ziran/ziran/node_modules/@noble/curves/ed25519.js";
import { blake2b } from "../../../ziran/ziran/node_modules/@noble/hashes/blake2.js";
import { xchacha20poly1305 } from "../../../ziran/ziran/node_modules/@noble/ciphers/chacha.js";
import { ml_kem768 } from "../../../ziran/ziran/node_modules/@noble/post-quantum/ml-kem.js";
import { ml_dsa44 } from "../../../ziran/ziran/node_modules/@noble/post-quantum/ml-dsa.js";

// Offline provider conformance: actual supported Noble algorithms, no HTTP,
// accounts, keys or storage outside this freshly generated synthetic fixture.
export const hex = (b) => Buffer.from(b).toString("hex");
export const bytes = (s) => Uint8Array.from(Buffer.from(s, "hex"));
export const publicId = (p) => createHash("sha256").update(bytes(p)).digest("hex");
export async function load(file, hosts, names) {
  const source = stripTypeScriptTypes(
    await readFile(new URL(file, import.meta.url), "utf8"),
  )
    .replace(/^import[\s\S]*?from\s+"[^"]+";\s*/gm, "")
    .replace(/\bexport /g, "");
  return new Function(
    ...Object.keys(hosts),
    source + ";return {" + names.join(",") + "}",
  )(...Object.values(hosts));
}
export const provider = {
  publicKey: (key) => ({
    ok: true,
    publicKey: hex(ml_dsa44.getPublicKey(bytes(key))),
  }),
};
const hosts = {
  generate: () => {
    const secret = randomBytes(32);
    return {
      ok: true,
      keys: {
        privateKey: hex(secret),
        publicKey: hex(x25519.getPublicKey(secret)),
      },
    };
  },
  sharedSecret: (s, p) => ({
    ok: true,
    sharedSecret: hex(x25519.getSharedSecret(bytes(s), bytes(p))),
  }),
  mlKem768KeyPair: () => {
    const k = ml_kem768.keygen();
    return { public_key: [...k.publicKey], secret_key: [...k.secretKey] };
  },
  mlKem768Encapsulate: (p) => {
    const k = ml_kem768.encapsulate(Uint8Array.from(p));
    return {
      ciphertext: [...k.cipherText],
      shared_secret: [...k.sharedSecret],
    };
  },
  mlKem768Decapsulate: (c, s) => [
    ...ml_kem768.decapsulate(Uint8Array.from(c), Uint8Array.from(s)),
  ],
  randomBytes: (n) => [...randomBytes(n)],
  cleanse: (a) => a.fill(0),
  blake2b: (b, size) => [...blake2b(Uint8Array.from(b), { dkLen: size })],
  seal: (k, n, p, a) => [
    ...xchacha20poly1305(
      Uint8Array.from(k),
      Uint8Array.from(n),
      Uint8Array.from(a),
    ).encrypt(Uint8Array.from(p)),
  ],
  open: (k, n, c, a) => {
    try {
      return [
        ...xchacha20poly1305(
          Uint8Array.from(k),
          Uint8Array.from(n),
          Uint8Array.from(a),
        ).decrypt(Uint8Array.from(c)),
      ];
    } catch {
      return undefined;
    }
  },
  encodeHex: hex,
  decodeHex: (s) => [...bytes(s)],
  encodeUtf8: (s) => [...new TextEncoder().encode(s)],
  decodeUtf8: (b) =>
    new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(b)),
  nodeOrigin: (s) => {
    try {
      const u = new URL(s);
      return u.origin === s &&
        (u.protocol === "https:" ||
          (u.protocol === "http:" && u.hostname === "127.0.0.1"))
        ? s
        : "";
    } catch {
      return "";
    }
  },
  validate: (k, p) =>
    p.publicKey(k.privateKey).publicKey === k.publicKey &&
    publicId(k.publicKey) === k.accountId
      ? { ok: true, keys: k }
      : { ok: false, error: "keys" },
};
export const protocol = await load("../account/pairing/protocol.ts", hosts, [
  "newKeys",
  "forget",
  "newId",
  "bundle",
  "commitment",
  "codeText",
  "parseCode",
  "parseLanCode",
  "readBundle",
  "confirmation",
  "sealAccount",
  "openAccount",
  "serverValid",
  "lanOrigin",
  "hex",
]);
/** Loads `startPairing` over PROTOCOL, which a test may watch. */
export async function loadPairing(hosts = protocol) {
  return load("../account/pairing/api.ts", hosts, ["startPairing"]);
}
const pair = ml_dsa44.keygen();
export const recovery = {
  keys: {
    accountId: publicId(hex(pair.publicKey)),
    publicKey: hex(pair.publicKey),
    privateKey: hex(pair.secretKey),
  },
  context: "synthetic-context",
};
export const origin = "http://127.0.0.1:8000";

export function store(initial) {
  let value = initial;
  const selections = [];
  return {
    ready: () => true,
    failed: () => false,
    read: () => ({
      ok: true,
      keys: value?.keys,
      context: value?.context ?? "",
    }),
    select: (keys, choice) => {
      selections.push(choice);
      assert.equal(value, undefined);
      assert.equal(choice.expectedOwner, "");
      value = { keys, context: choice.context };
      return { poll: () => ({ ok: true, owner: keys.accountId }) };
    },
    selections,
  };
}
