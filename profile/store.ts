import type { DocumentStorage } from "../../../../modules/storage/documents";
import { defaultProfile, readProfile, writeProfile } from "./model";
import type { Profile } from "./model";
import type { PictureChoice } from "../pictures/choice";
import { isHex } from "../../../../modules/bytes/hex";
import { stampAppearance } from "../appearance";

export interface ProfileRead {
  ok: boolean;
  missing: boolean;
  value: Profile;
}

// The host supplies a scope. This store never chooses an account, reads keys
// or copies a guest profile into an account.
export function profileStore(storage: DocumentStorage, owner = "") {
  const valid = owner === "" || isHex(owner, 64),
    name = owner === "" ? "entity.json" : "entity." + owner + ".json";
  function initial(): Profile {
    const value = defaultProfile();
    value.owner_id = owner;
    return value;
  }
  function read(): ProfileRead {
    if (!valid) {
      return { ok: false, missing: false, value: initial() };
    }
    const document = storage.read(name);
    if (!document.ok) {
      return { ok: false, missing: false, value: initial() };
    }
    if (document.missing) {
      return { ok: true, missing: true, value: initial() };
    }
    const value = readProfile(document.text);
    return {
      ok: value !== undefined && value.owner_id === owner,
      missing: false,
      value: value !== undefined && value.owner_id === owner ? value : initial()
    };
  }
  function write(profile: Profile): boolean {
    if (!valid || profile.owner_id !== owner) {
      return false;
    }
    const document = writeProfile(profile);
    return document !== undefined && storage.write(name, document);
  }
  return {
    read,
    write,
    choose: (choice: PictureChoice, now: number) => {
      const current = read();
      if (!current.ok) {
        return undefined;
      }
      const appearance = stampAppearance(current.value, choice, now);
      if (!appearance) {
        return undefined;
      }
      const value = current.value;
      value.picture_kind = appearance.picture_kind;
      value.picture = appearance.picture;
      value.abstract_picture = appearance.abstract_picture;
      value.set_picture = appearance.set_picture;
      value.appearance_changed = appearance.appearance_changed;
      return write(value) ? value : undefined;
    }
  };
}
