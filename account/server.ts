import { parseJson, signal } from "ziran";
import type { Resource } from "ziran";
import { isHex } from "ziran/bytes/hex";
import { isObject } from "ziran/json/json";
import type { Picker, Result as FileResult } from "ziran/files/text";
import { startDeletion } from "ziran/mesh/account";
import { normalizeTwoFactorCode, twoFactorRejection } from "ziran/mesh/auth";
import { createKeys } from "ziran/mesh/keys";
import type { KeyProvider } from "ziran/mesh/keys";
import { startLogin } from "ziran/mesh/login";
import type { BoundSession, Transport } from "ziran/mesh/login";
import { nodeOrigin } from "ziran/mesh/origin";
import {
  passwordName,
  passwordText,
  startLogout,
  startNodeCapabilities,
  startPasswordChange,
  startPasswordEnroll,
  startPasswordVerify
} from "ziran/mesh/password";
import type { PasswordDerivation } from "ziran/mesh/password";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import type { Recovery } from "ziran/mesh/recovery";
import type { ClientId } from "ziran/mesh/client-id";
import type { DocumentStorage } from "ziran/storage/documents";
import { chooseNode } from "../profile/model";
import { editNodes, profile } from "../profile/state";
import type { BackupOperation, Derivation } from "./encrypted/backup-operation";
import { startOnlineBackupOpen } from "./encrypted/backup-online";
import { keyFileKind, keyFileNeedsPassword, openKeyFile } from "./key-file";
import type { PairingOperation, PairingOptions, PairingSnapshot } from "./pairing/api";
import type { LanPairingOperation, LanPairingOptions, LanPairingSnapshot } from "./pairing/lan";
import type { LinkCode } from "./pairing/protocol";
import { accountUsername, forgetKnownAccount, rememberAccount, signedInNotice } from "./known";
import { validPin } from "./pin";
import {
  accountAction,
  accountLocked,
  accountOwner,
  accountSession,
  beginAccountChange,
  cancelAccount,
  onAccountCancel,
  pauseSync,
  refreshAccount,
  requestAccount,
  temporaryAccountsAllowed
} from "./state";
import { accountLogin, deletedAccount, keepReply } from "./deleted";
import { accountTemporary } from "./temporary";
import type { AccountChange, AccountOperation } from "./store";
import type { KeyVault } from "./retained";

// Account management for one selected identity on one server: create or
// connect, password sign-in that still needs the account's key, change
// password, key import and export, and sign-out that keeps the key on this
// device. A password grant alone never selects a key or starts sync.

export interface ServerServices {
  keyReminderOnCreationOnly?: boolean;
  storage: DocumentStorage;
  transport: Transport;
  derivation: PasswordDerivation;
  /** Argon2id and PBKDF2 for released encrypted key files. */
  fileDerivation: Derivation;
  keys: KeyProvider;
  random: () => string;
  client: () => ClientId;
  /** The live session shared with profile sync. */
  session: { value?: BoundSession };
  now: () => number;
  files: {
    openText: (picker: Picker, maxBytes: number) => FileResult;
    saveText: (picker: Picker, name: string, text: string) => FileResult;
    poll: (id: number) => FileResult;
    cancel: (id: number) => FileResult;
  };
  /** The download of a browser that has no file picker; false elsewhere. */
  download?: (name: string, text: string) => boolean;
  /** The device key; asked for when PIN or sign-out screens open. */
  vault?: KeyVault;
}

/** A camera that reads pairing codes. Only a host that ships a camera
 * service supplies one; without it pairing takes a pasted code. */
export interface ScanStatus {
  state: string;
  reason: string;
  frame: number;
  preview: Resource | undefined;
  luma: { __ziranImage: number } | undefined;
}
export interface PairingScanner {
  open: () => ScanStatus;
  poll: () => ScanStatus;
  close: () => void;
  settings: () => ScanStatus;
  /** The text of the QR codes in a frame, one per line, or "" for none. */
  decode: (luma: { __ziranImage: number }) => string;
}

interface Grant {
  origin: string;
  accountId: string;
  alias: string;
  grant: string;
  expiresAt: number;
  clientId: string;
}

interface Enrollment {
  origin: string;
  accountId: string;
  username: string;
  salt: string;
  operationId: string;
  /** Only for an identity created by this enrollment. */
  recovery?: Recovery;
}

interface Operation {
  poll: () => unknown;
  cancel: () => unknown;
}

type Result = { state: string; error?: string; [key: string]: unknown };

export const serverAvailable = signal(false);
/** True while signed in until a key file was saved or imported on this
 * device: a new device needs that file even with a server password. */
export const keyReminder = signal(false);
/** Toast visibility is independent of the backup requirement for PIN limits. */
export const keyReminderOpen = signal(false);
/** Hosts opt into each transport independently. Registration does no I/O. */
export interface DirectPairingProtocol {
  start: (options: LanPairingOptions) => LanPairingOperation;
  parse: (text: string) => { sends: boolean } | undefined;
}

let directProtocol: DirectPairingProtocol | undefined;
export const directPairingOffered = signal(false);
export const pairDirect = signal(false);

export function offerDirectPairing(value: DirectPairingProtocol) {
  directProtocol = value;
  directPairingOffered.value = true;
}

export interface PairingProtocol {
  start: (options: PairingOptions, transport: Transport) => PairingOperation;
  bound: (origin: string, transport: Transport) => Transport | undefined;
  parse: (text: string) => LinkCode | undefined;
}

let protocol: PairingProtocol | undefined;
export const pairingOffered = signal(false);

export function offerPairing(value: PairingProtocol) {
  protocol = value;
  pairingOffered.value = true;
}
/** "", sign-in, sign-up, restore, need-key, key-password, import, key-check
 * (whether a downloaded key file is there), two-factor, change-password, sign-out, PIN screens, pair-show (this device sends its
 * account) or pair-scan (this device receives one). */
export const serverScreen = signal(""),
  serverBusy = signal(false),
  serverError = signal(""),
  serverNotice = signal("");
export const originText = signal(""),
  nameText = signal(""),
  passwordInput = signal(""),
  newPasswordInput = signal(""),
  codeInput = signal(""),
  keyPasswordInput = signal(""),
  keyFileName = signal(""),
  importedId = signal(""),
  /** The key page asks which server the account syncs with. */
  importServer = signal(false),
  usernameLocked = signal(false),
  enrolledHere = signal(false),
  /** The account arrived by pairing and nothing has proved its password
   * status: the screen offers no password action until something does. */
  pairedUnknown = signal(false),
  /** The sign-up screen sets a password for the identity already here. */
  settingPassword = signal(false),
  exporting = signal(false),
  /** The one password field shown in clear text; cleared on every screen. */
  revealedField = signal("");
/** The device PIN: inputs, whether this device can hold one, and its state. */
export const pinInput = signal(""),
  pinNewInput = signal(""),
  pinConfirmInput = signal(""),
  pinAvailable = signal(false),
  pinEnabled = signal(false),
  pinFailures = signal(0),
  pinLimit = signal(0),
  pinLimitInput = signal(0);
/** Local device pairing: the code to show, the six digits both screens
 * compare, the exchange state, the pasted code and the camera preview. */
export const pairCode = signal(""),
  pairComparison = signal(""),
  pairState = signal(""),
  pairInput = signal(""),
  // The unknown server a code names, shown before anything is sent there.
  pairServer = signal(""),
  // Whether the page asks before it ends a pairing.
  pairLeaving = signal(false),
  pairCamera = signal(""),
  pairCameraReason = signal("");
export const pairPreview = signal<Resource | undefined>(undefined);

const enrollmentFile = "account-enrollment.json";
const operationLimit = 600;
const passwordStatusRetry = 30000;
const passwordStatusAttempts = 10;
let services: ServerServices | undefined;
let operation: Operation | undefined,
  step = "";
let grant: Grant | undefined,
  enrollment: Enrollment | undefined;
let changing: { origin: string; operationId: string; newSalt: string } | undefined;
let keyText = "",
  opened: Recovery | undefined,
  importFor = "",
  // A server copy made by Entity 2.2.0 or earlier: its node and typed name.
  restoreOrigin = "",
  restoreName = "",
  // The account whose key was opened from a file the person holds.
  fileKeyOwner = "",
  fileId = 0,
  fileMode = "";
// The account being deleted. Its sync stays paused until the deletion failed or
// its key left this device; `gone` says that the server no longer has it.
let deleting: { owner: string; origin: string; gone: boolean } | undefined,
  // Reads why the server refused the deletion.
  deleteReason: () => string = () => "";
let session = accountSession();
let retry = "";
// Revocation outlives the dialog and never touches the selection.
let revoking: Operation | undefined,
  revokeSteps = 0;
let pendingWrite: { write: () => boolean } | undefined;
// PIN writes are polled here, outside account changes, so a resumed sign-in
// or export keeps its state.
let pinOperation: { change: AccountOperation; done: () => void } | undefined;
// What continues after a successful PIN entry: "", "grant", "export" or "pin-change".
let afterUnlock = "",
  exportPicker: Picker | undefined;
let signInSubmitted: (() => void) | undefined;
// One pairing exchange at a time; a cancelled one keeps closing its mailbox.
// A terminal LAN exchange may still need to flush its last reply and close
// the listener. A new attempt must not displace an earlier one during cleanup.
const draining: PairingOperation[] = [];
function drainDirect(active: PairingOperation, snapshot: PairingSnapshot) {
  if ((snapshot as LanPairingSnapshot).open) draining.push(active);
}

let scanner: PairingScanner | undefined;
let pairing: PairingOperation | undefined,
  pairingClosing: PairingOperation | undefined,
  closingSteps = 0,
  paired: Recovery | undefined,
  pairedNode = "",
  pairRefused = false,
  scanFrame = 0,
  scanCount = 0;

function clearSecrets() {
  revealedField.value = "";
  pinInput.value = "";
  pinNewInput.value = "";
  pinConfirmInput.value = "";
  passwordInput.value = "";
  newPasswordInput.value = "";
  codeInput.value = "";
  keyPasswordInput.value = "";
  keyText = "";
  opened = undefined;
  restoreOrigin = "";
  restoreName = "";
  fileKeyOwner = "";
}

function stopPairing() {
  const active = pairing;
  pairing = undefined;
  paired = undefined;
  pairRefused = false;
  if (active !== undefined) {
    if (pairDirect.value) {
      (active as LanPairingOperation).dispose();
    } else if (active.cancel().state === "cancelled") {
      pairingClosing = active;
      closingSteps = 0;
    }
  }
  stopScan();
  pairDirect.value = false;
  pairLeaving.value = false;
  pairCode.value = "";
  pairComparison.value = "";
  pairState.value = "";
  pairInput.value = "";
  pairServer.value = "";
}

function stopScan() {
  if (pairCamera.value !== "" && scanner !== undefined) {
    scanner.close();
  }
  pairCamera.value = "";
  pairCameraReason.value = "";
  pairPreview.value = undefined;
  scanFrame = 0;
  scanCount = 0;
}

function stopOperation() {
  stopPairing();
  if (operation !== undefined) {
    operation.cancel();
  }
  operation = undefined;
  step = "";
  if (fileId && services !== undefined) {
    services.files.cancel(fileId);
  }
  fileId = 0;
  fileMode = "";
  exporting.value = false;
}

function reset() {
  clearCreationReminder();
  if (deleting !== undefined && !deleting.gone) {
    resumeSync();
  }
  signInSubmitted = undefined;
  stopOperation();
  clearSecrets();
  grant = undefined;
  enrollment = undefined;
  changing = undefined;
  importFor = "";
  retry = "";
  afterUnlock = "";
  exportPicker = undefined;
  pendingWrite = undefined;
  pinOperation = undefined;
  serverScreen.value = "";
  serverBusy.value = false;
  serverError.value = "";
  keyFileName.value = "";
  importedId.value = "";
  importServer.value = false;
  usernameLocked.value = false;
  session = undefined;
}

onAccountCancel(reset);

export function connectPairingScanner(value: PairingScanner) {
  scanner = value;
}

export function connectServer(value: ServerServices) {
  reset();
  services = value;
  serverAvailable.value = true;
  // New storage: read this device's server state on the next poll.
  followedOrigin = "\n";
  enrolledNow.length = 0;
  pairedNow.length = 0;
  unenrolledNow.length = 0;
}

function preferredNode(): string {
  const value = profile.value;
  return value.nodes[value.preferred] ?? "";
}

function serverFile(owner: string): string {
  return "account-server." + owner + ".json";
}

/** Owner and origin of each password set or used in this run. */
const enrolledNow: string[] = [];

function savedOrigins(owner: string): string[] {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    return [];
  }
  const saved = provider.storage.read(serverFile(owner));
  if (!saved.ok || saved.missing) {
    return [];
  }
  const parsed = parseJson(saved.text);
  const list =
    parsed.ok && isObject(parsed.value) && parsed.value.version === 1
      ? parsed.value.origins
      : undefined;
  const origins: string[] = [];
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length && origins.length < 16; i++) {
      if (typeof list[i] === "string" && nodeOrigin(list[i] as string) !== "") {
        origins.push(list[i] as string);
      }
    }
  }
  return origins;
}

function enrolledOrigins(owner: string): string[] {
  const origins = savedOrigins(owner);
  // Storage settles writes later; until then a read misses them.
  for (let i = 0; i < enrolledNow.length; i++) {
    const entry = enrolledNow[i];
    const origin = entry.slice(owner.length + 1);
    if (entry.startsWith(owner + " ") && origins.indexOf(origin) < 0) {
      origins.push(origin);
    }
  }
  return origins;
}

// Remember that this identity has a password on `origin`; the node stays the
// authority, this only chooses which actions the account screen offers.
function markEnrolled(owner: string, origin: string) {
  const provider = services;
  if (provider === undefined) {
    return;
  }
  if (enrolledNow.indexOf(owner + " " + origin) < 0) {
    enrolledNow.push(owner + " " + origin);
  }
  const origins = savedOrigins(owner);
  if (origins.indexOf(origin) >= 0) {
    return;
  }
  const saved = provider.storage.read(serverFile(owner));
  if (!saved.ok) {
    return;
  }
  origins.push(origin);
  provider.storage.writeIf(
    serverFile(owner),
    JSON.stringify({ version: 1, origins }),
    saved.missing ? { missing: true } : { text: saved.text }
  );
}

function keySavedFile(owner: string): string {
  return "account-key-saved." + owner + ".json";
}

// ---- What this device knows about the account's password --------------------
// The node stays the authority. These per-device records only choose which
// actions the account screen offers: enrolled and unenrolled name nodes where
// an answer arrived, paired marks an account received by pairing, whose
// password status stays unknown here on purpose (2026-12-23): pairing asks
// the node nothing, so until something proves one, the screen offers no
// password action at all.

/** Owners paired onto this device in this run, ahead of settled writes. */
const pairedNow: string[] = [];

function pairedFile(owner: string): string {
  return "account-paired." + owner + ".json";
}

/** The account was received by pairing. */
function markPaired(owner: string) {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    return;
  }
  if (pairedNow.indexOf(owner) < 0) {
    pairedNow.push(owner);
  }
  const saved = provider.storage.read(pairedFile(owner));
  if (!saved.ok || !saved.missing) {
    return;
  }
  provider.storage.writeIf(pairedFile(owner), '{"version":1}', { missing: true });
}

function arrivedByPairing(owner: string): boolean {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    return false;
  }
  if (pairedNow.indexOf(owner) >= 0) {
    return true;
  }
  const saved = provider.storage.read(pairedFile(owner));
  return saved.ok && !saved.missing;
}

/** Nodes where a status answer said no password, in this run. */
const unenrolledNow: string[] = [];

function unenrolledFile(owner: string): string {
  return "account-unenrolled." + owner + ".json";
}

/** The nodes recorded as password-less, from storage only. */
function savedUnenrolled(owner: string): string[] {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    return [];
  }
  const saved = provider.storage.read(unenrolledFile(owner));
  if (!saved.ok || saved.missing) {
    return [];
  }
  const parsed = parseJson(saved.text);
  const list =
    parsed.ok && isObject(parsed.value) && parsed.value.version === 1
      ? parsed.value.origins
      : undefined;
  const origins: string[] = [];
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length && origins.length < 16; i++) {
      if (typeof list[i] === "string" && nodeOrigin(list[i] as string) !== "") {
        origins.push(list[i] as string);
      }
    }
  }
  return origins;
}

function unenrolledOrigins(owner: string): string[] {
  const origins = savedUnenrolled(owner);
  // Storage settles writes later; until then a read misses them.
  for (let i = 0; i < unenrolledNow.length; i++) {
    const entry = unenrolledNow[i];
    const origin = entry.slice(owner.length + 1);
    if (entry.startsWith(owner + " ") && origins.indexOf(origin) < 0) {
      origins.push(origin);
    }
  }
  return origins;
}

/** A status answer arrived: this node has no password for the account. */
function markUnenrolled(owner: string, origin: string) {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64) || nodeOrigin(origin) === "") {
    return;
  }
  if (unenrolledNow.indexOf(owner + " " + origin) < 0) {
    unenrolledNow.push(owner + " " + origin);
  }
  const origins = savedUnenrolled(owner);
  if (origins.indexOf(origin) >= 0) {
    return;
  }
  const saved = provider.storage.read(unenrolledFile(owner));
  if (!saved.ok) {
    return;
  }
  origins.push(origin);
  provider.storage.writeIf(
    unenrolledFile(owner),
    JSON.stringify({ version: 1, origins }),
    saved.missing ? { missing: true } : { text: saved.text }
  );
}

// ---- Password status of an imported key -------------------------------------
// A key file proves the account, never its password. The node knows whether
// the account has one; once the synced session is live, ask it, so the
// account screen offers Change password instead of Set a password. A device
// that received the account by pairing keeps asking nothing: its screen
// offers no password action until a sign-in or an answer proves one
// (2026-12-23).
let passwordStatus: {
  owner: string;
  origin: string;
  operation: number | undefined;
  attempts: number;
} | undefined;
let passwordStatusAt = 0;

/** The account arrived by import or restore; learn its password status. */
export function queuePasswordStatus(owner: string) {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    return;
  }
  const origin = preferredNode();
  if (origin === "" || enrolledOrigins(owner).indexOf(origin) >= 0) {
    return;
  }
  // A fresh check asks at once; an older check's cooldown says nothing now.
  passwordStatusAt = 0;
  passwordStatus = { owner, origin, operation: undefined, attempts: 0 };
}

/** Cancels a still-running status request and forgets the check. */
function dropPasswordStatus(provider: ServerServices): void {
  const pending = passwordStatus;
  if (pending === undefined) {
    return;
  }
  if (pending.operation !== undefined) {
    provider.transport.cancel(pending.operation);
  }
  passwordStatus = undefined;
}

/** Retries a few times while the synced session is live; a 200 answers it
 * for good, whatever the account's password status turns out to be. */
function pollPasswordStatus(provider: ServerServices): boolean {
  const pending = passwordStatus;
  if (pending === undefined) {
    return false;
  }
  if (
    accountOwner.value !== pending.owner ||
    preferredNode() !== pending.origin ||
    enrolledOrigins(pending.owner).indexOf(pending.origin) >= 0
  ) {
    // Signed out, moved to another account or node, or the status arrived
    // another way: a stale answer would only confuse the screen.
    dropPasswordStatus(provider);
    return false;
  }
  if (pending.operation !== undefined) {
    const result = provider.transport.poll(pending.operation);
    if (result.state === "pending") {
      return true;
    }
    pending.operation = undefined;
    if (result.state === "done" && result.status === 200) {
      const parsed = parseJson(result.body);
      if (parsed.ok && isObject(parsed.value) && parsed.value.enrolled === true) {
        // Either answer is final on this node: with or without a password.
        markEnrolled(pending.owner, pending.origin);
        followServer(pending.owner);
      } else if (
        parsed.ok &&
        isObject(parsed.value) &&
        parsed.value.enrolled === false
      ) {
        // Only an explicit answer records the node as password-less; a
        // malformed reply proves nothing.
        markUnenrolled(pending.owner, pending.origin);
        followServer(pending.owner);
      }
      dropPasswordStatus(provider);
      return false;
    }
  }
  if (
    pending.attempts >= passwordStatusAttempts ||
    provider.now() - passwordStatusAt < passwordStatusRetry
  ) {
    // Offline, or between logins: wait without traffic until the session
    // returns; give up after a few tries while the session stays live.
    return false;
  }
  const bound = provider.session.value;
  if (
    bound === undefined ||
    bound.accountId !== pending.owner ||
    bound.origin !== pending.origin
  ) {
    return false;
  }
  passwordStatusAt = provider.now();
  pending.attempts++;
  const started = provider.transport.start({
    url: pending.origin + "/api/v1/account/password",
    headers: [{ name: "Authorization", value: "Bearer " + bound.value.token }],
    timeout: 20000,
    maxBytes: 4096,
    method: "GET",
    body: ""
  });
  if (started.state !== "started") {
    // The transport refused to start; retry under the same cooldown.
    return false;
  }
  pending.operation = started.id;
  return true;
}

let reminderOffered = false;

function followKeyReminder(owner: string) {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    keyReminder.value = false;
  } else {
    const saved = provider.storage.read(keySavedFile(owner));
    keyReminder.value = saved.ok && saved.missing;
  }
  if (!keyReminder.value) {
    keyReminderOpen.value = false;
  }
}

/** Records that this device saved or imported the account's key file. */
function markKeySaved(owner: string) {
  const provider = services;
  if (provider === undefined || !isHex(owner, 64)) {
    return;
  }
  const saved = provider.storage.read(keySavedFile(owner));
  if (saved.ok && saved.missing) {
    const write = provider.storage.writeIf(
      keySavedFile(owner),
      JSON.stringify({ version: 1 }),
      { missing: true }
    );
    if (write !== undefined) {
      // A browser settles the write later, and a read misses it until then.
      keyReminder.value = false;
      keyReminderOpen.value = false;
      return;
    }
  }
  followKeyReminder(owner);
}

/** A host can replace the profile when switching tabs without sending Back. */
export function clearCreationReminder() {
  if (services?.keyReminderOnCreationOnly) {
    dismissKeyReminder();
  }
}

/** Dismissal never marks the key file as saved. */
export function dismissKeyReminder() {
  keyReminderOpen.value = false;
}

/** Refreshes which server and PIN actions the account screen offers. */
export function followServer(owner: string) {
  followKeyReminder(owner);
  const origin = preferredNode();
  enrolledHere.value =
    owner !== "" && origin !== "" && enrolledOrigins(owner).indexOf(origin) >= 0;
  // A paired arrival proves nothing about the password; an answer or a
  // sign-in does, and then the normal actions follow.
  pairedUnknown.value =
    owner !== "" &&
    !enrolledHere.value &&
    arrivedByPairing(owner) &&
    unenrolledOrigins(owner).indexOf(origin) < 0;
  followPin(owner);
}

let followedOwner = "",
  followedOrigin = "";

function followPin(owner: string) {
  const selected = session !== undefined ? session : accountSession();
  if (selected === undefined) {
    pinAvailable.value = false;
    pinEnabled.value = false;
    return;
  }
  const state = selected.store.pin();
  pinAvailable.value = state.available;
  pinEnabled.value = owner !== "" && state.owner === owner;
  pinFailures.value = state.failures;
  pinLimit.value = state.limit;
}

function current(): boolean {
  if (session !== undefined && session.current()) {
    return true;
  }
  reset();
  return false;
}

/** The picker's codes are not about the account: "unavailable" also names a server. */
function fileError(error: string, saving: boolean): string {
  if (saving) {
    return "file-write";
  }
  // No key file is as large as the limit, and all are text.
  return error === "size" || error === "utf8" ? "format" : "file-read";
}

function fail(error: string, screen?: string) {
  stopOperation();
  serverBusy.value = false;
  serverError.value = error;
  if (screen !== undefined) {
    serverScreen.value = screen;
  }
}

function begin(nextStep: string, next: Operation) {
  operation = next;
  step = nextStep;
  serverBusy.value = true;
  serverError.value = "";
}

function open(screen: string): boolean {
  if (services === undefined) {
    return false;
  }
  if (services.vault !== undefined) {
    services.vault.want();
  }
  requestAccount("server");
  if (accountAction.value !== "server") {
    return false;
  }
  session = accountSession();
  if (session === undefined) {
    cancelAccount();
    return false;
  }
  serverScreen.value = screen;
  serverError.value = "";
  revealedField.value = "";
  return true;
}

function selectedKeys(): Recovery | undefined {
  const selected = session;
  if (selected === undefined) {
    return undefined;
  }
  const read = selected.store.read();
  return read.ok && read.keys !== undefined && read.keys.accountId === selected.owner
    ? { keys: read.keys, context: read.context }
    : undefined;
}

function knownAlias(owner: string): string {
  const live = services === undefined ? undefined : services.session.value;
  if (
    live !== undefined &&
    live.accountId === owner &&
    live.value.aliasKnown &&
    live.value.alias !== ""
  ) {
    return live.value.alias;
  }
  return owner === accountOwner.value ? accountUsername.value : "";
}

export function openSignIn() {
  if (open("sign-in")) {
    originText.value = preferredNode();
    nameText.value = "";
  }
}

export function openSignUp() {
  if (accountOwner.value !== "" && pairedUnknown.value) {
    // The account arrived by pairing and its password status is unknown
    // here: the screen offers no password action until something proves one.
    return;
  }
  if (!open("sign-up")) {
    return;
  }
  const owner = session === undefined ? "" : session.owner;
  originText.value = preferredNode();
  const alias = owner === "" ? "" : knownAlias(owner);
  nameText.value = alias;
  usernameLocked.value = alias !== "";
  settingPassword.value = owner !== "";
}

export function openChangePassword() {
  if (open("change-password")) {
    originText.value = preferredNode();
  }
}

export function openSignOut() {
  open("sign-out");
}

/** The account screen for an identity is open: PIN choices need the
 * keystore even when this host does not offer startup reminders. */
export function wantDeviceKey(): boolean {
  if (services !== undefined && services.vault !== undefined) {
    services.vault.want();
  }
  if (!services?.keyReminderOnCreationOnly && !reminderOffered && keyReminder.value) {
    reminderOffered = true;
    keyReminderOpen.value = true;
  }
  return false;
}

/** Escape, Back or the X: once two devices have found each other, it asks first. */
export function leaveServer() {
  if (pairComparison.value !== "" && pairState.value !== "completed") {
    pairLeaving.value = true;
    return;
  }
  closeServer();
}

/** Back from the question to the pairing, which went on meanwhile. */
export function stayPairing() {
  pairLeaving.value = false;
}

export function closeServer() {
  // A deletion on its way cannot be taken back.
  if (pendingWrite !== undefined || deletionRunning()) {
    return;
  }
  cancelAccount();
}

function clientId(): string | undefined {
  const provider = services;
  if (provider === undefined) {
    return undefined;
  }
  const id = provider.client();
  if (id.state === "error") {
    fail("client");
    return undefined;
  }
  return id.state === "ready" ? id.id : undefined;
}

function checkCapability(origin: string, then: string) {
  const provider = services;
  if (provider === undefined) {
    return;
  }
  begin("capability", startNodeCapabilities({ origin }, provider.transport));
  retry = then;
}

// Sign-in: password check, then the key, then the signed login with 2FA.

export function submitSignIn(submitted?: () => void) {
  if (!current() || serverBusy.value || serverScreen.value !== "sign-in") {
    return;
  }
  const origin = nodeOrigin(originText.value);
  if (origin === "") {
    serverError.value = "origin";
    return;
  }
  if (passwordName(nameText.value) === undefined) {
    serverError.value = "name";
    return;
  }
  if (!passwordText(passwordInput.value)) {
    serverError.value = "password-text";
    return;
  }
  grant = undefined;
  signInSubmitted = submitted;
  checkCapability(origin, "verify");
}

function startVerify() {
  const provider = services,
    client = clientId();
  if (provider === undefined || client === undefined) {
    if (serverError.value === "") {
      step = "client-verify";
    }
    return;
  }
  const origin = nodeOrigin(originText.value);
  begin(
    "verify",
    startPasswordVerify(
      {
        origin,
        name: nameText.value,
        password: passwordInput.value,
        clientId: client,
        derivation: provider.derivation
      },
      provider.transport
    )
  );
  passwordInput.value = "";
}

function keyFor(owner: string): Recovery | undefined {
  const selected = selectedKeys();
  if (selected !== undefined && selected.keys.accountId === owner) {
    return selected;
  }
  return session === undefined ? undefined : session.store.retained(owner);
}

function granted(result: Result) {
  const provider = services;
  if (provider === undefined) {
    return;
  }
  const client = provider.client();
  grant = {
    origin: nodeOrigin(originText.value),
    accountId: result.accountId as string,
    alias: result.alias as string,
    grant: result.grant as string,
    expiresAt: result.expiresAt as number,
    clientId: client.state === "ready" ? client.id : ""
  };
  const key = keyFor(grant.accountId);
  if (key === undefined) {
    serverBusy.value = false;
    const selected = session;
    // The retained key of a PIN-protected identity opens after its PIN.
    if (selected !== undefined && selected.store.pin().owner === grant.accountId) {
      afterUnlock = "grant";
      serverScreen.value = "unlock";
      return;
    }
    serverScreen.value = "need-key";
    return;
  }
  startGrantLogin(key);
}

function grantExpired(): boolean {
  const provider = services;
  return (
    grant === undefined ||
    provider === undefined ||
    !(provider.now() < grant.expiresAt - 5)
  );
}

function startGrantLogin(key: Recovery) {
  const provider = services,
    pending = grant;
  if (provider === undefined || pending === undefined) {
    return;
  }
  if (grantExpired() || pending.clientId === "") {
    grant = undefined;
    fail("expired", "sign-in");
    return;
  }
  opened = key;
  const code = normalizeTwoFactorCode(codeInput.value);
  codeInput.value = "";
  const signer = key.keys.privateKey;
  begin(
    "login",
    startLogin(
      {
        origin: pending.origin,
        identity: {
          accountId: pending.accountId,
          publicKey: key.keys.publicKey,
          clientId: pending.clientId,
          restore: false
        },
        sign: (message: string) => {
          const signed = provider.keys.sign(signer, message);
          return signed.ok ? signed.signature : undefined;
        },
        now: provider.now,
        twoFactor: code,
        passwordGrant: pending.grant
      },
      provider.transport
    )
  );
}

function loggedIn(bound: BoundSession) {
  const key = opened,
    pending = grant,
    selected = session,
    provider = services;
  if (
    key === undefined ||
    pending === undefined ||
    selected === undefined ||
    provider === undefined
  ) {
    return;
  }
  const submitted = signInSubmitted,
    fromFile = fileKeyOwner === pending.accountId;
  const finish = (changed: AccountChange) => {
    if (!changed.ok) {
      fail(changed.error === "changed" ? "changed" : "write");
      return;
    }
    provider.session.value = bound;
    if (selected.owner === pending.accountId && preferredNode() !== pending.origin) {
      preferNode(pending.origin);
    }
    const alias = bound.value.aliasKnown ? bound.value.alias : pending.alias;
    rememberAccount(pending.accountId, alias);
    if (fromFile) {
      markKeySaved(pending.accountId);
    }
    signedInNotice(pending.accountId, alias);
    markEnrolled(pending.accountId, pending.origin);
    signInSubmitted = undefined;
    if (submitted !== undefined) {
      submitted();
    }
    finished();
  };
  if (selected.owner === pending.accountId) {
    finish({ ok: true, owner: pending.accountId });
    return;
  }
  stopOperation();
  serverBusy.value = true;
  const node = pending.origin;
  const started = beginAccountChange(
    () =>
      selected.store.select(key.keys, {
        expectedOwner: selected.owner,
        keepProfile: false,
        created: false,
        node,
        context: key.context
      }),
    finish
  );
  if (!started) {
    fail("changed");
  }
}

function finished() {
  stopOperation();
  clearSecrets();
  grant = undefined;
  enrollment = undefined;
  changing = undefined;
  serverBusy.value = false;
  refreshAccount();
  followServer(accountOwner.value);
  cancelAccount();
}

// Two-factor answers resume the step that asked for them.

export function submitCode() {
  if (!current() || serverBusy.value || serverScreen.value !== "two-factor") {
    return;
  }
  if (normalizeTwoFactorCode(codeInput.value) === "") {
    serverError.value = "two-factor-invalid";
    return;
  }
  serverError.value = "";
  if (retry === "login" && opened !== undefined) {
    startGrantLogin(opened);
  } else if (retry === "enroll") {
    startEnroll();
  } else if (retry === "change") {
    startChange();
  } else if (retry === "delete") {
    startDelete();
  }
}

function twoFactor(error: string, resume: string): boolean {
  if (error !== "two-factor" && error !== "two-factor-invalid" &&
      error !== "two-factor-rate-limit") {
    return false;
  }
  stopOperation();
  serverBusy.value = false;
  retry = resume;
  serverScreen.value = "two-factor";
  serverError.value = error === "two-factor" ? "" : error;
  return true;
}

// Create or connect: the selected identity keeps its key; a new identity is
// saved as a pending enrollment before the first network write.

function readEnrollment(provider: ServerServices): Enrollment | undefined {
  const saved = provider.storage.read(enrollmentFile);
  if (!saved.ok || saved.missing) {
    return undefined;
  }
  const parsed = parseJson(saved.text);
  if (!parsed.ok || !isObject(parsed.value) || parsed.value.version !== 1) {
    return undefined;
  }
  const value = parsed.value;
  if (
    typeof value.origin !== "string" ||
    typeof value.account_id !== "string" ||
    !isHex(value.account_id, 64) ||
    typeof value.username !== "string" ||
    typeof value.salt !== "string" ||
    !isHex(value.salt, 32) ||
    typeof value.operation_id !== "string" ||
    !isHex(value.operation_id, 32)
  ) {
    return undefined;
  }
  const result: Enrollment = {
    origin: value.origin,
    accountId: value.account_id,
    username: value.username,
    salt: value.salt,
    operationId: value.operation_id
  };
  if (typeof value.key === "string") {
    const read = readRecovery(value.key, provider.keys);
    if (!read.ok || read.recovery.keys.accountId !== result.accountId) {
      return undefined;
    }
    result.recovery = read.recovery;
  }
  return result;
}

function saveEnrollment(provider: ServerServices, next: Enrollment): boolean {
  const saved = provider.storage.read(enrollmentFile);
  if (!saved.ok) {
    return false;
  }
  const value: { [key: string]: unknown } = {
    version: 1,
    origin: next.origin,
    account_id: next.accountId,
    username: next.username,
    salt: next.salt,
    operation_id: next.operationId
  };
  if (next.recovery !== undefined) {
    const text = writeRecovery(next.recovery);
    if (text === undefined) {
      return false;
    }
    value.key = text;
  }
  const write = provider.storage.writeIf(
    enrollmentFile,
    JSON.stringify(value),
    saved.missing ? { missing: true } : { text: saved.text }
  );
  if (write === undefined) {
    return false;
  }
  pendingWrite = {
    write: () => {
      if (write.done()) {
        return true;
      }
      if (write.failed() || write.conflict()) {
        pendingWrite = undefined;
        fail("write");
      }
      return false;
    }
  };
  return true;
}

function forgetEnrollment(provider: ServerServices) {
  const saved = provider.storage.read(enrollmentFile);
  if (saved.ok && !saved.missing) {
    provider.storage.removeIf(enrollmentFile, { text: saved.text });
  }
}

export function submitSignUp() {
  if (!current() || serverBusy.value || serverScreen.value !== "sign-up") {
    return;
  }
  const origin = nodeOrigin(originText.value);
  if (origin === "") {
    serverError.value = "origin";
    return;
  }
  const name = nameText.value === "" ? "" : passwordName(nameText.value);
  if (name === undefined || (name !== "" && isHex(name, 64))) {
    serverError.value = "username-invalid";
    return;
  }
  if (name === "" && !usernameLocked.value) {
    serverError.value = "username-invalid";
    return;
  }
  if (!passwordText(passwordInput.value)) {
    serverError.value = "password-text";
    return;
  }
  checkCapability(origin, "prepare-enroll");
}

function prepareEnroll() {
  const provider = services,
    selected = session;
  if (provider === undefined || selected === undefined) {
    return;
  }
  const origin = nodeOrigin(originText.value);
  const username = usernameLocked.value ? "" : (passwordName(nameText.value) ?? "");
  const owner = selected.owner;
  const previous = readEnrollment(provider);
  let next: Enrollment;
  if (owner !== "") {
    // Connect the identity already on this device.
    next =
      previous !== undefined &&
      previous.accountId === owner &&
      previous.origin === origin &&
      previous.username === username &&
      previous.recovery === undefined
        ? previous
        : {
            origin,
            accountId: owner,
            username,
            salt: provider.random(),
            operationId: provider.random()
          };
  } else if (previous !== undefined && previous.recovery !== undefined) {
    // Retries keep the same new identity, and the same operation while the
    // server and username are unchanged.
    const same = previous.origin === origin && previous.username === username;
    next = {
      origin,
      accountId: previous.accountId,
      username,
      salt: previous.salt,
      operationId: same ? previous.operationId : provider.random(),
      recovery: previous.recovery
    };
  } else {
    const created = createKeys(provider.keys);
    if (!created.ok) {
      fail("keys");
      return;
    }
    next = {
      origin,
      accountId: created.keys.accountId,
      username,
      salt: provider.random(),
      operationId: provider.random(),
      recovery: { keys: created.keys, context: "" }
    };
  }
  enrollment = next;
  if (
    previous !== undefined &&
    previous.accountId === next.accountId &&
    previous.origin === next.origin &&
    previous.username === next.username &&
    previous.salt === next.salt &&
    previous.operationId === next.operationId
  ) {
    startEnroll();
    return;
  }
  serverBusy.value = true;
  if (!saveEnrollment(provider, next)) {
    fail("write");
    return;
  }
  step = "saving-enroll";
}

function enrollKeys(): Recovery | undefined {
  const pending = enrollment;
  if (pending === undefined) {
    return undefined;
  }
  return pending.recovery !== undefined ? pending.recovery : selectedKeys();
}

function startEnroll() {
  const provider = services,
    pending = enrollment,
    key = enrollKeys(),
    client = clientId();
  if (provider === undefined || pending === undefined) {
    return;
  }
  if (key === undefined || key.keys.accountId !== pending.accountId) {
    fail("changed");
    return;
  }
  if (client === undefined) {
    if (serverError.value === "") {
      step = "client-enroll";
      serverBusy.value = true;
    }
    return;
  }
  const code = normalizeTwoFactorCode(codeInput.value);
  codeInput.value = "";
  begin(
    "enroll",
    startPasswordEnroll(
      {
        origin: pending.origin,
        keys: key.keys,
        provider: provider.keys,
        clientId: client,
        operationId: pending.operationId,
        derivation: provider.derivation,
        now: provider.now,
        username: pending.username,
        salt: pending.salt,
        password: passwordInput.value,
        twoFactor: code
      },
      provider.transport
    )
  );
}

function enrolled(bound: BoundSession) {
  const provider = services,
    pending = enrollment,
    selected = session;
  if (provider === undefined || pending === undefined || selected === undefined) {
    return;
  }
  const created = pending.recovery;
  const keepingGuest = created === undefined && selected.store.temporary(selected.owner) === true;
  const finish = (changed: AccountChange) => {
    if (!changed.ok) {
      fail(changed.error === "changed" ? "changed" : "write");
      return;
    }
    provider.session.value = bound;
    if (created === undefined && preferredNode() !== pending.origin) {
      preferNode(pending.origin);
    }
    const alias = bound.value.aliasKnown ? bound.value.alias : "";
    rememberAccount(pending.accountId, alias);
    signedInNotice(pending.accountId, alias);
    markEnrolled(pending.accountId, pending.origin);
    forgetEnrollment(provider);
    finished();
    // Only a successful new identity or guest conversion is a creation.
    // Setting a password on an existing identity also uses this enrollment.
    if (provider.keyReminderOnCreationOnly && (created !== undefined || keepingGuest) &&
        accountOwner.value === pending.accountId && keyReminder.value) {
      keyReminderOpen.value = true;
    }
  };
  stopOperation();
  serverBusy.value = true;
  const store = selected.store;
  const owner = selected.owner;
  let started: boolean;
  if (created !== undefined) {
    started = beginAccountChange(
      () =>
        store.select(created.keys, {
          expectedOwner: owner,
          keepProfile: true,
          created: true,
          node: pending.origin
        }),
      finish
    );
  } else if (keepingGuest) {
    // A temporary identity becomes this account and keeps its data.
    started = beginAccountChange(() => store.keep(owner), finish);
  } else {
    finish({ ok: true, owner });
    return;
  }
  if (!started) {
    fail("changed");
  }
}

// Change password: current password, fresh signature and 2FA.

export function submitChangePassword() {
  if (!current() || serverBusy.value || serverScreen.value !== "change-password") {
    return;
  }
  if (!passwordText(passwordInput.value) || !passwordText(newPasswordInput.value)) {
    serverError.value = "password-text";
    return;
  }
  const provider = services,
    origin = preferredNode();
  if (provider === undefined || nodeOrigin(origin) === "") {
    serverError.value = "origin";
    return;
  }
  if (changing === undefined || changing.origin !== origin) {
    changing = {
      origin,
      operationId: provider.random(),
      newSalt: provider.random()
    };
  }
  checkCapability(origin, "change");
}

function startChange() {
  const provider = services,
    pending = changing,
    key = selectedKeys(),
    client = clientId();
  if (provider === undefined || pending === undefined) {
    return;
  }
  if (key === undefined) {
    fail("changed");
    return;
  }
  if (client === undefined) {
    if (serverError.value === "") {
      step = "client-change";
      serverBusy.value = true;
    }
    return;
  }
  const code = normalizeTwoFactorCode(codeInput.value);
  codeInput.value = "";
  begin(
    "change",
    startPasswordChange(
      {
        origin: pending.origin,
        keys: key.keys,
        provider: provider.keys,
        clientId: client,
        operationId: pending.operationId,
        derivation: provider.derivation,
        now: provider.now,
        password: passwordInput.value,
        newPassword: newPasswordInput.value,
        newSalt: pending.newSalt,
        twoFactor: code
      },
      provider.transport
    )
  );
}

// Sign-out stops sync at once, keeps the key in the inactive slot and revokes
// this device's session while online.

export function confirmSignOut() {
  const provider = services,
    selected = session;
  if (
    provider === undefined ||
    selected === undefined ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "sign-out"
  ) {
    return;
  }
  const owner = selected.owner;
  const live = provider.session.value;
  const bound = live !== undefined && live.accountId === owner ? live : undefined;
  provider.session.value = undefined;
  serverBusy.value = true;
  const started = beginAccountChange(
    () => selected.store.signOut(owner),
    (changed) => {
      if (!changed.ok) {
        fail(changed.error === "changed" ? "changed" : "write");
        return;
      }
      finished();
      if (bound === undefined) {
        serverNotice.value = "signed_out";
        return;
      }
      if (revoking !== undefined) {
        revoking.cancel();
      }
      revoking = startLogout({ origin: bound.origin, session: bound }, provider.transport);
      revokeSteps = 0;
    }
  );
  if (!started) {
    fail("changed");
  }
}

// Deleting an account: the server first, then its key on this device. Records of
// the apps stay here. Any login with the key would start the account again, so
// nothing syncs meanwhile.

export function openDeleteAccount() {
  if (pinEnabled.value) {
    if (open("unlock")) {
      afterUnlock = "delete";
    }
    return;
  }
  if (open("delete")) {
    originText.value = preferredNode();
  }
}

/** The question cannot close while the server is being asked. */
export function deletionRunning(): boolean {
  return serverBusy.value && (step === "delete" || step === "forget");
}

function resumeSync() {
  deleting = undefined;
  pauseSync("");
}

export function confirmDeleteAccount() {
  const selected = session;
  if (
    selected === undefined ||
    selected.owner === "" ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "delete"
  ) {
    return;
  }
  if (deleting !== undefined && deleting.gone && deleting.owner === selected.owner) {
    forgetDeleted();
    return;
  }
  const origin = nodeOrigin(preferredNode());
  if (origin === "") {
    serverError.value = "origin";
    return;
  }
  deleting = { owner: selected.owner, origin, gone: false };
  startDelete();
}

function startDelete() {
  const provider = services,
    pending = deleting,
    key = selectedKeys();
  if (provider === undefined || pending === undefined) {
    return;
  }
  if (key === undefined || key.keys.accountId !== pending.owner) {
    fail("changed");
    return;
  }
  const code = normalizeTwoFactorCode(codeInput.value);
  codeInput.value = "";
  pauseSync(pending.owner);
  const wire = keepReply(provider.transport),
    signer = key.keys.privateKey;
  deleteReason = wire.error;
  begin(
    "delete",
    startDeletion(
      {
        origin: pending.origin,
        identity: {
          accountId: pending.owner,
          publicKey: key.keys.publicKey,
          clientId: "",
          restore: false
        },
        sign: (message: string) => {
          const signed = provider.keys.sign(signer, message);
          return signed.ok ? signed.signature : undefined;
        },
        twoFactor: code
      },
      wire
    )
  );
}

function deleteAnswered(result: Result) {
  const pending = deleting;
  if (pending === undefined) {
    return;
  }
  const reason = result.state === "error" ? deleteReason() : "";
  // A server without this account asks for its key as at a first sync: an earlier
  // reply was lost, or the account never reached this server.
  if (
    result.state === "ready" ||
    (result.status === 400 && reason === "public_key required for first sync")
  ) {
    pending.gone = true;
    forgetDeleted();
    return;
  }
  pauseSync("");
  const rejected = twoFactorRejection(result.status as number, reason);
  if (rejected !== undefined && twoFactor(rejected, "delete")) {
    return;
  }
  deleting = undefined;
  fail(result.status === 429 ? "rate-limit" : "node", "delete");
}

function forgetDeleted() {
  const provider = services,
    selected = session,
    pending = deleting;
  if (provider === undefined || selected === undefined || pending === undefined) {
    return;
  }
  const owner = pending.owner;
  provider.session.value = undefined;
  serverBusy.value = true;
  serverError.value = "";
  step = "forget";
  const enrolling = readEnrollment(provider);
  const documents = [serverFile(owner), keySavedFile(owner)];
  if (enrolling !== undefined && enrolling.accountId === owner) {
    documents.push(enrollmentFile);
  }
  const started = beginAccountChange(
    () => selected.store.forget(owner, documents, temporaryAccountsAllowed()),
    (changed) => {
      step = "";
      if (!changed.ok) {
        fail(changed.error === "changed" ? "changed" : "write");
        return;
      }
      for (let i = enrolledNow.length - 1; i >= 0; i--) {
        if (enrolledNow[i].startsWith(owner + " ")) {
          enrolledNow.splice(i, 1);
        }
      }
      forgetKnownAccount(owner);
      deletedAccount.value = "";
      resumeSync();
      finished();
      serverNotice.value = "account_deleted";
    }
  );
  if (!started) {
    // Another write is finishing; "Delete account" goes on from here.
    step = "";
    fail("write");
  }
}

// The server reported that this account was deleted, by another device or by an
// earlier request from here. Only the person's own "Restore" brings it back.

let askedDeleted = "";

/** Asks once per start when an account page is open. */
export function askDeleted(): boolean {
  const owner = deletedAccount.value;
  if (
    owner === "" ||
    owner === askedDeleted ||
    owner !== accountOwner.value ||
    accountAction.value !== "" ||
    deleting !== undefined
  ) {
    return false;
  }
  if (!open("deleted")) {
    return false;
  }
  askedDeleted = owner;
  originText.value = preferredNode();
  return true;
}

export function confirmRestoreAccount() {
  if (!current() || serverBusy.value || serverScreen.value !== "deleted") {
    return;
  }
  startRestore();
}

function startRestore() {
  const provider = services,
    selected = session,
    key = selectedKeys(),
    origin = nodeOrigin(preferredNode());
  if (provider === undefined || selected === undefined) {
    return;
  }
  if (key === undefined || origin === "") {
    serverError.value = key === undefined ? "changed" : "origin";
    return;
  }
  const client = clientId();
  if (client === undefined) {
    if (serverError.value === "") {
      step = "client-restore";
      serverBusy.value = true;
    }
    return;
  }
  const signer = key.keys.privateKey;
  begin(
    "restore",
    accountLogin(
      {
        origin,
        identity: {
          accountId: selected.owner,
          publicKey: key.keys.publicKey,
          clientId: client,
          restore: true
        },
        sign: (message: string) => {
          const signed = provider.keys.sign(signer, message);
          return signed.ok ? signed.signature : undefined;
        },
        now: provider.now
      },
      provider.transport
    )
  );
}

/** Leaves the account deleted: one without a name goes from this device, one with
 * a name is signed out and its key stays for a later restore. */
export function keepDeleted() {
  const selected = session;
  if (
    selected === undefined ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "deleted"
  ) {
    return;
  }
  if (accountTemporary.value) {
    deleting = { owner: selected.owner, origin: preferredNode(), gone: true };
    pauseSync(selected.owner);
    forgetDeleted();
    return;
  }
  serverScreen.value = "sign-out";
  confirmSignOut();
}

// Key export writes the released unencrypted recovery document directly
// through the native save picker. Nothing else sees the key text.

export function exportKey(picker: Picker) {
  const provider = services;
  if (provider === undefined || fileId) {
    return;
  }
  // A set PIN is asked again before the key leaves the device.
  if (pinEnabled.value) {
    if (open("unlock")) {
      afterUnlock = "export";
      exportPicker = picker;
    }
    return;
  }
  if (!open("")) {
    return;
  }
  saveKey(provider, picker);
}

function keyFile(): { name: string; text: string } | undefined {
  const key = selectedKeys();
  const text = key === undefined ? undefined : writeRecovery(key);
  if (key === undefined || text === undefined) {
    return undefined;
  }
  const alias = knownAlias(key.keys.accountId);
  return {
    name:
      "account-" + (alias !== "" ? alias : key.keys.accountId.slice(0, 12)) + ".key",
    text
  };
}

/** The person found the downloaded key file. */
export function confirmKeyFile() {
  if (!current() || serverScreen.value !== "key-check") {
    return;
  }
  markKeySaved(accountOwner.value);
  cancelAccount();
}

/** The file is not there: the browser downloads it once more. */
export function downloadKeyAgain() {
  if (!current() || serverScreen.value !== "key-check") {
    return;
  }
  const file = keyFile();
  if (file === undefined || services?.download?.(file.name, file.text) !== true) {
    serverError.value = "file-write";
  }
}

function saveKey(provider: ServerServices, picker: Picker) {
  const file = keyFile();
  if (file === undefined) {
    fail("changed");
    return;
  }
  const started = provider.files.saveText(picker, file.name, file.text);
  if (
    started.state === "error" &&
    started.error === "unavailable" &&
    provider.download?.(file.name, file.text) === true
  ) {
    // The browser never tells whether the file arrived: only the person can.
    serverScreen.value = "key-check";
    return;
  }
  if (started.state === "started") {
    fileId = started.id;
    fileMode = "export";
    exporting.value = true;
  } else if (started.state === "error") {
    fail(fileError(started.error, true));
  } else {
    cancelAccount();
  }
}

// Key import: the same picker from account entry, sign-in and
// "Bring your private key". The public ID is confirmed before switching.

export function importKey(picker: Picker) {
  const provider = services;
  if (provider === undefined || fileId || serverBusy.value) {
    return;
  }
  if (serverScreen.value === "need-key" || serverScreen.value === "sign-in") {
    if (!current()) {
      return;
    }
    importFor = serverScreen.value === "need-key" && grant !== undefined
      ? grant.accountId
      : "";
  } else {
    if (!open("import")) {
      return;
    }
    importFor = "";
  }
  serverError.value = "";
  const started = provider.files.openText(picker, 17663);
  if (started.state === "started") {
    fileId = started.id;
    fileMode = "import";
  } else if (started.state === "error") {
    serverError.value = fileError(started.error, false);
  } else if (serverScreen.value === "import") {
    cancelAccount();
  }
}

function fileRead(result: FileResult) {
  if (result.state !== "done") {
    return;
  }
  const kind = keyFileKind(result.text);
  if (kind === "unknown") {
    fail("format");
    return;
  }
  keyText = result.text;
  keyFileName.value = result.name;
  keyPasswordInput.value = "";
  if (keyFileNeedsPassword(kind)) {
    serverScreen.value = "key-password";
    return;
  }
  openKey("");
}

export function submitKeyPassword() {
  if (!current() || serverBusy.value || serverScreen.value !== "key-password") {
    return;
  }
  if (keyPasswordInput.value === "") {
    serverError.value = "password-text";
    return;
  }
  const password = keyPasswordInput.value;
  keyPasswordInput.value = "";
  openKey(password);
}

function openKey(password: string) {
  const provider = services;
  if (provider === undefined) {
    return;
  }
  const opening: BackupOperation = openKeyFile(
    keyText,
    password,
    provider.fileDerivation,
    provider.keys
  );
  begin("open-key", opening);
}

// Server copies: Entity 2.2.0 and earlier kept an encrypted copy of the key on
// the node, opened with the account name and that copy's password. New copies
// are no longer made; an existing one still restores the same account and key.
// The person chooses this way: a failed password sign-in never tries it, and
// neither way tells whether an account or a copy exists.

/** Opens the restore form, from the account screen or from sign-in. */
export function openRestore() {
  if (services === undefined || fileId || serverBusy.value) {
    return;
  }
  if (serverScreen.value === "sign-in") {
    if (!current()) {
      return;
    }
    stopOperation();
    grant = undefined;
    serverScreen.value = "restore";
    serverError.value = "";
    revealedField.value = "";
  } else if (!open("restore")) {
    return;
  } else {
    originText.value = preferredNode();
    nameText.value = "";
  }
  passwordInput.value = "";
  importFor = "";
  opened = undefined;
  restoreOrigin = "";
  restoreName = "";
}

export function submitRestore() {
  const provider = services;
  if (
    provider === undefined ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "restore"
  ) {
    return;
  }
  const origin = nodeOrigin(originText.value);
  if (origin === "") {
    serverError.value = "origin";
    return;
  }
  if (passwordName(nameText.value) === undefined) {
    serverError.value = "name";
    return;
  }
  if (!passwordText(passwordInput.value)) {
    serverError.value = "password-text";
    return;
  }
  const password = passwordInput.value;
  passwordInput.value = "";
  restoreOrigin = origin;
  restoreName = nameText.value.trim();
  keyFileName.value = "";
  begin(
    "open-copy",
    startOnlineBackupOpen(
      {
        origin,
        account: nameText.value,
        password,
        derivation: provider.fileDerivation,
        keys: provider.keys
      },
      provider.transport
    )
  );
}

// The node answers a missing account or copy exactly like a wrong password.
const copyErrors: { [error: string]: string } = {
  credentials: "password",
  password: "password",
  "rate-limit": "rate-limit",
  "account-reference": "name",
  "password-text": "password-text"
};

function keyOpened(recovery: Recovery) {
  fileKeyOwner = restoreOrigin === "" ? recovery.keys.accountId : "";
  keyText = "";
  serverBusy.value = false;
  if (afterUnlock === "recover") {
    recoverPin(recovery);
    return;
  }
  if (importFor !== "" && recovery.keys.accountId !== importFor) {
    // Only the verified account's key continues this sign-in.
    opened = undefined;
    serverScreen.value = "need-key";
    serverError.value = "wrong-key";
    return;
  }
  showKey(recovery, restoreOrigin !== "" ? restoreOrigin : preferredNode());
}

// Nothing is asked of a server before the person has seen which one it is.
function showKey(recovery: Recovery, node: string) {
  const owner = recovery.keys.accountId,
    selected = session;
  opened = recovery;
  importedId.value = owner;
  importServer.value =
    selected !== undefined &&
    selected.owner !== owner &&
    (importFor === "" || grant === undefined);
  if (selected !== undefined && importServer.value) {
    const known = selected.store.profile(owner).read();
    originText.value =
      known.ok && !known.missing
        ? (known.value.nodes[known.value.preferred] ?? node)
        : node;
  }
  serverScreen.value = "import";
}

/** Shows an account offered by another place, such as the shared sign-in. */
export function offerKey(recovery: Recovery, node: string) {
  if (serverBusy.value || fileId || !open("import")) {
    return;
  }
  importFor = "";
  fileKeyOwner = "";
  keyFileName.value = "";
  showKey(recovery, node !== "" ? node : preferredNode());
}

export function confirmImport() {
  const key = opened,
    selected = session,
    provider = services;
  if (
    key === undefined ||
    selected === undefined ||
    provider === undefined ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "import"
  ) {
    return;
  }
  const origin = importServer.value ? nodeOrigin(originText.value) : "";
  if (importServer.value && origin === "") {
    serverError.value = "origin";
    return;
  }
  useKey(key, origin, importServer.value);
}

// A confirmed key from a file or another device: it continues a password
// sign-in, or becomes this device's account. It syncs first with `node`, which
// a known account only moves to when the person `chose` it.
function useKey(
  key: Recovery,
  node: string,
  chose: boolean,
  localOnly = false,
  arrived = false
) {
  const selected = session;
  if (selected === undefined) {
    return;
  }
  if (importFor !== "" && grant !== undefined) {
    startGrantLogin(key);
    return;
  }
  if (selected.owner === key.keys.accountId) {
    finished();
    return;
  }
  serverBusy.value = true;
  const typedName = restoreName,
    fromFile = fileKeyOwner === key.keys.accountId;
  const started = beginAccountChange(
    () =>
      selected.store.select(key.keys, {
        expectedOwner: selected.owner,
        keepProfile: false,
        created: false,
        localOnly,
        recoveryNode: node === "" ? undefined : node,
        node: chose ? node : undefined,
        context: key.context
      }),
    (changed) => {
      if (!changed.ok) {
        fail(changed.error === "changed" ? "changed" : "write");
        return;
      }
      if (typedName !== "") {
        rememberAccount(key.keys.accountId, typedName);
      }
      if (fromFile) {
        markKeySaved(key.keys.accountId);
      }
      // A paired arrival proves nothing about the password; imports that
      // chose a node ask it instead.
      if (arrived) {
        markPaired(key.keys.accountId);
      }
      signedInNotice(key.keys.accountId, typedName);
      // The import or restore chose a node; learn whether the account has a
      // password there so the screen stops offering Set a password.
      if (chose) {
        queuePasswordStatus(key.keys.accountId);
      }
      finished();
    }
  );
  if (!started) {
    fail("changed");
  }
}

// ---- Local device pairing ---------------------------------------------------
// A signed-in device shows a code and sends its account; a new device scans
// or pastes that code. Both screens show the same six digits before either
// side confirms. A received key continues exactly like a key file.

/** "Add a device" on a signed-in, unlocked device. */
export function openAddDevice() {
  addDevice(false);
}

export function openAddDirectDevice() {
  addDevice(true);
}

function addDevice(direct: boolean) {
  if (
    !(direct ? directPairingOffered.value : pairingOffered.value) ||
    services === undefined ||
    pairing !== undefined ||
    fileId ||
    serverBusy.value
  ) {
    return;
  }
  // As for export, a set PIN is asked again before the key leaves the device.
  if (pinEnabled.value) {
    if (open("unlock")) {
      afterUnlock = direct ? "pair-direct" : "pair";
    }
    return;
  }
  if (open("pair-show")) {
    startShow(direct);
  }
}

function startShow(direct: boolean) {
  const provider = services,
    selected = session,
    pairs = protocol;
  if (provider === undefined || selected === undefined) return;
  serverScreen.value = "pair-show";
  serverError.value = "";
  pairDirect.value = direct;
  if (selected.owner === "") {
    serverError.value = "pair";
    return;
  }
  if (direct) {
    if (directProtocol === undefined) return;
    pairing = directProtocol.start({
      mode: "show", store: selected.store, keys: provider.keys,
      now: provider.now, current: selected.current
    });
    showPairing(pairing.snapshot());
    return;
  }
  if (pairs === undefined) return;
  const origin = preferredNode();
  const bound = pairs.bound(origin, provider.transport);
  if (bound === undefined) {
    serverError.value = "pair";
    return;
  }
  pairing = pairs.start(
    {
      mode: "show",
      origin,
      store: selected.store,
      keys: provider.keys,
      now: provider.now,
      current: selected.current
    },
    bound
  );
  showPairing(pairing.snapshot());
}

/** "Pair with another device" from the need-key screen or account entry. */
export function openPairDevice() {
  receiveDevice(false);
}

export function openPairDirectDevice() {
  receiveDevice(true);
}

function receiveDevice(direct: boolean) {
  if (
    !(direct ? directPairingOffered.value : pairingOffered.value) ||
    services === undefined ||
    pairing !== undefined ||
    fileId ||
    serverBusy.value
  ) {
    return;
  }
  if (direct && accountOwner.value !== "") return;
  if (serverScreen.value === "need-key" && grant !== undefined) {
    if (direct || !current()) {
      return;
    }
    importFor = grant.accountId;
  } else {
    if (!open("pair-scan")) {
      return;
    }
    importFor = "";
  }
  pairDirect.value = direct;
  serverScreen.value = "pair-scan";
  serverError.value = "";
  pairInput.value = "";
  pairServer.value = "";
  startScan();
}

function startScan() {
  if (scanner === undefined) {
    pairCamera.value = "unavailable";
    return;
  }
  const status = scanner.open();
  pairCamera.value = status.state;
  pairCameraReason.value = status.reason;
  pairPreview.value = status.preview;
  scanFrame = 0;
  scanCount = 0;
}

export function openCameraSettings() {
  if (scanner === undefined) {
    return;
  }
  const status = scanner.settings();
  pairCamera.value = status.state;
  pairCameraReason.value = status.reason;
}

/** The pasted code. */
export function submitPairCode() {
  if (
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "pair-scan" ||
    pairing !== undefined
  ) {
    return;
  }
  beginReceive(pairInput.value.trim());
}

function beginReceive(text: string) {
  const provider = services,
    selected = session,
    pairs = protocol;
  if (provider === undefined || selected === undefined) return;
  if (pairDirect.value) {
    const lan = directProtocol;
    if (lan === undefined || !lan.parse(text)?.sends) {
      serverError.value = "pair";
      return;
    }
    stopScan();
    pairInput.value = "";
    serverError.value = "";
    // A LAN endpoint is neither a recovery node nor a sync permission.
    pairedNode = "";
    paired = undefined;
    pairing = lan.start({
      mode: "scan", code: text, store: selected.store, keys: provider.keys,
      now: provider.now, current: selected.current,
      deliver: (key) => {
        paired = key;
        return true;
      }
    });
    showPairing(pairing.snapshot());
    return;
  }
  if (pairs === undefined) return;
  const code = pairs.parse(text);
  // A sign-in pairs through its node. Account entry accepts any node this
  // device already uses; one that only the code names is shown first.
  const signingIn = importFor !== "" && grant !== undefined;
  if (
    !signingIn &&
    code !== undefined &&
    code.sends &&
    profile.value.nodes.indexOf(code.server) < 0 &&
    pairServer.value !== code.server
  ) {
    stopScan();
    serverError.value = "";
    pairInput.value = text;
    pairServer.value = code.server;
    return;
  }
  const origin =
    importFor !== "" && grant !== undefined
      ? grant.origin
      : code !== undefined
        ? code.server
        : preferredNode();
  const bound = pairs.bound(origin, provider.transport);
  // Only a code from a device that sends its account, for this exact node.
  if (code === undefined || !code.sends || code.server !== origin || bound === undefined) {
    serverError.value = "pair-code";
    return;
  }
  stopScan();
  pairInput.value = "";
  pairServer.value = "";
  serverError.value = "";
  paired = undefined;
  pairedNode = origin;
  pairRefused = false;
  pairing = pairs.start(
    {
      mode: "scan",
      code: text,
      origin,
      store: selected.store,
      keys: provider.keys,
      now: provider.now,
      current: selected.current,
      deliver: (recovery: Recovery) => {
        // Only the verified account's key continues this sign-in.
        if (importFor !== "" && recovery.keys.accountId !== importFor) {
          pairRefused = true;
          return false;
        }
        paired = recovery;
        return true;
      }
    },
    bound
  );
  showPairing(pairing.snapshot());
}

/** Confirm after comparing the six digits: the sender sends, the receiver
 * accepts the account it received. */
export function confirmPairing() {
  const active = pairing;
  if (active === undefined || !current() || serverBusy.value) {
    return;
  }
  showPairing(active.confirm());
}

/** Back from pairing to the need-key screen of a sign-in, or to scanning. */
export function backFromPairing() {
  if (serverBusy.value) {
    return;
  }
  stopPairing();
  serverError.value = "";
  if (importFor !== "" && grant !== undefined) {
    serverScreen.value = "need-key";
    return;
  }
  cancelAccount();
}

function showPairing(snapshot: PairingSnapshot): boolean {
  const changed =
    pairState.value !== snapshot.state ||
    pairCode.value !== snapshot.code ||
    pairComparison.value !== snapshot.comparison;
  pairCode.value = snapshot.code;
  pairComparison.value = snapshot.comparison;
  pairState.value = snapshot.state;
  if (snapshot.state === "error" || snapshot.state === "completed") {
    pairLeaving.value = false;
    if (pairDirect.value && pairing !== undefined) {
      drainDirect(pairing, snapshot);
      pairing = undefined;
    }
  }
  if (snapshot.state === "error") {
    const direct = pairDirect.value,
      refused = pairRefused,
      receiving = serverScreen.value === "pair-scan";
    pairing = undefined;
    fail(refused ? "wrong-key" : !direct && snapshot.error === "invalid-code" ? "pair-code" : "pair");
    if (receiving) {
      pairDirect.value = direct;
      if (importFor !== "" && grant !== undefined) {
        serverScreen.value = "need-key";
      } else {
        startScan();
      }
    }
    return true;
  }
  if (snapshot.state !== "completed") {
    return changed;
  }
  if (pairDirect.value && snapshot.role === "sender") {
    // Keep the digits visible until the other device has compared them.
    pairCode.value = "";
    return changed;
  }
  pairing = undefined;
  pairCode.value = "";
  pairComparison.value = "";
  pairState.value = "";
  if (snapshot.role === "sender") {
    serverNotice.value = "pair_sent";
    finished();
    return true;
  }
  const key = paired;
  paired = undefined;
  if (key !== undefined) {
    opened = key;
    useKey(key, pairedNode, false, pairDirect.value, true);
  }
  return true;
}

function pollScan(): boolean {
  const state = pairCamera.value;
  if (
    scanner === undefined ||
    (state !== "permission" && state !== "starting" && state !== "live")
  ) {
    return false;
  }
  const status = scanner.poll();
  let changed = status.state !== state || status.reason !== pairCameraReason.value;
  pairCamera.value = status.state;
  pairCameraReason.value = status.reason;
  if (status.state !== "live" || status.luma === undefined || status.frame === scanFrame) {
    if (status.state !== "live") {
      pairPreview.value = undefined;
    }
    return changed;
  }
  scanFrame = status.frame;
  pairPreview.value = status.preview;
  changed = true;
  // A few frames a second: each read may take three decoder passes.
  if (++scanCount % 3 !== 0) {
    return changed;
  }
  const lines = scanner.decode(status.luma).split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (pairDirect.value ? directProtocol?.parse(lines[i])?.sends : lines[i].startsWith("inbe-link:2:")) {
      beginReceive(lines[i]);
      break;
    }
  }
  return changed;
}

export function backToSignIn() {
  if (serverBusy.value) {
    return;
  }
  stopOperation();
  grant = undefined;
  opened = undefined;
  importFor = "";
  serverError.value = "";
  serverScreen.value = "sign-in";
}

function pollFile(provider: ServerServices): boolean {
  const result = provider.files.poll(fileId);
  if (result.state === "pending" || result.state === "started") {
    return false;
  }
  const mode = fileMode;
  fileId = 0;
  fileMode = "";
  exporting.value = false;
  if (result.state === "error") {
    fail(fileError(result.error, mode !== "import"));
    return true;
  }
  if (mode === "export") {
    if (result.state === "done") {
      serverNotice.value = "key_saved";
      markKeySaved(accountOwner.value);
    }
    cancelAccount();
    return true;
  }
  if (result.state === "cancelled") {
    if (serverScreen.value === "import") {
      cancelAccount();
    }
    return true;
  }
  fileRead(result);
  return true;
}

function handle(result: Result) {
  const finishedStep = step;
  operation = undefined;
  step = "";
  if (result.state === "cancelled") {
    fail("cancelled");
    return;
  }
  const error = result.state === "error" ? (result.error as string) : "";
  if (finishedStep === "capability") {
    if (error !== "") {
      fail("node");
    } else if (result.password !== true) {
      fail("unavailable");
    } else {
      const next = retry;
      retry = "";
      if (next === "verify") {
        startVerify();
      } else if (next === "prepare-enroll") {
        prepareEnroll();
      } else if (next === "change") {
        startChange();
      }
    }
    return;
  }
  if (finishedStep === "verify") {
    if (error !== "") {
      fail(error);
    } else {
      granted(result);
    }
    return;
  }
  if (finishedStep === "login") {
    if (result.state === "ready") {
      loggedIn(result.session as BoundSession);
      return;
    }
    const reason = typeof result.twoFactor === "string" ? result.twoFactor : "";
    if (twoFactor(reason, "login")) {
      return;
    }
    // The node refused the grant: it expired, was used or is for another
    // installation. The password has to be checked again.
    grant = undefined;
    opened = undefined;
    fail(result.code === 7 ? "expired" : "node", "sign-in");
    return;
  }
  if (finishedStep === "enroll") {
    if (result.state === "ready") {
      enrolled(result.session as BoundSession);
    } else if (!twoFactor(error, "enroll")) {
      fail(error, "sign-up");
    }
    return;
  }
  if (finishedStep === "change") {
    if (result.state === "changed") {
      changing = undefined;
      serverNotice.value = "password_changed";
      finished();
    } else if (!twoFactor(error, "change")) {
      fail(error, "change-password");
    }
    return;
  }
  if (finishedStep === "restore") {
    if (result.state !== "ready") {
      fail("node", "deleted");
      return;
    }
    const provider = services;
    if (provider !== undefined) {
      provider.session.value = result.session as BoundSession;
    }
    askedDeleted = "";
    deletedAccount.value = "";
    serverNotice.value = "account_restored";
    finished();
    return;
  }
  if (finishedStep === "delete") {
    deleteAnswered(result);
    return;
  }
  if (finishedStep === "open-copy") {
    if (result.state === "opened") {
      keyOpened(result.recovery as Recovery);
    } else {
      restoreOrigin = "";
      restoreName = "";
      const known = copyErrors[error];
      fail(known !== undefined ? known : "node", "restore");
    }
    return;
  }
  if (finishedStep === "open-key") {
    if (result.state === "opened") {
      keyOpened(result.recovery as Recovery);
    } else {
      fail(error === "password" ? "file-password" : "format");
    }
  }
}

/** Advances the active step; returns true when the screen should redraw. */
/** pollServer() has work on every frame while this is true. */
export function serverPumping(): boolean {
  return (
    revoking !== undefined ||
    draining.length > 0 ||
    pairingClosing !== undefined ||
    accountAction.value === "server"
  );
}

export function pollServer(): boolean {
  const provider = services;
  if (provider === undefined) {
    return false;
  }
  if (revoking !== undefined) {
    const result = revoking.poll() as Result;
    if (result.state !== "pending" || ++revokeSteps > operationLimit * 100) {
      if (result.state === "pending") {
        revoking.cancel();
      }
      revoking = undefined;
      serverNotice.value = result.state === "done" ? "signed_out" : "signed_out_offline";
      return true;
    }
  }
  for (let i = draining.length - 1; i >= 0; i--) {
    if (!(draining[i].poll() as LanPairingSnapshot).open) draining.splice(i, 1);
  }
  if (pairingClosing !== undefined) {
    pairingClosing.poll();
    if (++closingSteps > operationLimit) {
      pairingClosing = undefined;
    }
  }
  if (pollPasswordStatus(provider)) {
    return true;
  }
  const owner = accountOwner.value,
    origin = preferredNode();
  if (owner !== followedOwner || origin !== followedOrigin) {
    followedOwner = owner;
    followedOrigin = origin;
    followServer(owner);
  }
  if (accountAction.value !== "server") {
    return false;
  }
  if (!current()) {
    return true;
  }
  if (fileId) {
    if (fileMode === "export" && accountOwner.value !== session?.owner) {
      fail("changed");
      return true;
    }
    return pollFile(provider);
  }
  if (pinOperation !== undefined) {
    return pollPin();
  }
  if (pairing !== undefined) {
    return showPairing(pairing.poll());
  }
  if (serverScreen.value === "pair-scan" && pollScan()) {
    return true;
  }
  if (pendingWrite !== undefined) {
    if (!pendingWrite.write()) {
      return false;
    }
    pendingWrite = undefined;
    if (step === "saving-enroll") {
      step = "";
      startEnroll();
    }
    return true;
  }
  if (
    step === "client-verify" ||
    step === "client-enroll" ||
    step === "client-change" ||
    step === "client-restore"
  ) {
    const waiting = step;
    step = "";
    if (waiting === "client-verify") {
      startVerify();
    } else if (waiting === "client-enroll") {
      startEnroll();
    } else if (waiting === "client-restore") {
      startRestore();
    } else {
      startChange();
    }
    return true;
  }
  if (operation === undefined) {
    return false;
  }
  const result = operation.poll() as Result;
  if (result.state === "pending") {
    return false;
  }
  handle(result);
  return true;
}

// ---- Device PIN -------------------------------------------------------------

export function openUnlock() {
  if (open("unlock")) {
    afterUnlock = "";
  }
}

export function openPin() {
  if (open(pinEnabled.value ? "pin-change" : "pin-setup")) {
    afterUnlock = "";
    pinLimitInput.value = pinEnabled.value ? pinLimit.value : 0;
  }
}

function pinChange(start: () => AccountOperation, done: () => void) {
  serverBusy.value = true;
  serverError.value = "";
  pinOperation = { change: start(), done };
  pollPin();
}

function pollPin(): boolean {
  const active = pinOperation;
  if (active === undefined) {
    return false;
  }
  const changed = active.change.poll();
  if (changed === undefined) {
    return false;
  }
  pinOperation = undefined;
  pinInput.value = "";
  pinNewInput.value = "";
  pinConfirmInput.value = "";
  const next = serverScreen.value === "pin-change" ? "pin-change" : afterUnlock,
    picker = exportPicker;
  refreshAccount();
  followPin(accountOwner.value);
  if (!changed.ok) {
    serverBusy.value = false;
    if (changed.error === "pin-locked") {
      serverNotice.value = "pin_locked";
      finished();
      return true;
    }
    // A wrong PIN locks an unlocked account, which closes every page. Ask again
    // and go on afterwards with what was wanted.
    if (accountLocked.value && session === undefined && open("unlock")) {
      afterUnlock = next;
      exportPicker = picker;
    }
    serverError.value = changed.error;
    return true;
  }
  active.done();
  return true;
}

export function submitPinSetup() {
  const selected = session;
  if (selected === undefined || !current() || serverBusy.value || serverScreen.value !== "pin-setup") {
    return;
  }
  if (!validPin(pinNewInput.value)) {
    serverError.value = "pin-format";
    return;
  }
  if (pinNewInput.value !== pinConfirmInput.value) {
    serverError.value = "pin-mismatch";
    return;
  }
  if (pinLimitInput.value && keyReminder.value) {
    serverError.value = "pin-backup";
    return;
  }
  const next = pinNewInput.value,
    owner = selected.owner;
  pinChange(
    () => selected.store.setPin(owner, next, pinLimitInput.value),
    () => {
      serverNotice.value = "pin_set";
      finished();
    }
  );
}

export function submitPinChange() {
  const selected = session;
  if (selected === undefined || !current() || serverBusy.value || serverScreen.value !== "pin-change") {
    return;
  }
  const entered = pinInput.value;
  const onlyLimit = pinNewInput.value === "" && pinConfirmInput.value === "" &&
    pinLimitInput.value !== pinLimit.value;
  const next = onlyLimit ? entered : pinNewInput.value;
  if (!onlyLimit && !validPin(next)) {
    serverError.value = "pin-format";
    return;
  }
  if (!onlyLimit && next !== pinConfirmInput.value) {
    serverError.value = "pin-mismatch";
    return;
  }
  if (pinLimitInput.value && keyReminder.value) {
    serverError.value = "pin-backup";
    return;
  }
  pinChange(
    () => selected.store.changePin(entered, next, pinLimitInput.value),
    () => {
      if (!onlyLimit) serverNotice.value = "pin_changed";
      finished();
    }
  );
}

export function disablePin() {
  const selected = session;
  if (selected === undefined || !current() || serverBusy.value || serverScreen.value !== "pin-change") {
    return;
  }
  const entered = pinInput.value;
  pinChange(
    () => selected.store.disablePin(entered),
    () => {
      serverNotice.value = "pin_off";
      finished();
    }
  );
}

export function submitUnlock() {
  const selected = session,
    provider = services;
  if (
    selected === undefined ||
    provider === undefined ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "unlock"
  ) {
    return;
  }
  const entered = pinInput.value;
  const next = afterUnlock,
    picker = exportPicker;
  pinChange(
    () => selected.store.unlock(entered),
    () => {
      serverBusy.value = false;
      refreshAccount();
      if (next === "grant" && grant !== undefined) {
        const key = keyFor(grant.accountId);
        if (key === undefined) {
          serverScreen.value = "need-key";
          return;
        }
        startGrantLogin(key);
        return;
      }
      // Unlocking a locked account closed the page: open the next one afresh.
      if ((next === "pair" || next === "pair-direct") && open("pair-show")) {
        afterUnlock = "";
        startShow(next === "pair-direct");
        return;
      }
      if (next === "delete") {
        afterUnlock = "";
        if (serverScreen.value === "unlock" || open("delete")) {
          originText.value = preferredNode();
          serverScreen.value = "delete";
        }
        return;
      }
      if (next === "export" && picker !== undefined && open("")) {
        exportPicker = undefined;
        afterUnlock = "";
        saveKey(provider, picker);
        return;
      }
      if (next === "pin-change") {
        afterUnlock = "";
        openPin();
        return;
      }
      finished();
    }
  );
}

/** Forgotten PIN: the owner's key file replaces the protected key. */
// Says what a forgotten PIN takes, before anything opens or changes.
export function forgotPin() {
  const selected = session;
  if (selected === undefined || !current() || serverBusy.value) {
    return;
  }
  const owner = selected.store.pin().owner;
  if (owner === "") {
    return;
  }
  afterUnlock = "recover";
  importFor = owner;
  pinInput.value = "";
  serverScreen.value = "pin-recovery";
  serverError.value = "";
}

export function openPinRecovery(picker: Picker) {
  const provider = services;
  if (
    provider === undefined ||
    !current() ||
    serverBusy.value ||
    serverScreen.value !== "pin-recovery"
  ) {
    return;
  }
  serverError.value = "";
  const started = provider.files.openText(picker, 17663);
  if (started.state === "started") {
    fileId = started.id;
    fileMode = "import";
  } else if (started.state === "error") {
    serverError.value = fileError(started.error, false);
  }
}

function recoverPin(recovery: Recovery) {
  const selected = session;
  if (selected === undefined) {
    return;
  }
  if (recovery.keys.accountId !== importFor) {
    serverScreen.value = "pin-recovery";
    serverError.value = "wrong-key";
    return;
  }
  pinChange(
    () => selected.store.recoverPin(recovery),
    () => {
      serverNotice.value = "pin_off";
      finished();
    }
  );
}

export function dismissNotice() {
  serverNotice.value = "";
}

// Sign-in and enrollment on another server make it the preferred node.
function preferNode(origin: string) {
  editNodes((value) => chooseNode(value, origin, false));
}

