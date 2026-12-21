// Offline compatibility assertions retained from the Mesh module.
import { print } from "ziran";
import * as m from "../account/encrypted/entity";

const add = (a: number, b: number) => a + b;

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
  print("PASS mesh/entity -> modules/mesh/entity.ts");
}
