import { signal } from "ziran";
import {
  clearProfile,
  pollProfile,
  profile,
  profileEditable,
  profileStatus,
  profileWriting,
  selectProfile
} from "../profile/state";
import type { AccountChange, AccountOperation, AccountStore } from "./store";

let store: AccountStore | undefined;
let actionOwner = "",
  generation = 0,
  context = "";
let profileOwner: string | undefined;
let nextRefresh = 0;
const refreshInterval = 250;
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
export const accountAction = signal(""),
  keepLocalProfile = signal(false);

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
  const changed =
    owner !== accountOwner.value ||
    current.context !== context ||
    accountStatus.value !== "ok";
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
  if (result.ok) {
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
  }
  return refreshed || changedAccount || changedProfile;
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
  keepLocalProfile.value = profile.value.name !== "" || profile.value.intention !== "";
}

export function createAccount() {
  const selected = store;
  if (selected !== undefined && accountAction.value === "create") {
    beginAccountChange(() => selected.create(actionOwner, keepLocalProfile.value));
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
