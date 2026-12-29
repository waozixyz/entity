// A headless Entity device using real document storage, login and signed sync.
// Driven only inside the network-isolated profile-sync.py fixture.
import { print } from "ziran";
import { documents } from "ziran/storage/documents";
import * as provider from "ziran/mldsa44/keys";
import { createKeys } from "ziran/mesh/keys";
import type { AccountKeys } from "ziran/mesh/keys";
import { clientIdentity } from "ziran/mesh/client-id";
import { randomId } from "ziran";
import { login } from "ziran/mesh/http";
import type { BoundSession } from "ziran/mesh/login";
import { sync } from "ziran/mesh/sync-http";
import { now } from "ziran/time/time";
import { profileStore } from "../profile/store";
import { connectProfileSync, pumpProfileSync, profileSyncStatus } from "../profile/sync";
import { selectProfile, followProfile, profileLanguageReady } from "../profile/state";
import { copyProfile, stampProfile } from "../profile/model";
import { gameBestService, mergeGameBest, readGameBest } from "../profile/game-best";
import { mergeGameProgress, readGameProgress } from "../profile/game-progress";
import { levelRecordEntries, mergeLevelRecord, readLevelRecord } from "../profile/level-records";
import {
  acknowledgeCompletion, pumpCompletionQueues, queuedCompletions, submitCompletion
} from "../profile/game-completions";
import type { DocumentWrite } from "ziran/storage/documents";

function check(value: boolean, label: string): void {
  if (!value) throw new Error(label);
}
function wait(write: DocumentWrite | undefined): void {
  check(write !== undefined, "write accepted");
  const deadline = Date.now() + 10000;
  while (!write!.done()) {
    check(!write!.failed() && !write!.conflict() && Date.now() < deadline, "durable write");
  }
}
const game = "shovey.classic";
function levels(owner: string): { [id: string]: string } {
  const found: { [id: string]: string } = {};
  for (const entry of levelRecordEntries(owner))
    found[entry.id] = entry.deleted ? "deleted" : readLevelRecord(owner, entry.id)!.document;
  return found;
}
// The same service call a game makes after a won level.
function play(owner: string, best: { [key: string]: number }): void {
  const document = { game, best };
  const deadline = Date.now() + 10000;
  for (;;) {
    const reply = JSON.parse(gameBestService(owner, {
      operation: "put", kind: "game-best", schema: "entity.game-best.v1", document
    }));
    if (reply.status === "done") return;
    check(reply.status === "pending" && Date.now() < deadline, "best moves saved: " + reply.status);
  }
}
export function main(): void {
  const storage = documents("profile-sync-test");
  const deadline = Date.now() + 25000;
  while (!storage.ready()) check(!storage.failed() && Date.now() < deadline, "storage ready");
  const controlRead = storage.read("control.json");
  check(controlRead.ok && !controlRead.missing, "control");
  const control = JSON.parse(controlRead.text);
  if (control.mode === "init") {
    const generated = createKeys(provider);
    check(generated.ok, "dummy account");
    if (generated.ok) wait(storage.write("fixture-keys.json", JSON.stringify(generated.keys)));
    print("PASS dummy account created in isolated storage");
    return;
  }
  const keyRead = storage.read("fixture-keys.json");
  check(keyRead.ok && !keyRead.missing, "synthetic keys");
  const keys = JSON.parse(keyRead.text) as AccountKeys;
  if (control.mode === "offline-wins") {
    const owner = keys.accountId, file = "game-completions." + owner + ".json";
    const wins = () => queuedCompletions(storage, owner);
    check(queuedCompletions(storage, "").length === 0, "guest isolation");
    if (control.step === 1) {
      check(wins().length === 0, "new queue");
      for (let i = 0; i < 120; i++) pumpCompletionQueues(storage);
      check(storage.read(file).missing, "idle queue wrote a file");
      for (const level of [1, 2]) {
        const reply = JSON.parse(submitCompletion(storage, owner, JSON.stringify({
          operation: "put", expected_owner: owner, game, level, moves: 2,
          map_hash: "a".repeat(64), actions: "22", trace: "0001", evidence_complete: true
        })));
        check(reply.status === "pending", "proof staged");
      }
      while (wins().length !== 2) {
        check(Date.now() < deadline, "proofs durable");
        pumpCompletionQueues(storage);
      }
    } else if (control.step === 2) {
      const pending = wins();
      check(pending.length === 2, "restart recovered both wins");
      for (const entry of pending) acknowledgeCompletion(storage, owner, entry.id);
      while (storage.read(file).text !== "{}") {
        check(Date.now() < deadline, "acknowledgements durable");
        pumpCompletionQueues(storage);
      }
    } else {
      check(wins().length === 0 && storage.read(file).text === "{}", "restart after acknowledgement");
    }
    check(storage.read("game-completions.guest.json").missing, "idle guest wrote a file");
    return;
  }
  const store = profileStore(storage, keys.accountId);
  const client = clientIdentity(storage, randomId);
  let last = "no answer";
  // Every run is a new process. The node limits logins, so a device keeps its session.
  const session: { value?: BoundSession } = {};
  const kept = storage.read("session.json");
  if (kept.ok && !kept.missing) session.value = JSON.parse(kept.text) as BoundSession;
  let requests = 0, firstUploads = -1, merges = 0;
  // Force a real compare-and-write conflict only at the final checkpoint.
  const syncStorage = control.mode === "conflict" ? {
    ...storage,
    writeIf: (name: string, text: string, expected: { missing?: boolean; text?: string }) =>
      storage.writeIf(name, text, name === "profile-sync." + keys.accountId + ".json"
        ? { missing: true } : expected)
  } : storage;
  connectProfileSync({
    storage: syncStorage, client: client.poll, session, keys: provider, device: provider, now,
    login: (options) => {
      const attempt = login(options);
      return { cancel: attempt.cancel, poll: () => {
        const result = attempt.poll();
        if (result.state !== "pending") last = "login " + JSON.stringify({ ...result, session: undefined });
        return result;
      } };
    },
    sync: (options) => {
      const body = JSON.parse(options.body!);
      if (requests === 0) firstUploads = body.encrypted_records.length;
      requests++;
      if (control.mode === "refused") {
        const refused = { state: "ready", status: 413, body: '{"error":"too large"}', registration: null };
        return { poll: () => refused, cancel: () => refused } as unknown as ReturnType<typeof sync>;
      }
      const request = sync(options, null);
      return { cancel: request.cancel, poll: () => {
        const result = request.poll();
        if (result.state === "ready" && result.status === 200 && control.damage) {
          // Damage only the isolated receiver's copy of a real signed sync reply.
          const page = JSON.parse(result.body);
          const levels = page.changes.encrypted_records.filter((item: { collection: string }) =>
            item.collection === "private.entity.v1.levels");
          check(levels.length === 2, "expected two levels in the same response");
          if (control.damage === "key") levels[1].key_id = "unknown";
          if (control.damage === "cipher") levels[1].ciphertext = "00";
          if (control.damage === "cursor") page.changes_complete = false;
          return { ...result, body: JSON.stringify(page) };
        }
        if (result.state === "error") last = "error " + result.code;
        if (result.state === "ready") last = "status " + result.status + (result.status === 200 ? "" : " " + result.body);
        return result;
      } };
    }
  });
  check(readGameBest(keys.accountId, game) !== undefined, "best moves readable");
  if (control.best !== undefined) {
    // best_clock stands for a device whose clock is wrong.
    if (control.best_clock === undefined) play(keys.accountId, control.best);
    else wait(mergeGameBest(keys.accountId, { game, best: control.best, updated_at: control.best_clock }));
  }
  if (control.progress !== undefined) {
    wait(mergeGameProgress(keys.accountId, {
      game, unlocked: control.progress.unlocked, completed: control.progress.completed, updated_at: Date.now()
    }));
  }
  if (control.level !== undefined) {
    wait(mergeLevelRecord(keys.accountId, {
      id: control.level.id, schema: "entity.levels.v1", deleted: control.level.deleted === true,
      document: control.level.deleted === true ? "{}" : JSON.stringify({ name: control.level.name }), changed: Date.now()
    }));
  }
  check(selectProfile(store), "select profile");
  const before = store.read();
  check(before.ok, "read profile");
  if (!before.ok) return;
  if (control.mode === "set") {
    const value = before.value;
    value.nodes = [control.origin_override ?? control.origin];
    value.nodes_changed = control.clock;
    value.name = control.name;
    value.identity_changed = control.clock;
    value.language = control.language;
    value.language_changed = control.clock;
    value.appearance_changed = control.appearance_clock ?? control.clock;
    value.picture_kind = 0;
    value.abstract_picture = control.picture;
    const write = store.write(value, before.version);
    check(write.ok, "fixture edit");
    if (write.ok) wait(write.write);
  }
  if (control.mode === "edit") {
    const started = Date.now();
    const change = store.update((value) => {
      value.name = control.name;
      value.language = control.language;
      return true;
    });
    check(change.ok, "offline local edit");
    if (change.ok) wait(change.write);
    const after = store.read();
    check(after.ok, "read offline edit");
    if (after.ok) {
      const previous = Math.max(before.value.identity_changed, before.value.nodes_changed, before.value.language_changed, before.value.profile_changed ?? 0);
      check(after.value.identity_changed >= Math.max(started, previous + 1) &&
        after.value.identity_changed <= Math.max(Date.now(), previous + 1), "local store monotonic clock");
      const appearance = store.choose({ ...after.value, picture_kind: 0, abstract_picture: control.picture }, Date.now());
      check(appearance.ok, "offline picture edit");
      if (appearance.ok) wait(appearance.write);
    }
  }
  check(selectProfile(store), "select edited profile");
  const readyBefore = profileLanguageReady();
  const expectFailure = control.mode === "refused" || control.mode === "damaged" || control.mode === "conflict";
  if (control.mode === "sync" || expectFailure) {
    const value = store.read();
    check(value.ok, "sync profile");
    if (!value.ok) return;
    const scope = {
      owner: keys.accountId, origin: control.origin, keys, store,
      value: () => { const read = store.read(); if (!read.ok) throw new Error("read"); return read.value; },
      current: () => true
    };
    while (Date.now() < deadline) {
      if (pumpProfileSync(scope)) { merges++; followProfile(); }
      if (requests > 0 && profileSyncStatus.value === "synced") break;
      if (expectFailure && requests > 0 && profileSyncStatus.value === "failed") break;
      check(profileSyncStatus.value !== "failed", "private node sync failed: " + last);
    }
    check(expectFailure ? profileSyncStatus.value === "failed" : requests > 0 && profileSyncStatus.value === "synced", "sync completed");
  }
  if (session.value !== undefined) wait(storage.write("session.json", JSON.stringify(session.value)));
  check(selectProfile(store), "refresh result");
  const current = store.read();
  check(current.ok, "result profile");
  if (!current.ok) return;
  // A joined record can be newer than either peer’s individual fields.
  const previous = Math.max(current.value.identity_changed, current.value.nodes_changed,
    current.value.language_changed, current.value.profile_changed ?? 0);
  for (const time of [current.value.identity_changed + 100, current.value.identity_changed - 100]) {
    const next = copyProfile(current.value);
    next.name = current.value.name + "!";
    stampProfile(current.value, next, time);
    check(next.identity_changed === Math.max(time, previous + 1), "max(now, previous+1)");
  }
  const readyAfter = profileLanguageReady();
  const other = createKeys(provider);
  check(other.ok, "other dummy owner");
  if (other.ok) check(selectProfile(profileStore(storage, other.keys.accountId)) && !profileLanguageReady(), "other owner requires first pull");
  const guest = profileStore(storage);
  check(selectProfile(guest) && profileLanguageReady(), "guest ready immediately");
  wait(storage.write("result.json", JSON.stringify({
    profile: current.value, readyBefore, readyAfter, requests, firstUploads, merges,
    best: readGameBest(keys.accountId, game)?.best,
    progress: readGameProgress(keys.accountId, game), levels: levels(keys.accountId)
  })));
  print("PASS isolated Entity device " + control.mode);
}
