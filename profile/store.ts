import { fieldTimes } from "./field-times";
import type {
  DocumentStorage,
  DocumentVersion,
  DocumentWrite
} from "ziran/storage/documents";
import {
  copyProfile,
  defaultProfile,
  readProfile,
  stampProfile,
  writeProfile
} from "./model";
import type { Profile } from "./model";
import type { PictureChoice } from "../pictures/choice";
import { isHex } from "ziran/bytes/hex";
import { stampAppearance } from "../appearance";

export type ProfileRead =
  | { ok: true; missing: boolean; value: Profile; version: DocumentVersion }
  | { ok: false };
export type ProfileWrite =
  { ok: true; write: DocumentWrite } | { ok: false; error: string };

export interface ProfileStore {
  read: () => ProfileRead;
  write: (profile: Profile, version: DocumentVersion) => ProfileWrite;
  update: (edit: (profile: Profile) => boolean, remote?: boolean) => ProfileWrite;
  choose: (choice: PictureChoice, now: number) => ProfileWrite;
}

// Breeze asks for the same profile through several short-lived stores on every
// frame. Read storage every time to see external writes, but only parse a new
// revision once. Callers can edit their snapshot, including its nested arrays.
let lastRead: { text: string; value: Profile } | undefined;

function readSnapshot(text: string, owner: string): Profile | undefined {
  if (lastRead === undefined || lastRead.text !== text) {
    const value = readProfile(text);
    if (value === undefined || value.owner_id !== owner) {
      return undefined;
    }
    lastRead = { text, value };
  }
  const value = lastRead.value;
  if (value.owner_id !== owner) {
    return undefined;
  }
  return {
    ...value,
    nodes: value.nodes.slice(),
    field_times: value.field_times ? fieldTimes(value) : undefined,
    extensions: value.extensions.map((item) => ({ ...item }))
  };
}

export function profileFile(owner: string): string {
  return owner === "" ? "entity.json" : "entity." + owner + ".json";
}

// The host supplies a scope. This store never chooses an account, reads keys
// or copies a guest profile into an account.
export function profileStore(storage: DocumentStorage, owner = ""): ProfileStore {
  const valid = owner === "" || isHex(owner, 64),
    name = profileFile(owner);
  function read(): ProfileRead {
    if (!valid) {
      return { ok: false };
    }
    const document = storage.read(name);
    if (!document.ok) {
      return { ok: false };
    }
    if (document.missing) {
      const value = defaultProfile();
      value.owner_id = owner;
      return { ok: true, missing: true, value, version: { missing: true } };
    }
    const value = readSnapshot(document.text, owner);
    return value === undefined
      ? { ok: false }
      : { ok: true, missing: false, value, version: { text: document.text } };
  }
  function write(profile: Profile, version: DocumentVersion): ProfileWrite {
    if (!valid || profile.owner_id !== owner) {
      return { ok: false, error: "invalid" };
    }
    const document = writeProfile(profile);
    if (document === undefined) {
      return { ok: false, error: "invalid" };
    }
    const change = storage.writeIf(name, document, version);
    return change === undefined
      ? { ok: false, error: "write-error" }
      : { ok: true, write: change };
  }
  function update(edit: (value: Profile) => boolean, remote = false): ProfileWrite {
    const current = read();
    if (!current.ok) {
      return { ok: false, error: "read-error" };
    }
    const before = copyProfile(current.value);
    if (!edit(current.value)) {
      return { ok: false, error: "invalid" };
    }
    if (!remote) stampProfile(before, current.value, Date.now());
    return write(current.value, current.version);
  }
  function choose(choice: PictureChoice, now: number): ProfileWrite {
    return update((value) => {
      const appearance = stampAppearance(
        value,
        choice,
        now,
        value.app_picture_default === true
      );
      if (appearance === undefined) {
        return false;
      }
      value.picture_kind = appearance.picture_kind;
      value.picture = appearance.picture;
      value.abstract_picture = appearance.abstract_picture;
      value.set_picture = appearance.set_picture;
      value.appearance_changed = appearance.appearance_changed;
      value.app_picture_default = undefined;
      return true;
    });
  }
  return { read, write, update, choose };
}
