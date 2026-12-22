import { native, signal } from "ziran";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import type { Recovery } from "ziran/mesh/recovery";
import type { KeyProvider } from "ziran/mesh/keys";
import type { DocumentWrite } from "ziran/storage/documents";
import type { AccountStore } from "./store";
import { accountSession, beginAccountChange } from "./state";
import { profile, profileStatus, profileWriting } from "../profile/state";
import { readProfile, writeProfile } from "../profile/model";

const sharedNative: (request: string) => string | undefined =
  native("entity.sharedAccount");
export const sharedAccountOwner = signal(""),
  sharedAccountName = signal(""),
  sharedAccountError = signal(false);
let accept: (() => void) | undefined,
  dismiss: (() => void) | undefined,
  retry: (() => void) | undefined;

export function acceptSharedAccount() {
  if (accept !== undefined) {
    accept();
  }
}

export function dismissSharedAccount() {
  if (dismiss !== undefined) {
    dismiss();
  }
}

export function retrySharedAccount() {
  if (retry !== undefined) {
    retry();
  }
}

export interface SharedSnapshot {
  available: boolean;
  pending: boolean;
  initialized: boolean;
  owner: string;
  key: string;
  signed_out: string;
  profile: string;
  result?: { ok: boolean } | null;
}

export interface SharedRequest {
  op: string;
  key?: string;
  owner?: string;
  onlyIfEmpty?: boolean;
  profile?: string;
}

export type SharedTransport = (request: SharedRequest) => SharedSnapshot | undefined;

function browser(request: SharedRequest): SharedSnapshot | undefined {
  const text = sharedNative(JSON.stringify(request));
  if (text === undefined || text.length > 131072) {
    return undefined;
  }
  try {
    const value = JSON.parse(text) as SharedSnapshot;
    return typeof value.available === "boolean" &&
      typeof value.pending === "boolean" &&
      typeof value.initialized === "boolean" &&
      typeof value.key === "string" &&
      typeof value.owner === "string" &&
      typeof value.signed_out === "string" &&
      typeof value.profile === "string"
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

// These are the existing hub's public preferences. Never move private app
// controls, account records, unlock masks or any other owner's local data.
const publicFields = [
  "owner_id",
  "name",
  "intention",
  "picture",
  "picture_kind",
  "abstract_picture",
  "preferred",
  "nodes"
];

function preferences(text: string, owner: string): string | undefined {
  if (!text || text.length > 16384) {
    return undefined;
  }
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.owner_id !== owner
    ) {
      return undefined;
    }
    const result: Record<string, unknown> = {};
    for (let i = 0; i < publicFields.length; i++) {
      const name = publicFields[i];
      if (value[name] !== undefined) {
        result[name] = value[name];
      }
    }
    return JSON.stringify(result);
  } catch {
    return undefined;
  }
}

export function sharedBrowserAccounts(
  accounts: AccountStore,
  keys: KeyProvider,
  transport: SharedTransport = browser
): { frame: () => boolean; due: () => number } {
  // Only a browser page has the shared account hub.
  let hub: boolean | undefined;
  let observed: string | undefined,
    seen = "",
    validToken = "",
    skipped = "",
    next = 0,
    seeded = "";
  let incoming: Recovery | undefined,
    incomingText = "",
    offerToken = "";
  let profileWrite: DocumentWrite | undefined,
    profileOwner = "",
    importedProfile = "",
    sharedProfile = "";
  let sending: SharedRequest | undefined, failed: SharedRequest | undefined;
  let sendingCurrent: (() => boolean) | undefined,
    failedCurrent: (() => boolean) | undefined;
  let localChange: SharedRequest | undefined;
  let pendingProfile = "",
    failedProfile = "",
    profileCurrent: (() => boolean) | undefined;

  function clearOffer() {
    incoming = undefined;
    incomingText = "";
    offerToken = "";
    sharedAccountOwner.value = "";
    sharedAccountName.value = "";
  }
  function send(request: SharedRequest) {
    const response = transport(request);
    if (response === undefined) {
      return false;
    }
    sending = request;
    sendingCurrent = accountSession()?.current;
    failed = undefined;
    failedCurrent = undefined;
    sharedAccountError.value = false;
    return true;
  }
  retry = () => {
    if (failedProfile !== "") {
      failedProfile = "";
      sharedAccountError.value = false;
    }
    if (
      failed !== undefined &&
      failedCurrent !== undefined &&
      failedCurrent() &&
      sending === undefined
    ) {
      send(failed);
    }
  };
  dismiss = () => {
    skipped = offerToken;
    clearOffer();
  };
  function adopt(recovery: Recovery, expectedOwner: string) {
    return beginAccountChange(
      () =>
        accounts.select(recovery.keys, {
          expectedOwner,
          keepProfile: false,
          created: false,
          context: recovery.context
        }),
      (result) => {
        if (result.ok) {
          observed = result.owner;
          importedProfile = "";
          sharedProfile = "";
          seen = "";
          validToken = "";
          failedProfile = "";
          failed = undefined;
          failedCurrent = undefined;
          profileWrite = undefined;
          localChange = undefined;
          sharedAccountError.value = false;
          clearOffer();
        }
      }
    );
  }
  accept = () => {
    const session = accountSession(),
      offered = incoming;
    if (session === undefined || session.store !== accounts || offered === undefined) {
      return;
    }
    const current = transport({ op: "snapshot" });
    if (
      current === undefined ||
      !current.available ||
      current.key !== incomingText ||
      current.owner !== offered.keys.accountId
    ) {
      return;
    }
    adopt(offered, session.owner);
  };

  function frame(): boolean {
    const now = Date.now();
    if (hub === false || (now < next && now >= next - 250)) {
      return false;
    }
    next = now + 250;
    const session = accountSession();
    if (session === undefined || session.store !== accounts) {
      return false;
    }
    if (hub === undefined) {
      hub = transport({ op: "snapshot" }) !== undefined;
      if (!hub) {
        return false;
      }
    }
    const local = accounts.read();
    if (!local.ok || !session.current()) {
      return false;
    }
    const owner = local.keys === undefined ? "" : local.keys.accountId;
    if (owner !== session.owner) {
      return false;
    }
    const temporary = accounts.temporary(owner);
    if (temporary === undefined) {
      return false;
    }
    const user = temporary ? "" : owner;
    let changed = false;
    if (observed === undefined) {
      observed = user;
    } else if (observed !== user) {
      const previous = observed;
      observed = user;
      seen = "";
      validToken = "";
      importedProfile = "";
      sharedProfile = "";
      failed = undefined;
      failedCurrent = undefined;
      failedProfile = "";
      profileWrite = undefined;
      profileCurrent = undefined;
      sharedAccountError.value = false;
      clearOffer();
      localChange = undefined;
      if (user === "" || local.keys === undefined) {
        localChange = { op: "share", key: "", owner: previous };
      } else {
        const key = writeRecovery({ keys: local.keys, context: local.context });
        if (key !== undefined) {
          localChange = { op: "share", key, owner };
        }
      }
      changed = true;
    }
    const snapshot = transport({ op: "snapshot" });
    if (snapshot === undefined || !snapshot.available) {
      return changed;
    }
    const sent = sending;
    if (sent !== undefined) {
      if (
        snapshot.pending ||
        snapshot.result === undefined ||
        snapshot.result === null
      ) {
        return false;
      }
      sending = undefined;
      if (sendingCurrent !== undefined && sendingCurrent()) {
        if (snapshot.result.ok) {
          if (sent.op === "profile") {
            sharedProfile = sent.profile || "";
          }
        } else {
          failed = sent;
          failedCurrent = sendingCurrent;
          sharedAccountError.value = true;
        }
      }
      sendingCurrent = undefined;
      changed = true;
    }
    if (profileWrite !== undefined) {
      if (
        profileCurrent === undefined ||
        !profileCurrent() ||
        owner !== profileOwner ||
        profileWrite.failed() ||
        profileWrite.conflict()
      ) {
        failedProfile = pendingProfile;
        profileWrite = undefined;
        sharedAccountError.value = true;
        return true;
      }
      if (!profileWrite.done()) {
        return changed;
      }
      profileWrite = undefined;
      importedProfile = pendingProfile;
      sharedProfile = pendingProfile;
      return true;
    }
    if (snapshot.pending) {
      return changed;
    }
    if (localChange !== undefined) {
      if (send(localChange)) {
        localChange = undefined;
      }
      return true;
    }
    if (failed !== undefined && failed.op === "share") {
      return changed;
    }
    if (!snapshot.initialized) {
      if (local.keys !== undefined && user !== "" && seeded !== owner) {
        const key = writeRecovery({ keys: local.keys, context: local.context });
        if (key !== undefined && send({ op: "share", key, owner, onlyIfEmpty: true })) {
          seeded = owner;
        }
      }
      return changed;
    }
    const token = snapshot.owner + "\n" + snapshot.key + "\n" + snapshot.signed_out;
    if (!snapshot.key) {
      clearOffer();
      if (user !== "" && snapshot.signed_out === owner && token !== seen) {
        if (
          beginAccountChange(
            () => accounts.signOut(owner),
            (result) => {
              if (result.ok) {
                observed = "";
                importedProfile = "";
                sharedProfile = "";
              }
            }
          )
        ) {
          seen = token;
          return true;
        }
      }
      return changed;
    }
    if (token !== seen) {
      const decoded = readRecovery(snapshot.key, keys);
      if (!decoded.ok || decoded.recovery.keys.accountId !== snapshot.owner) {
        clearOffer();
        seen = token;
        return changed;
      }
      validToken = token;
      incoming = decoded.recovery;
      incomingText = snapshot.key;
      offerToken = token;
      if (user === "") {
        if (adopt(decoded.recovery, owner)) {
          seen = token;
          return true;
        }
      } else if (owner !== snapshot.owner && token !== skipped) {
        sharedAccountOwner.value = snapshot.owner;
        const info = preferences(snapshot.profile, snapshot.owner);
        const name = info === undefined ? undefined : JSON.parse(info).name;
        sharedAccountName.value = typeof name === "string" ? name : "";
      } else {
        clearOffer();
      }
      seen = token;
    }
    if (
      token !== validToken ||
      user === "" ||
      owner !== snapshot.owner ||
      profileStatus.value !== "ok" ||
      profileWriting.value
    ) {
      return changed;
    }
    const incomingPreferences = preferences(snapshot.profile, owner);
    if (
      incomingPreferences !== undefined &&
      incomingPreferences !== importedProfile &&
      incomingPreferences !== failedProfile
    ) {
      const selected = accounts.profile(owner),
        current = selected.read();
      if (!current.ok) {
        return changed;
      }
      const original = writeProfile(current.value);
      if (original === undefined) {
        return changed;
      }
      const merged = JSON.parse(original) as Record<string, unknown>;
      const incomingValue = JSON.parse(incomingPreferences) as Record<string, unknown>;
      for (let i = 0; i < publicFields.length; i++) {
        const key = publicFields[i];
        if (incomingValue[key] !== undefined) {
          merged[key] = incomingValue[key];
        }
      }
      const validated = readProfile(JSON.stringify(merged));
      if (validated === undefined || validated.owner_id !== owner) {
        return changed;
      }
      if (writeProfile(validated) !== original) {
        const saved = selected.write(validated, current.version);
        if (!saved.ok) {
          failedProfile = incomingPreferences;
          sharedAccountError.value = true;
          return true;
        }
        profileWrite = saved.write;
        profileOwner = owner;
        pendingProfile = incomingPreferences;
        profileCurrent = session.current;
      }
      if (profileWrite === undefined) {
        importedProfile = incomingPreferences;
        sharedProfile = incomingPreferences;
      }
      return true;
    }
    if (failedProfile !== "") {
      return changed;
    }
    const text = writeProfile(profile.value),
      publicText = text === undefined ? undefined : preferences(text, owner);
    if (
      publicText !== undefined &&
      publicText !== sharedProfile &&
      failed === undefined
    ) {
      send({ op: "profile", owner, profile: publicText });
      return true;
    }
    return changed;
  }
  return { frame, due: () => (hub === false ? Infinity : next) };
}
