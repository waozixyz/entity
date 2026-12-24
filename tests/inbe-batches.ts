import { print } from "ziran";
import { sealRequest } from "../profile/inbe-wire";
import type { Upload } from "../profile/inbe-store";

export function main(): void {
  const key = Array.from({ length: 32 }, (_, i) => i);
  let serial = 0;
  function batch(count: number, size: number) {
    const writes: Upload[] = [];
    const document = JSON.stringify({ text: "a".repeat(size) });
    for (let i = 0; i < count; i++) {
      writes.push({ sequence: i + 1, collection: "days", id: "d".repeat(150) + i,
        updated_at: 1700000000000 + i, deleted_at: 0, note_bytes: 0, document });
    }
    return sealRequest({ since: 0, cursor: "", complete: false, writes },
      "a".repeat(64), "fixture", key, () => {
        serial++;
        return Array.from({ length: 12 }, (_, i) => i === 0 ? serial % 256 : i === 1 ? Math.floor(serial / 256) : 0);
      }, { accepts: () => true });
  }
  const full = batch(200, 1800);
  if (full === undefined || full.length > 1000000 || !full.includes("d".repeat(150) + "199")) {
    throw new Error("full batch lost records");
  }
  if (batch(201, 1) !== undefined || batch(4, 130000) !== undefined || batch(3, 130000) === undefined) {
    throw new Error("record or byte limit");
  }
  print("Inbe upload count and encrypted size bounds passed");
}
