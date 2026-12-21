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
import { sync } from "ziran/mesh/sync-http";
import { now } from "ziran/time/time";
import { profileStore } from "../profile/store";
import { connectProfileSync, pumpProfileSync, profileSyncStatus } from "../profile/sync";
import { selectProfile, followProfile, profileLanguageReady } from "../profile/state";
import { copyProfile, stampProfile } from "../profile/model";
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
  const store = profileStore(storage, keys.accountId);
  const client = clientIdentity(storage, randomId);
  let requests = 0, firstUploads = -1, merges = 0;
  connectProfileSync({
    storage, client: client.poll, session: {}, keys: provider, device: provider, now, login,
    sync: (options) => {
      const body = JSON.parse(options.body!);
      if (requests === 0) firstUploads = body.encrypted_records.length;
      requests++;
      return sync(options, null);
    }
  });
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
      const previous = Math.max(before.value.identity_changed, before.value.nodes_changed, before.value.language_changed);
      check(after.value.identity_changed >= Math.max(started, previous + 1) &&
        after.value.identity_changed <= Math.max(Date.now(), previous + 1), "local store monotonic clock");
      const appearance = store.choose({ ...after.value, picture_kind: 0, abstract_picture: control.picture }, Date.now());
      check(appearance.ok, "offline picture edit");
      if (appearance.ok) wait(appearance.write);
    }
  }
  check(selectProfile(store), "select edited profile");
  const readyBefore = profileLanguageReady();
  if (control.mode === "sync") {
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
      check(profileSyncStatus.value !== "failed", "private node sync failed");
    }
    check(requests > 0 && profileSyncStatus.value === "synced", "sync completed");
  }
  check(selectProfile(store), "refresh result");
  const current = store.read();
  check(current.ok, "result profile");
  if (!current.ok) return;
  // Check both a running clock and a clock rollback against the released rule.
  for (const time of [current.value.identity_changed + 100, current.value.identity_changed - 100]) {
    const next = copyProfile(current.value);
    next.name = current.value.name + "!";
    stampProfile(current.value, next, time);
    check(next.identity_changed === Math.max(time, Math.max(current.value.identity_changed, current.value.nodes_changed, current.value.language_changed) + 1), "max(now, previous+1)");
  }
  const readyAfter = profileLanguageReady();
  const other = createKeys(provider);
  check(other.ok, "other dummy owner");
  if (other.ok) check(selectProfile(profileStore(storage, other.keys.accountId)) && !profileLanguageReady(), "other owner requires first pull");
  const guest = profileStore(storage);
  check(selectProfile(guest) && profileLanguageReady(), "guest ready immediately");
  wait(storage.write("result.json", JSON.stringify({
    profile: current.value, readyBefore, readyAfter, requests, firstUploads, merges
  })));
  print("PASS isolated Entity device " + control.mode);
}
