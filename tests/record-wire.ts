import { print } from "ziran";
import { recordAAD, sealRecordV1, openRecordV1 } from "../account/encrypted/record";
import { seal } from "ziran/crypto/xchacha20-poly1305";
import { encodeBase64Url } from "ziran/bytes/base64url";
import { encodeUtf8 } from "ziran/text/utf8";

function check(value: boolean, message: string): void {
  if (!value) {
    throw new Error(message);
  }
}

export function main(): void {
  const metadata = {
    account_id: "a".repeat(64),
    app_id: "fixture",
    collection: "items",
    id: "item-1",
    schema: "fixture.v1"
  };
  const aad = JSON.stringify(metadata);
  check(recordAAD(metadata) === aad, "existing API exact AAD");
  const key = Array.from({ length: 32 }, (_, i) => i);
  const nonce = Array.from({ length: 24 }, (_, i) => i);
  for (const size of [0, 1, 2, 3, 15, 16, 17, 256, 4096]) {
    const plain = Array.from({ length: size }, (_, i) => i % 256);
    const sealed = seal(key, nonce, plain, encodeUtf8(aad));
    check(sealed !== undefined, "established provider seal");
    const expected = JSON.stringify({
      aad: metadata,
      alg: "xchacha20poly1305",
      ciphertext: encodeBase64Url(sealed!),
      key_id: "main",
      nonce: encodeBase64Url(nonce),
      profile: "daochi-record-v1"
    });
    const wire = sealRecordV1({ ...metadata, key_id: "main" }, key, nonce, plain);
    check(wire === expected, "existing API exact envelope");
    const opened = openRecordV1(metadata, key, wire!);
    check(opened !== undefined, "existing API opens shared envelope");
    check(
      JSON.stringify(opened!.plaintext) === JSON.stringify(plain),
      "plaintext bytes"
    );
  }
  const wire = sealRecordV1({ ...metadata, key_id: "main" }, key, nonce, [1, 2, 3])!;
  check(openRecordV1({ ...metadata, account_id: "b".repeat(64) }, key, wire) === undefined, "other account denied");
  check(openRecordV1({ ...metadata, app_id: "other" }, key, wire) === undefined, "other app denied");
  check(openRecordV1(metadata, key, "{}") === undefined, "malformed denied");
  check(openRecordV1(metadata, key, wire + "garbage") === undefined, "trailing input denied");
  const bad = { ...metadata, id: "bad/id" };
  check(recordAAD(bad) === undefined, "label validation retained");
  print("Mesh shared record wire and existing API passed");
}
