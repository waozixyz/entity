import { native, signal } from "ziran";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import type { Recovery } from "ziran/mesh/recovery";
import type { KeyProvider } from "ziran/mesh/keys";
import type { DocumentWrite } from "ziran/storage/documents";
import type { AccountStore } from "./store";
import { accountSession, beginAccountChange } from "./state";
import { profile, profileStatus, profileWriting } from "../profile/state";
import { defaultNode, readProfile, writeProfile } from "../profile/model";
import { offerKey } from "./server";

const sharedNative: (request: string) => string | undefined =
  native("entity.sharedAccount");
export const sharedAccountExplicit = signal(false),
  sharedAccountOwner = signal(""),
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
  /** The hub can drop an account without signing it out anywhere. */
  withdraws?: boolean;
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
    // The hub refuses a profile without its version.
    const result: Record<string, unknown> = { version: 1 };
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

/** The server the shared account last used, or "" when the hub has no profile. */
function sharedNode(text: string, owner: string): string {
  const info = preferences(text, owner);
  const value = info === undefined ? undefined : JSON.parse(info);
  const node =
    value !== undefined && Array.isArray(value.nodes)
      ? value.nodes[typeof value.preferred === "number" ? value.preferred : 0]
      : undefined;
  return typeof node === "string" ? node : "";
}

export function sharedBrowserAccounts(
  accounts: AccountStore,
  keys: KeyProvider,
  transport: SharedTransport = browser,
  clock: () => number = Date.now,
  mode: "automatic" | "explicit" = "automatic"
): { frame: () => boolean; due: () => number } {
  const explicit = mode === "explicit";
  sharedAccountExplicit.value = explicit;
  sharedAccountOwner.value = "";
  sharedAccountName.value = "";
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
    offerToken = "",
    offerProfile = "";
  let profileWrite: DocumentWrite | undefined,
    profileOwner = "",
    importedProfile = "",
    sharedProfile = "";
  let sending: SharedRequest | undefined, failed: SharedRequest | undefined;
  let sendingCurrent: (() => boolean) | undefined,
    failedCurrent: (() => boolean) | undefined;
  let localChange: SharedRequest | undefined;
  let offerCleared = false,
    withdrawn = false;
  let pendingProfile = "",
    failedProfile = "",
    profileCurrent: (() => boolean) | undefined;

  function clearOffer() {
    offerCleared = offerCleared || sharedAccountOwner.value !== "";
    incoming = undefined;
    incomingText = "";
    offerToken = "";
    offerProfile = "";
    sharedAccountOwner.value = "";
    sharedAccountName.value = "";
  }
  /** Only an account that syncs with the Waozi server takes part. The key of an
   * account on another server never reaches the hub, nor does its number. */
  function takesPart(owner: string): boolean {
    const saved = accounts.profile(owner).read();
    return (
      saved.ok &&
      !saved.missing &&
      saved.value.nodes[saved.value.preferred] === defaultNode
    );
  }
  /** An account on another server that an older version has handed over. */
  function handedOver(snapshot: SharedSnapshot, local: Recovery["keys"]): boolean {
    if (snapshot.withdraws !== true || snapshot.owner !== local.accountId) {
      return false;
    }
    const saved = accounts.profile(local.accountId).read();
    const node = saved.ok ? saved.value.nodes[saved.value.preferred] : undefined;
    if (!saved.ok || saved.missing || node === undefined || node === defaultNode) {
      return false;
    }
    // Only a key that is safe in this app's own store may leave the hub.
    const held = readRecovery(snapshot.key, keys);
    return held.ok && held.recovery.keys.privateKey === local.privateKey;
  }
  function send(request: SharedRequest) {
    if (
      request.op !== "withdraw" &&
      request.key !== "" &&
      !takesPart(request.owner ?? "")
    ) {
      return false;
    }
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
        if (!explicit || !result.ok) return;
        // The hub supplied this selection. Record it at commit so a sibling
        // change or a local sign-out before the next poll cannot be lost.
        observed = recovery.keys.accountId;
        seeded = observed;
        localChange = undefined;
      }
    );
  }
  function invalidateOffer(): boolean {
    if (!explicit || incoming === undefined) return false;
    clearOffer();
    seen = "";
    return true;
  }
  function eligible(snapshot: SharedSnapshot): boolean {
    return snapshot.available && snapshot.initialized && !snapshot.pending &&
      snapshot.signed_out === "" && snapshot.key !== "" &&
      sharedNode(snapshot.profile, snapshot.owner) === defaultNode;
  }
  accept = () => {
    const session = accountSession(),
      offered = incoming;
    if (session === undefined || session.store !== accounts || offered === undefined) {
      return;
    }
    const current = transport({ op: "snapshot" });
    if (explicit) {
      // The page may still show the previous frame. Never replace a selection,
      // including a temporary or locked one, or accept a changed hub offer.
      const local = accounts.read();
      if (
        current === undefined || !eligible(current) ||
        current.owner !== offered.keys.accountId || current.key !== incomingText ||
        current.profile !== offerProfile || !session.current() || session.owner !== "" ||
        !local.ok || local.keys !== undefined || local.locked !== ""
      ) {
        invalidateOffer();
        return;
      }
      if (adopt(offered, "")) clearOffer();
      return;
    }
    if (
      current === undefined ||
      !current.available ||
      current.key !== incomingText ||
      current.owner !== offered.keys.accountId
    ) {
      return;
    }
    // The person sees which server the account uses before it is asked anything.
    offerKey(offered, sharedNode(current.profile, current.owner));
  };

  function frame(): boolean {
    const now = clock();
    if (hub === false || (now < next && now >= next - 250)) {
      return false;
    }
    next = now + 250;
    const session = accountSession();
    if (session === undefined || session.store !== accounts) {
      return invalidateOffer();
    }
    if (hub === undefined) {
      hub = transport({ op: "snapshot" }) !== undefined;
      if (!hub) {
        return false;
      }
    }
    const local = accounts.read();
    if (!local.ok || !session.current() || (explicit && local.locked !== "")) {
      return invalidateOffer();
    }
    const owner = local.keys === undefined ? "" : local.keys.accountId;
    if (owner !== session.owner) {
      return invalidateOffer();
    }
    const temporary = accounts.temporary(owner);
    if (temporary === undefined) {
      return false;
    }
    const user = temporary ? "" : owner;
    if (owner !== "") invalidateOffer();
    let changed = offerCleared;
    offerCleared = false;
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
    const preview = explicit && owner === "";
    const canOffer = !preview || (snapshot !== undefined && eligible(snapshot));
    if (!canOffer) {
      changed = invalidateOffer() || changed;
      if (snapshot !== undefined && !snapshot.pending && !snapshot.key) skipped = "";
    }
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
        } else if (sent.op !== "withdraw") {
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
    const change = localChange;
    if (change !== undefined) {
      // A sign-out concerns the hub only while it still holds that account.
      const settled =
        change.key === ""
          ? snapshot.owner !== change.owner
          : snapshot.key === change.key;
      if (settled) {
        localChange = undefined;
      } else if (send(change)) {
        localChange = undefined;
        return true;
      }
    }
    if (
      !withdrawn &&
      user !== "" &&
      snapshot.key !== "" &&
      local.keys !== undefined &&
      handedOver(snapshot, local.keys)
    ) {
      // Once per start: an older app may put it back.
      withdrawn = true;
      if (send({ op: "withdraw", key: snapshot.key, owner })) {
        return true;
      }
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
    const node = sharedNode(snapshot.profile, snapshot.owner);
    const token =
      snapshot.owner + "\n" + snapshot.key + "\n" + snapshot.signed_out + "\n" + node;
    if (!snapshot.key) {
      clearOffer();
      if (
        user !== "" &&
        snapshot.signed_out === owner &&
        token !== seen &&
        takesPart(owner)
      ) {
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
    if (!canOffer) return changed;
    if (token !== seen || (explicit && incoming !== undefined && offerProfile !== snapshot.profile)) {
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
      if (!explicit && user === "" && node === defaultNode && token !== skipped) {
        // An account on the Waozi server signs in on all Waozi sites by itself. Any
        // other server is shown first.
        clearOffer();
        if (adopt(decoded.recovery, owner)) {
          seen = token;
          return true;
        }
        return changed;
      }
      if ((!explicit || owner === "") && owner !== snapshot.owner && token !== skipped) {
        offerProfile = snapshot.profile;
        sharedAccountOwner.value = snapshot.owner;
        const info = preferences(snapshot.profile, snapshot.owner);
        const name = info === undefined ? undefined : JSON.parse(info).name;
        sharedAccountName.value = typeof name === "string" ? name : "";
        // Nothing else redraws the page for the offer.
        changed = true;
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
      profileWriting.value ||
      !takesPart(owner)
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
