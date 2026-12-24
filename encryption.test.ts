import { main as batches } from "./tests/inbe-batches";
import { main as recordVersions } from "./tests/encryption-record";
import { main as record } from "./tests/record-wire";
import { main as entity } from "./tests/encryption-entity";
import { main as seed } from "./tests/encryption-seed";
import { main as pairing } from "./tests/pairing-native";
import { main as fixtures } from "./tests/seed-fixtures";
import { main as collections } from "./tests/collection-vectors";
import { main as registry } from "./tests/collection-native";
export function main() {
  recordVersions();
  collections();
  registry();
  record();
  batches();
  entity();
  seed();
  fixtures();
  pairing();
}
