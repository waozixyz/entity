// Best moves of two devices: the lower number per level and map version wins.
// Goes to entity/game-best.test.ts, next to profile/game-best.ts.
import { print } from "ziran";
import {
  bestDocument,
  bestRecordId,
  mergeBest,
  readBestDocument
} from "./profile/game-best";
import type { GameBest } from "./profile/game-best";
import { gameProgressId, readGameDocument } from "./profile/game-progress";

function check(value: boolean, label: string): void {
  if (!value) {
    throw new Error(label);
  }
}

function record(best: { [key: string]: number }, updated_at = 1): GameBest {
  const value = readBestDocument(
    JSON.stringify({ game: "shovey.classic", best, updated_at })
  );
  if (value === undefined) {
    throw new Error("a valid record was refused: " + JSON.stringify(best));
  }
  return value;
}

function merge(left: GameBest, right: GameBest): GameBest {
  const value = mergeBest(left, right);
  if (value === undefined) {
    throw new Error("a valid merge was refused");
  }
  return value;
}

// Contents only; the time is checked on its own.
function same(left: GameBest, right: GameBest): boolean {
  return (
    bestDocument({ ...left, updated_at: 0 }) ===
    bestDocument({ ...right, updated_at: 0 })
  );
}

const phone = record({ "1.3097574224": 60, "2.1418544689": 32 }, 10);
const tablet = record({ "1.3097574224": 51, "3.1983033974": 70 }, 20);
const third = record(
  { "1.3097574224": 55, "3.1983033974": 56, "10.4252876167": 58 },
  30
);

const both = merge(phone, tablet);
check(both.best["1.3097574224"] === 51, "the lower number of moves wins");
check(both.best["2.1418544689"] === 32, "a level only the phone won stays");
check(both.best["3.1983033974"] === 70, "a level only the tablet won stays");

// A changed map is another key: neither its result nor the old one is touched.
const changed = merge(phone, record({ "1.7": 90 }));
check(changed.best["1.3097574224"] === 60, "the old map keeps its result");
check(changed.best["1.7"] === 90, "the new map does not inherit a lower number");

// Any order and any repetition ends in the same record on every device.
const all = merge(merge(phone, tablet), third);
for (const other of [
  merge(phone, merge(tablet, third)),
  merge(merge(third, tablet), phone),
  merge(merge(tablet, phone), merge(third, tablet)),
  merge(all, all),
  merge(all, phone)
]) {
  check(same(all, other), "the order of merging must not matter");
}
check(same(merge(phone, record({})), phone), "an empty device changes nothing");

// Sync compares texts, so equal contents need equal texts.
check(
  bestDocument(record({ "2.1": 5, "10.1": 6, "1.9": 7 })) ===
    bestDocument(record({ "10.1": 6, "1.9": 7, "2.1": 5 })),
  "one text for one content"
);
const read = readBestDocument(bestDocument(all));
check(read !== undefined && same(read, all), "a written record reads back");

// A merge that adds something is newer than both, so no node keeps the old one.
check(both.updated_at > 20, "a combined record is newer than its parts");
check(
  merge(tablet, record({ "1.3097574224": 80 }, 5)).updated_at === 20,
  "a merge without news keeps its time"
);

for (const text of [
  "",
  "[]",
  '{"game":"shovey.classic"}',
  '{"game":"../bad","best":{},"updated_at":1}',
  '{"game":"shovey.classic","best":[],"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7":0},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7":-3},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7":2.5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7":"5"},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7":2147483648},"updated_at":1}',
  '{"game":"shovey.classic","best":{"0.7":5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"4097.7":5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.4294967296":5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"01.7":5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1":5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7.2":5},"updated_at":1}',
  '{"game":"shovey.classic","best":{"1.7":5},"updated_at":-1}'
]) {
  check(readBestDocument(text) === undefined, "must be refused: " + text);
}
check(
  mergeBest(phone, { ...tablet, game: "shovey.island" }) === undefined,
  "two games never mix"
);

// 4096 entries are the limit and still fit into one synced record.
const many: { [key: string]: number } = {};
for (let level = 1; level <= 4096; level++) {
  many[level + ".4294967295"] = 2147483647;
}
const full = record(many);
check(bestDocument(full).length < 146432, "a full record fits into one upload");
check(
  mergeBest(full, record({ "1.1": 5 })) === undefined,
  "a merge above the limit is refused, both devices keep their own"
);

// Released versions share the collection. They must neither read this record
// as progress nor find it under the progress record's id.
check(readGameDocument(bestDocument(both)) === undefined, "not a progress record");
check(bestRecordId("shovey.classic") !== gameProgressId("shovey.classic"), "own id");
print("ok best moves");
