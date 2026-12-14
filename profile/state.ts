import { signal } from "ziran";
import type { DocumentWrite } from "ziran/storage/documents";
import { byteLength } from "ziran/text/utf8";
import { defaultProfile, knownLanguage } from "./model";
import type { Profile } from "./model";
import type { ProfileStore, ProfileWrite } from "./store";
import type { PictureChoice } from "../pictures/choice";
import { appDefaultPicture } from "../pictures/defaults";
import { pictureUnlockBit } from "../pictures/unlocks";
import { signedInAccount } from "../account/temporary";
import { profileSyncReady } from "./sync";

let store: ProfileStore | undefined;
let pending:
  | {
      write: DocumentWrite;
      appearance?: Profile;
      resetDraft: boolean;
      retry: (() => ProfileWrite) | undefined;
    }
  | undefined;

export const profile = signal(defaultProfile());
export const profileStatus = signal("pending");
export const profileEditable = signal(false),
  profileWriting = signal(false);
export const draftName = signal(""),
  draftIntention = signal("");

export function profilePicture(app: string): PictureChoice | undefined {
  if (profileStatus.value === "pending" || profileStatus.value === "read-error") {
    return undefined;
  }
  const current = profile.value;
  return current.app_picture_default === true
    ? appDefaultPicture(app, current.owner_id, current, current.pictures)
    : current;
}

function refreshProfile(resetDraft: boolean): boolean {
  const next = store === undefined ? undefined : store.read();
  if (next === undefined || !next.ok) {
    profileStatus.value = "read-error";
    return false;
  }
  profile.value = next.value;
  if (resetDraft) {
    draftName.value = next.value.name;
    draftIntention.value = next.value.intention;
  }
  profileStatus.value = "ok";
  return true;
}

export function clearProfile(status: string) {
  store = undefined;
  pending = undefined;
  profileEditable.value = false;
  profileWriting.value = false;
  profileStatus.value = status;
  profile.value = defaultProfile();
  draftName.value = "";
  draftIntention.value = "";
}

export function followProfile(): boolean {
  if (store === undefined || pending !== undefined || profileStatus.value !== "ok") {
    return false;
  }
  const next = store.read();
  if (!next.ok || JSON.stringify(next.value) === JSON.stringify(profile.value)) {
    return false;
  }
  const previous = profile.value;
  profile.value = next.value;
  if (draftName.value === previous.name) {
    draftName.value = next.value.name;
  }
  if (draftIntention.value === previous.intention) {
    draftIntention.value = next.value.intention;
  }
  return true;
}

export function selectProfile(selected: ProfileStore): boolean {
  store = selected;
  return refreshProfile(true);
}

export function pollProfile(): boolean {
  const change = pending;
  if (change === undefined) {
    return false;
  }
  if (change.write.done()) {
    pending = undefined;
    profileWriting.value = false;
    refreshProfile(change.resetDraft);
    return true;
  }
  if (change.write.conflict()) {
    if (change.retry !== undefined) {
      const next = change.retry();
      if (next.ok) {
        pending = {
          write: next.write,
          appearance: change.appearance,
          resetDraft: change.resetDraft,
          retry: undefined
        };
        return false;
      }
      profileStatus.value = next.error;
    } else if (refreshProfile(false)) {
      profileStatus.value = "write-error";
    }
  } else if (change.write.failed()) {
    profileStatus.value = "write-error";
  } else {
    return false;
  }
  pending = undefined;
  profileWriting.value = false;
  return true;
}

function save(edit: (selected: ProfileStore) => ProfileWrite, resetDraft = false) {
  const selected = store;
  if (selected === undefined || !profileEditable.value || profileWriting.value) {
    return;
  }
  const retry = () => edit(selected);
  const change = retry();
  if (!change.ok) {
    profileStatus.value = change.error;
    return;
  }
  pending = { write: change.write, resetDraft, retry };
  profileWriting.value = true;
  pollProfile();
}

let pictureUseOwner = "",
  pictureUseBit = 0,
  pictureUseRetry = 0;

export function recordPictureAppUse(app: string): boolean {
  const current = profile.value;
  const bit = pictureUnlockBit(app);
  if (
    bit === 0 ||
    current.owner_id === "" ||
    current.owner_id !== signedInAccount.value ||
    (current.picture_unlocks & bit) !== 0 ||
    !profileEditable.value ||
    profileWriting.value
  ) {
    return false;
  }
  const now = Date.now();
  if (
    current.owner_id === pictureUseOwner &&
    bit === pictureUseBit &&
    now < pictureUseRetry &&
    now >= pictureUseRetry - 2000
  ) {
    return false;
  }
  pictureUseOwner = current.owner_id;
  pictureUseBit = bit;
  pictureUseRetry = now + 2000;
  save((selected) =>
    selected.update((value) => {
      value.picture_unlocks |= bit;
      return true;
    })
  );
  return true;
}

export function choosePicture(choice: PictureChoice) {
  const now = Date.now();
  save((selected) => selected.choose(choice, now));
}

export function editNodes(edit: (value: Profile) => boolean) {
  save((selected) => {
    const change = selected.update(edit);
    return !change.ok && change.error === "invalid"
      ? { ok: false, error: "write-error" }
      : change;
  });
}

export function saveIdentity() {
  if (!profileEditable.value || profileWriting.value) {
    return;
  }
  const name = draftName.value,
    intention = draftIntention.value;
  if (
    byteLength(name) > 63 ||
    byteLength(intention) > 127 ||
    name.indexOf("\u0000") >= 0 ||
    intention.indexOf("\u0000") >= 0
  ) {
    profileStatus.value = "invalid";
    return;
  }
  const nameChanged = name !== profile.value.name,
    intentionChanged = intention !== profile.value.intention;
  save(
    (selected) =>
      selected.update((value) => {
        if (nameChanged) {
          value.name = name;
        }
        if (intentionChanged) {
          value.intention = intention;
        }
        return true;
      }),
    true
  );
}

export function profileLanguageReady(): boolean {
  const value = profile.value;
  return (
    (profileStatus.value === "ok" || profileStatus.value === "write-error") &&
    profileSyncReady(value.owner_id, value.nodes[value.preferred])
  );
}

export function profileLanguage(): string {
  return profileLanguageReady() ? profile.value.language : "";
}

export function chooseProfileLanguage(code: string) {
  if (code !== "" && !knownLanguage(code)) {
    return;
  }
  save((selected) =>
    selected.update((value) => {
      value.language = code;
      return true;
    })
  );
}

// Only appearance controls and the palette see the proposed style. The
// persisted profile remains authoritative for sync and for failed writes.
export function displayedAppearance(): Profile {
  return pending?.appearance ?? profile.value;
}

// Edit only the requested preference against the latest stored profile, including
// on a write retry. Device accessibility settings still take precedence.
export function chooseProfileStyle(key: string, setting: number) {
  let proposed: Profile | undefined;
  save((selected) =>
    selected.update((value) => {
      if (key === "mode") {
        value.theme = setting;
      } else if (key === "accent") {
        value.accent = setting;
      } else if (key === "scale") {
        value.text_scale = setting;
      } else if (key === "contrast" || key === "motion") {
        const flag = key === "contrast" ? 1 : 2;
        value.theme_flags = setting
          ? value.theme_flags | flag
          : value.theme_flags & ~flag;
      } else if (key === "reset") {
        value.theme = 0;
        value.accent = 0;
        value.text_scale = 100;
        value.theme_flags = 0;
      } else {
        return false;
      }
      proposed = value;
      return true;
    })
  );
  if (pending !== undefined && proposed !== undefined) {
    pending.appearance = proposed;
  }
}

let migrating = "";

export function migrateProfileLanguage(code: string): string {
  if (code === "" || !knownLanguage(code)) {
    return "kept";
  }
  if (!profileLanguageReady()) {
    return "pending";
  }
  if (migrating !== "") {
    if (profileWriting.value) {
      return "pending";
    }
    const wanted = migrating;
    migrating = "";
    if (profile.value.language === wanted) {
      return "ok";
    }
    return profile.value.language !== "" ? "kept" : "failed";
  }
  if (profile.value.language !== "") {
    return "kept";
  }
  if (profileWriting.value || !profileEditable.value) {
    return "pending";
  }
  migrating = code;
  save((selected) =>
    selected.update((value) => {
      if (value.language === "") {
        value.language = code;
        if (value.language_changed === 0) {
          value.language_changed = 1;
        }
      }
      return true;
    })
  );
  if (!profileWriting.value) {
    const wanted = migrating;
    migrating = "";
    return profile.value.language === wanted
      ? "ok"
      : profile.value.language !== ""
        ? "kept"
        : "failed";
  }
  return "pending";
}
