import { decodeUtf8 } from "ziran/text/utf8";
import { print } from "ziran";
import { entityCollections } from "../profile/collections";
import { entityRecordCollection, sealEntityRecord, openEntityRecord, entityRecordEnvelope } from "../account/encrypted/entity";

export function main(): void {
  // Synthetic secret only, never read from storage or generated as an account.
  const secret = Array.from({ length: 2560 }, (_, i) => i % 256);
  const nonce = Array.from({ length: 24 }, (_, i) => i);
  for (let i = 0; i < entityCollections.length; i++) {
    const kind = entityCollections[i];
    if (kind.collection !== entityRecordCollection(kind.name)) throw new Error("collection authority mismatch");
    const metadata = { account_id: "a".repeat(64), kind: kind.name, id: "fixture", schema: kind.schema };
    const wire = sealEntityRecord(secret, metadata, [1, 2, 3], nonce);
    if (wire === undefined) throw new Error("seal kind");
    const envelope = decodeUtf8(entityRecordEnvelope(wire)!);
    if (envelope === undefined) throw new Error("envelope text");
    const opened = openEntityRecord(secret, metadata, envelope, 1024);
    if (opened === undefined || opened.schema !== kind.schema || JSON.stringify(opened.plaintext) !== "[1,2,3]") throw new Error("open kind");
  }
  print("PASS Entity registry names and native round trips");
}
