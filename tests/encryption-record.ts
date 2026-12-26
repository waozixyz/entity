// Keep the released record V1 and V2 API examples in the owning package.
import { print } from "ziran";
import * as m from "../account/encrypted/record";
import { decodeBase64Url, encodeBase64Url } from "ziran/bytes/base64url";

export function main() {
  const metadata: any = {
    account_id:
      "4a1b3e74813dd07620d955bfd7adc758e3205424bdaf0823b422053b059cefdf",
    app_id: "sdk.notes",
    collection: "private.notes",
    id: "one",
    schema: "notes.v1",
  };
  const header: any = {
    account_id:
      "4a1b3e74813dd07620d955bfd7adc758e3205424bdaf0823b422053b059cefdf",
    app_id: "sdk.notes",
    collection: "private.notes",
    id: "one",
    schema: "notes.v1",
    key_id: "example-key",
  };
  const key: any = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
  ];
  const nonce: any = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    21, 22, 23,
  ];
  if (
    !(
      m.recordAAD(metadata) ==
      '{"account_id":"4a1b3e74813dd07620d955bfd7adc758e3205424bdaf0823b422053b059cefdf","app_id":"sdk.notes","collection":"private.notes","id":"one","schema":"notes.v1"}'
    )
  ) {
    throw new Error("m.recordAAD(metadata)");
  }
  const encoded: any = m.sealRecordV1(header, key, nonce, [90, 88, 33]);
  const opened: any = m.openRecordV1(metadata, key, encoded);
  if (!(((opened as any).plaintext as any)[1] == 88)) {
    throw new Error("opened.plaintext[1]");
  }
  if (!(((opened as any).nonce as any)[23] == 23)) {
    throw new Error("opened.nonce[23]");
  }
  if (!((opened as any).key_id == "example-key")) {
    throw new Error("opened.key_id");
  }
  const second: any = m.sealRecordV2(header, key, nonce, [90, 88, 33]);
  const decoded: any = m.openRecordV2(metadata, key, second, 1024);
  if (!(((decoded as any).plaintext as any)[2] == 33)) {
    throw new Error("decoded.plaintext[2]");
  }
  if (!((decoded as any).schema == "notes.v1")) {
    throw new Error("decoded.schema");
  }
  legacyRecordV2(metadata, key, nonce);
  print("PASS Entity record V1 and V2 (including frozen Mesh edf6f20 vector)");
}

function check(value: boolean, message: string): void {
  if (!value) throw new Error("Mesh legacy V2: " + message);
}

function encodeFrame(bytes: number[]): string {
  const encoded = encodeBase64Url(bytes);
  check(encoded !== undefined, "mutation encoded as Base64url");
  return encoded!;
}

function legacyRecordV2(
  owner: m.RecordIdentity,
  key: number[],
  nonce: number[]
): void {
  // Frozen synthetic fixture, independently constructed with libsodium's
  // crypto_aead_xchacha20poly1305_ietf_encrypt from Mesh edf6f20 record.c
  // (aad_v2, seal_v2) and record.md. No production data or account keys.
  // Key = 00..1f, nonce = 00..17; AAD (no trailing newline):
  // mesh-record-v2\n4a1b3e74813dd07620d955bfd7adc758e3205424bdaf0823b422053b059cefdf
  // \nsdk.notes\nprivate.notes\none\nexample-key\nnotes.v1
  // Frame = MRV2 | nonce[24] | 11 | example-key | 8 | notes.v1 | ciphertext+tag.
  // Keep this literal independent of the current serializer and sealer.
  const wire =
    "TVJWMgABAgMEBQYHCAkKCwwNDg8QERITFBUWFwtleGFtcGxlLWtleQhub3Rlcy52MZ6YV17vUk4fw9uqfzRYsFOyIFelSSLDEnNHcrwtwQ";
  const plaintext = [0, 90, 88, 33, 127, 128, 195, 177, 240, 159, 140, 177, 255, 10];
  const opened = m.openRecordV2(owner, key, wire, plaintext.length);
  check(opened !== undefined, "frozen ciphertext opens at exact capacity");
  check(JSON.stringify(opened!.plaintext) === JSON.stringify(plaintext), "exact plaintext bytes");
  check(JSON.stringify(opened!.nonce) === JSON.stringify(nonce), "exact nonce bytes");
  check(opened!.key_id === "example-key", "embedded key ID");
  check(opened!.schema === "notes.v1", "embedded schema");
  check(
    m.openRecordV2(owner, key, wire, plaintext.length - 1) === undefined,
    "insufficient plaintext capacity rejected"
  );
  for (const foreign of [
    { ...owner, account_id: "b".repeat(64) },
    { ...owner, app_id: "other" },
    { ...owner, collection: "other" },
    { ...owner, id: "other" }
  ]) {
    check(m.openRecordV2(foreign, key, wire, 1024) === undefined, "identity mismatch rejected");
  }
  const wrongKey = key.slice();
  wrongKey[0] ^= 1;
  check(m.openRecordV2(owner, wrongKey, wire, 1024) === undefined, "key mismatch rejected");

  const raw = decodeBase64Url(wire, 79)!;
  check(raw.length === 79, "fixture frame length");
  const unknown = raw.slice();
  unknown[3] = 51; // MRV3: never interpret an unknown version as V2.
  check(
    m.openRecordV2(owner, key, encodeFrame(unknown), 1024) === undefined,
    "unknown version rejected"
  );
  // Mutate one byte at a time, keeping canonical Base64url and valid labels:
  // nonce, authenticated key ID, authenticated schema, ciphertext, final tag.
  const offsets = [4, 29, 41, 49, 78];
  const labels = ["nonce", "key ID", "schema", "ciphertext", "tag"];
  for (let i = 0; i < offsets.length; i++) {
    const corrupt = raw.slice();
    corrupt[offsets[i]] ^= 1;
    check(
      m.openRecordV2(owner, key, encodeFrame(corrupt), 1024) === undefined,
      labels[i] + " corruption rejected"
    );
  }
  for (const offset of [28, 40]) {
    const malformed = raw.slice();
    malformed[offset] = 0;
    check(
      m.openRecordV2(owner, key, encodeFrame(malformed), 1024) === undefined,
      "empty embedded label rejected"
    );
  }
  for (const length of [3, 28, 49, 78]) {
    check(
      m.openRecordV2(owner, key, encodeFrame(raw.slice(0, length)), 1024) === undefined,
      "truncated frame rejected"
    );
  }
}
