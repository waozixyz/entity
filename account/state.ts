import { signal } from "ziran";
import type { AccountKeys } from "ziran/mesh/keys";
import {
  clearProfile,
  followProfile,
  pollProfile,
  profile,
  profileEditable,
  profileStatus,
  profileUnread,
  profileWriting,
  selectProfile
} from "../profile/state";
import type { ProfileStore } from "../profile/store";
import { profileSyncDue, profileSyncStatus, pumpProfileSync } from "../profile/sync";
import type { ProfileSyncScope } from "../profile/sync";
import type { AccountChange, AccountOperation, AccountStore } from "./store";
import {
  accountLocal,
  accountTemporary,
  dewAccount,
  hostAccount,
  signedInAccount
} from "./temporary";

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

// While an account is being deleted nothing may log in with its key: a login
// would start the account again on the server.
let pausedOwner = "";

export function pauseSync(owner: string) {
  pausedOwner = owner;
}

export function syncScope(): ProfileSyncScope | undefined {
  const session = accountSession();
  if (
    session === undefined ||
    accountLocked.value ||
    accountLocal.value ||
    (hiddenGuest() && !guestConnected) ||
    (pausedOwner !== "" && session.owner === pausedOwner)
  ) {
    syncAccount = undefined;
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
let generation = 0,
  context = "";
let profileOwner: string | undefined;
let nextRefresh = 0;
const refreshInterval = 250;
let seen: string | undefined;
let seenChanges: number | undefined;
// A Dew guest is made without a server and connects when the person opens Dew.
let guestDew = false,
  guestConnected = false;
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

let hostStore: { base: AccountStore; guest: string; store: AccountStore } | undefined;

/** The selected account is a guest that only carries Dew in this app. */
function hiddenGuest(): boolean {
  return guestDew && accountTemporary.value;
}

/** The session as host apps see it: a Dew guest is no account of theirs. */
export function hostSession() {
  const session = accountSession();
  if (session === undefined || !hiddenGuest()) {
    return session;
  }
  const base = session.store,
    guest = session.owner;
  if (hostStore === undefined || hostStore.base !== base || hostStore.guest !== guest) {
    hostStore = {
      base,
      guest,
      // The guest's profile is the one that is shown and edited without an account.
      store: { ...base, profile: (owner) => base.profile(owner === "" ? guest : owner) }
    };
  }
  return { ...session, owner: "", store: hostStore.store };
}

function publishAccounts(owner: string) {
  const temporary = accountTemporary.value;
  signedInAccount.value = temporary ? "" : owner;
  hostAccount.value = hiddenGuest() ? "" : owner;
  dewAccount.value =
    !temporary || (guestDew && !accountLocal.value) ? owner : "";
}

const listeners: ((owner: string, status: string) => void)[] = [];
const hostListeners: ((owner: string, status: string) => void)[] = [];
export const accountsAvailable = signal(false);
export const accountOwner = signal(""),
  accountStatus = signal("pending"),
  accountError = signal(""),
  accountWriting = signal(false);
export const accountAction = signal("");
/** A PIN-protected identity is selected but not unlocked in this process. */
export const accountLocked = signal(false);

function notify() {
  for (let i = 0; i < listeners.length; i++) {
    listeners[i](accountOwner.value, accountStatus.value);
  }
  for (let i = 0; i < hostListeners.length; i++) {
    hostListeners[i](hostAccount.value, accountStatus.value);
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
  accountLocal.value = false;
  signedInAccount.value = "";
  dewAccount.value = "";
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
  const owner = current.keys === undefined ? current.locked : current.keys.accountId;
  const locked = current.keys === undefined && current.locked !== "";
  const temporary = store.temporary(owner);
  if (temporary === undefined) {
    return unreadable("read");
  }
  const local = owner !== "" && store.local(owner);
  const changed =
    owner !== accountOwner.value ||
    local !== accountLocal.value ||
    current.context !== context ||
    accountStatus.value !== "ok" ||
    temporary !== accountTemporary.value ||
    locked !== accountLocked.value;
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
  accountLocked.value = locked;
  accountStatus.value = "ok";
  accountOwner.value = owner;
  accountTemporary.value = temporary;
  accountLocal.value = local;
  publishAccounts(owner);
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

// Another process can change the account or its profile. Read them only when
// their files changed, or when the last read is not a settled answer.
function followAccount(): boolean {
  // Counted before the reads, so a change during them is followed again.
  seenChanges = store?.changes();
  const version = store?.version(accountOwner.value);
  if (
    version !== undefined &&
    version === seen &&
    accountStatus.value === "ok" &&
    !accountLocked.value &&
    !profileUnread()
  ) {
    return false;
  }
  seen = version;
  const refreshed = refreshAccount();
  return followProfile() || refreshed;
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
    refreshed = followAccount();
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

/**
 * When pollAccounts() has work again, in Date.now() milliseconds. 0 asks for
 * the next frame and Infinity waits for a changed document or an action.
 */
export function accountsDue(): number {
  if (
    accountStatus.value === "pending" ||
    accountWriting.value ||
    profileWriting.value
  ) {
    return 0;
  }
  const changes = store?.changes();
  const followed =
    changes !== undefined &&
    changes === seenChanges &&
    accountStatus.value === "ok" &&
    !accountLocked.value &&
    !profileUnread();
  const temporary =
    temporaryAllowed && accountStatus.value === "ok" && accountOwner.value === "";
  return Math.min(
    followed ? Infinity : nextRefresh,
    temporary ? nextTemporary : Infinity,
    profileSyncDue()
  );
}

export function temporaryAccountsAllowed(): boolean {
  return temporaryAllowed;
}

export function allowTemporaryAccounts(allowed: boolean) {
  temporaryAllowed = allowed;
}

/**
 * Lets this app use Dew without an account: a guest is made on the device and
 * holds only Dew. The host keeps seeing no account, so its records stay local.
 */
export function allowGuestDew(allowed: boolean) {
  if (guestDew === allowed) {
    return;
  }
  guestDew = allowed;
  temporaryAllowed = allowed;
  if (accountStatus.value === "ok") {
    publishAccounts(accountOwner.value);
  }
}

export function guestDewAllowed(): boolean {
  return guestDew;
}

/** The person opened something that shows or spends Dew. */
export function openGuestDew() {
  guestConnected = true;
}

export function guestDewOpened(): boolean {
  return hiddenGuest() && guestConnected;
}

/** Called before a guest pays, so that its key survives a later sign-in. */
export function carryGuestDew(owner: string): boolean {
  return (
    !accountTemporary.value ||
    owner !== accountOwner.value ||
    (store !== undefined && store.carryDew(owner))
  );
}

let guestNote: () => string = () => "";

/** What a guest that carries Dew has to know before it signs in elsewhere. */
export function explainGuestDew(note: () => string) {
  guestNote = note;
}

export function guestDewNote(): string {
  return hiddenGuest() && store !== undefined && store.carriesDew(accountOwner.value)
    ? guestNote()
    : "";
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
  return selected.standing(owner);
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
  accountAction.value = action;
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
  accountLocked.value = false;
  accountOwner.value = "";
  accountTemporary.value = false;
  accountLocal.value = false;
  signedInAccount.value = "";
  hostAccount.value = "";
  dewAccount.value = "";
  accountStatus.value = "pending";
  accountError.value = "";
  nextRefresh = 0;
  seen = undefined;
  accountsAvailable.value = true;
  if (!refreshAccount()) {
    notify();
  }
}

export function observeAccounts(listener: (owner: string, status: string) => void) {
  listeners.push(listener);
  listener(accountOwner.value, accountStatus.value);
}

export function observeHostAccounts(
  listener: (owner: string, status: string) => void
) {
  hostListeners.push(listener);
  listener(hostAccount.value, accountStatus.value);
}
