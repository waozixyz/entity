import { signal } from "ziran";
import type { AccountKeys } from "ziran/mesh/keys";
import {
  clearProfile,
  followProfile,
  pollProfile,
  profile,
  profileEditable,
  profileStatus,
  profileWriting,
  selectProfile
} from "../profile/state";
import type { ProfileStore } from "../profile/store";
import { profileSyncStatus, pumpProfileSync } from "../profile/sync";
import type { ProfileSyncScope } from "../profile/sync";
import type { AccountChange, AccountOperation, AccountStore } from "./store";
import { accountTemporary, signedInAccount } from "./temporary";

let syncAccount: { owner: string; keys: AccountKeys; store: ProfileStore } | undefined;

function syncKeys(accounts: AccountStore, owner: string) {
  const cached = syncAccount;
  if (cached !== undefined && cached.owner === owner) {
    return cached;
  }
  const read = accounts.read();
  if (!read.ok || read.keys === undefined || read.keys.accountId !== owner) {
    return undefined;
  }
  const fresh = { owner, keys: read.keys, store: accounts.profile(owner) };
  syncAccount = fresh;
  return fresh;
}

export function syncScope(): ProfileSyncScope | undefined {
  const session = accountSession();
  if (session === undefined) {
    return undefined;
  }
  const value = profile.value;
  if (
    session.owner === "" ||
    profileStatus.value !== "ok" ||
    value.owner_id !== session.owner
  ) {
    return undefined;
  }
  const accounts = session.store;
  if (accounts === undefined) {
    return undefined;
  }
  const selected = syncKeys(accounts, session.owner);
  if (selected === undefined) {
    return undefined;
  }
  return {
    owner: session.owner,
    origin: value.nodes[value.preferred],
    keys: selected.keys,
    store: selected.store,
    value: () => profile.value,
    current: session.current
  };
}

let store: AccountStore | undefined;
let actionOwner = "",
  generation = 0,
  context = "";
let profileOwner: string | undefined;
let nextRefresh = 0;
const refreshInterval = 250;
let temporaryAllowed = false,
  nextTemporary = 0;
let pending:
  { change: AccountOperation; finish?: (result: AccountChange) => void } | undefined;
const cancellation: (() => void)[] = [];

function invalidate() {
  generation++;
  cancelAccount();
}

export function onAccountCancel(listener: () => void) {
  cancellation.push(listener);
}

export function accountSession() {
  const selected = store,
    owner = accountOwner.value,
    version = generation;
  if (selected === undefined || accountStatus.value !== "ok") {
    return undefined;
  }
  return {
    store: selected,
    owner,
    current: () =>
      store === selected && generation === version && accountStatus.value === "ok"
  };
}

const listeners: ((owner: string, status: string) => void)[] = [];
export const accountsAvailable = signal(false);
export const accountOwner = signal(""),
  accountStatus = signal("pending"),
  accountError = signal(""),
  accountWriting = signal(false);
export const accountAction = signal("");

function notify() {
  for (let i = 0; i < listeners.length; i++) {
    listeners[i](accountOwner.value, accountStatus.value);
  }
}

function unreadable(status: string): boolean {
  if (accountStatus.value === status) {
    return false;
  }
  invalidate();
  profileOwner = undefined;
  clearProfile("read-error");
  accountStatus.value = status;
  accountTemporary.value = false;
  signedInAccount.value = "";
  notify();
  return true;
}

export function refreshAccount(): boolean {
  if (store === undefined || accountWriting.value) {
    return false;
  }
  if (!store.ready()) {
    return store.failed() ? unreadable("read") : false;
  }
  const current = store.read();
  if (!current.ok) {
    return unreadable(current.error);
  }
  const owner = current.keys === undefined ? "" : current.keys.accountId;
  const temporary = store.temporary(owner);
  if (temporary === undefined) {
    return unreadable("read");
  }
  const changed =
    owner !== accountOwner.value ||
    current.context !== context ||
    accountStatus.value !== "ok" ||
    temporary !== accountTemporary.value;
  const needsProfile = profileOwner !== owner || profileStatus.value === "read-error";
  if (needsProfile) {
    if (!selectProfile(store.profile(owner))) {
      return unreadable("profile");
    }
    profileOwner = owner;
  }
  if (changed) {
    invalidate();
  }
  context = current.context;
  accountStatus.value = "ok";
  accountOwner.value = owner;
  accountTemporary.value = temporary;
  signedInAccount.value = temporary ? "" : owner;
  profileEditable.value = true;
  if (changed || needsProfile) {
    notify();
  }
  return changed || needsProfile;
}

function pollAccountChange(): boolean {
  const active = pending;
  if (active === undefined) {
    return false;
  }
  const result = active.change.poll();
  if (result === undefined) {
    return false;
  }
  pending = undefined;
  accountWriting.value = false;
  accountError.value = result.ok ? "" : result.error;
  if (result.ok || result.error === "changed") {
    refreshAccount();
  } else {
    profileEditable.value = accountStatus.value === "ok";
  }
  if (result.ok || accountAction.value === "create") {
    cancelAccount();
  }
  if (active.finish !== undefined) {
    active.finish(result);
  }
  return true;
}

export function beginAccountChange(
  start: () => AccountOperation,
  finish?: (result: AccountChange) => void
): boolean {
  if (
    store === undefined ||
    accountStatus.value !== "ok" ||
    accountWriting.value ||
    profileWriting.value
  ) {
    return false;
  }
  accountWriting.value = true;
  accountError.value = "";
  profileEditable.value = false;
  pending = { change: start(), finish };
  pollAccountChange();
  return true;
}

export function pollAccounts(): boolean {
  const changedAccount = pollAccountChange();
  const changedProfile = pollProfile();
  const time = Date.now();
  let refreshed = false;
  // Let writes finish against their selected profile before following a peer.
  if (
    !accountWriting.value &&
    !profileWriting.value &&
    (accountStatus.value === "pending" ||
      time >= nextRefresh ||
      time < nextRefresh - refreshInterval)
  ) {
    nextRefresh = time + refreshInterval;
    refreshed = refreshAccount();
    refreshed = followProfile() || refreshed;
  }
  const created = startTemporaryAccount(time);
  const previousSync = profileSyncStatus.value;
  const synced = pumpProfileSync(syncScope());
  if (synced && !accountWriting.value && !profileWriting.value) {
    followProfile();
  }
  // Report the transition once, so an idle host resumes normal frame timing
  // while the transport advances. Pending polls never request a redraw.
  return (
    refreshed ||
    changedAccount ||
    changedProfile ||
    created ||
    synced ||
    previousSync !== profileSyncStatus.value
  );
}

export function allowTemporaryAccounts(allowed: boolean) {
  temporaryAllowed = allowed;
}

function startTemporaryAccount(time: number): boolean {
  const selected = store;
  if (
    !temporaryAllowed ||
    selected === undefined ||
    accountStatus.value !== "ok" ||
    accountOwner.value !== "" ||
    accountAction.value !== "" ||
    time < nextTemporary
  ) {
    return false;
  }
  if (!beginAccountChange(() => selected.createTemporary(""))) {
    return false;
  }
  nextTemporary = time + 2000;
  return true;
}

export function temporaryStatus(owner: string): { temporary: boolean; join: string } {
  const selected = store;
  if (selected === undefined || owner === "") {
    return { temporary: false, join: "" };
  }
  return {
    temporary: selected.temporary(owner) === true,
    join: selected.join(owner)
  };
}

export function joinedTemporary(owner: string, account: string): boolean {
  const selected = store;
  return selected !== undefined && (owner === "" || selected.joined(owner, account));
}

export function requestAccount(action: string) {
  if (accountWriting.value || profileWriting.value) {
    return;
  }
  cancelAccount();
  refreshAccount();
  if (store === undefined || accountStatus.value !== "ok") {
    return;
  }
  accountError.value = "";
  actionOwner = accountOwner.value;
  accountAction.value = action;
}

export function createAccount() {
  const selected = store;
  if (selected !== undefined && accountAction.value === "create") {
    beginAccountChange(() =>
      actionOwner !== "" && selected.temporary(actionOwner) === true
        ? selected.keep(actionOwner)
        : selected.create(actionOwner, true)
    );
  }
}

export function signOut() {
  const selected = store;
  if (selected !== undefined && accountAction.value === "sign-out") {
    beginAccountChange(() => selected.signOut(actionOwner));
  }
}

export function cancelAccount() {
  if (accountWriting.value) {
    return;
  }
  accountAction.value = "";
  for (let i = 0; i < cancellation.length; i++) {
    cancellation[i]();
  }
}

export function connectAccounts(value: AccountStore) {
  pending = undefined;
  accountWriting.value = false;
  invalidate();
  profileOwner = undefined;
  clearProfile("pending");
  store = value;
  accountOwner.value = "";
  accountTemporary.value = false;
  signedInAccount.value = "";
  accountStatus.value = "pending";
  accountError.value = "";
  nextRefresh = 0;
  accountsAvailable.value = true;
  if (!refreshAccount()) {
    notify();
  }
}

export function observeAccounts(listener: (owner: string, status: string) => void) {
  listeners.push(listener);
  listener(accountOwner.value, accountStatus.value);
}
