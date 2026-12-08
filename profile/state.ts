import { signal } from "ziran/ui";
import { documents } from "../../../../modules/storage/documents";
import { byteLength } from "../../../../modules/text/utf8";
import { profileStore } from "./store";
import type { PictureChoice } from "../pictures/choice";

let store = profileStore(documents("entity"));
const initial = store.read();
export const profile = signal(initial.value);
export const profileStatus = signal(initial.ok ? "ok" : "read-error");
export const draftName = signal(initial.value.name),
  draftIntention = signal(initial.value.intention);

export function refreshProfile() {
  const next = store.read();
  profileStatus.value = next.ok ? "ok" : "read-error";
  if (!next.ok) {
    return;
  }
  profile.value = next.value;
  draftName.value = next.value.name;
  draftIntention.value = next.value.intention;
}

export function choosePicture(choice: PictureChoice) {
  const next = store.choose(choice, Date.now());
  profileStatus.value = next ? "ok" : "write-error";
  if (next) {
    profile.value = next;
  }
}

export function saveIdentity() {
  if (byteLength(draftName.value) > 63 || byteLength(draftIntention.value) > 127) {
    profileStatus.value = "invalid";
    return;
  }
  const current = store.read();
  if (!current.ok) {
    profileStatus.value = "read-error";
    return;
  }
  current.value.name = draftName.value;
  current.value.intention = draftIntention.value;
  if (!store.write(current.value)) {
    profileStatus.value = "write-error";
    return;
  }
  profile.value = current.value;
  profileStatus.value = "ok";
}

export function selectProfile(owner: string) {
  store = profileStore(documents("entity"), owner);
  refreshProfile();
}
