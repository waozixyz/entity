import { signal } from "ziran/ui";
import { selectProfile, profile, profileStatus } from "../profile/state";
import type { AccountChange, AccountStore } from "./store";

let store: AccountStore | undefined;
let actionOwner = "",
  generation = 0,
  context = "";
let profileOwner: string | undefined;
const cancellation: (() => void)[] = [];

function invalidate() {
  generation++;
  accountAction.value = "";
  for (let i = 0; i < cancellation.length; i++) {
    cancellation[i]();
  }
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
  accountStatus = signal("ok");
export const accountAction = signal(""),
  keepLocalProfile = signal(false);

function notify() {
  for (let i = 0; i < listeners.length; i++) {
    listeners[i](accountOwner.value, accountStatus.value);
  }
}

export function refreshAccount() {
  if (store === undefined) {
    return;
  }
  const current = store.read();
  const status = current.ok ? "ok" : current.error;
  if (!current.ok) {
    if (accountStatus.value !== status) {
      invalidate();
    }
    accountStatus.value = status;
    profileStatus.value = "read-error";
    notify();
    return;
  }
  const owner = current.keys === undefined ? "" : current.keys.accountId;
  if (
    owner !== accountOwner.value ||
    current.context !== context ||
    accountStatus.value !== "ok"
  ) {
    invalidate();
  }
  context = current.context;
  accountStatus.value = "ok";
  accountOwner.value = owner;
  if (profileOwner !== owner || profileStatus.value === "read-error") {
    selectProfile(owner);
    profileOwner = owner;
  }
  if (profileStatus.value !== "ok") {
    invalidate();
    accountStatus.value = "profile";
  }
  notify();
}

export function acceptAccount(result: AccountChange) {
  accountStatus.value = result.ok ? "ok" : result.error;
  if (!result.ok) {
    return;
  }
  accountAction.value = "";
  refreshAccount();
}

export function requestAccount(action: string) {
  cancelAccount();
  refreshAccount();
  if (store === undefined || accountStatus.value !== "ok") {
    return;
  }
  actionOwner = accountOwner.value;
  accountAction.value = action;
  keepLocalProfile.value = profile.value.name !== "" || profile.value.intention !== "";
}

export function createAccount() {
  if (store !== undefined) {
    acceptAccount(store.create(actionOwner, keepLocalProfile.value));
  }
}

export function signOut() {
  if (store !== undefined) {
    acceptAccount(store.signOut(actionOwner));
  }
}

export function cancelAccount() {
  accountAction.value = "";
  for (let i = 0; i < cancellation.length; i++) {
    cancellation[i]();
  }
}

export function connectAccounts(value: AccountStore) {
  invalidate();
  profileOwner = undefined;
  store = value;
  accountsAvailable.value = true;
  refreshAccount();
}

export function observeAccounts(listener: (owner: string, status: string) => void) {
  listeners.push(listener);
  listener(accountOwner.value, accountStatus.value);
}
