// Offline compatibility assertions retained from the Mesh module.
import { print } from "ziran";
import { digestSha256, sha256 } from "ziran/crypto/sha256";
import { encodeHex } from "ziran/bytes/hex";
import { workspace } from "ziran/files/workspace";
import * as m from "../account/encrypted/entity";

const add = (a: number, b: number) => a + b;

/** A synthetic picture becomes a sealed file that the ordinary chunk reader opens. */
function sealsFiles() {
  const files = workspace("entity-seal-test");
  const key: number[] = [];
  for (let i = 0; i < 32; i++) {
    key.push(i);
  }
  const plain: number[] = [];
  for (let i = 0; i < 50000; i++) {
    plain.push((i * 7 + (i >> 8)) & 255);
  }
  const hash = encodeHex(digestSha256(plain) ?? []);
  const writer = files.create("picture", 65536);
  writer.write(plain);
  writer.finish();
  const run = (expected: string, source: string, target: string) => {
    const poll = m.sealEntityFile(
      key,
      "photos",
      expected,
      files.root() + "/" + source,
      files.root() + "/" + target
    );
    let result = poll?.();
    while (result?.state === "pending") {
      result = poll?.();
    }
    return result;
  };
  const sealed = run(hash, "picture", "sealed");
  if (sealed?.state !== "sealed" || sealed.size !== plain.length + 16) {
    throw new Error("a file is sealed");
  }
  const reader = files.open("sealed", 65536);
  const bytes = reader.read(0, 65536);
  reader.close();
  if (encodeHex(digestSha256(bytes) ?? []) !== sealed.address) {
    throw new Error("the address names the sealed bytes");
  }
  const opened = m.openEntityChunk(key, "photos", hash, 0, bytes);
  if (opened === undefined || encodeHex(opened) !== encodeHex(plain)) {
    throw new Error("the sealed file opens to the picture");
  }
  if (
    run(sha256("other"), "picture", "wrong")?.state !== "failed" ||
    run(hash, "missing", "wrong")?.state !== "failed" ||
    run(hash, "picture", "no-folder/wrong")?.state !== "failed" ||
    m.sealEntityFile(key, "bad/kind", hash, "a", "b") !== undefined
  ) {
    throw new Error("only the named picture is sealed");
  }
  const part = m.sealEntityFile(
    key,
    "photos",
    sha256("longer content"),
    files.root() + "/picture",
    files.root() + "/part",
    3
  );
  let chunk = part?.();
  while (chunk?.state === "pending") {
    chunk = part?.();
  }
  const partReader = files.open("part", 65536);
  const partBytes = partReader.read(0, 65536);
  partReader.close();
  const expected = m.sealEntityChunk(key, "photos", sha256("longer content"), 3, plain);
  if (
    chunk?.state !== "sealed" ||
    expected === undefined ||
    encodeHex(partBytes) !== encodeHex(expected) ||
    encodeHex(digestSha256(partBytes) ?? []) !== chunk.address ||
    m.sealEntityFile(key, "photos", hash, "a", "b", 1000000) !== undefined ||
    m.sealEntityFile(key, "photos", hash, "a", "b", 0.5) !== undefined
  ) {
    throw new Error("a file is sealed as one chunk of longer content");
  }
  files.remove("part");
  files.remove("picture");
  files.remove("sealed");
  files.close();
}

export function main() {
  if (!(m.entityKindValid("notes") == true)) {
    throw new Error('m.entityKindValid("notes")');
  }
  if (!(m.entityKindValid("bad/name") == false)) {
    throw new Error('m.entityKindValid("bad/name")');
  }
  if (!(m.entityRecordCollection("notes") == "private.entity.v1.notes")) {
    throw new Error('m.entityRecordCollection("notes")');
  }
  if (!(m.entityRecordKind("private.entity.v1.notes") == "notes")) {
    throw new Error('m.entityRecordKind("private.entity.v1.notes")');
  }
  sealsFiles();
  print("PASS legacy Mesh vectors in account/encrypted/entity");
}
