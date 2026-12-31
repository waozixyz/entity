// End-to-end account management against private Mesh nodes. Run only inside
// an isolated network namespace with a disposable node at 127.0.0.1:8930
// (passwords on) and 127.0.0.1:8931 (passwords off); see
// tests/account-node.sh. Synthetic identities only.
import { print, randomId } from "ziran";
import { start, poll, cancel } from "ziran/argon2id/derive";
import type { Picker, Result as FileResult } from "ziran/files/text";
import { start as startHttp, poll as pollHttp, cancel as cancelHttp } from "ziran/http/text";
import type { Result as HttpResult } from "ziran/http/text";
import { hmacSha1 } from "ziran/crypto/hmac";
import { clientIdentity } from "ziran/mesh/client-id";
import type { BoundSession } from "ziran/mesh/login";
import type { AccountKeys } from "ziran/mesh/keys";
import { readRecovery } from "ziran/mesh/recovery";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import type { RemovableDocuments } from "ziran/storage/documents";
import { now } from "ziran/time/time";
import { accountStore } from "./account/store";
import { accountLogin, deletedAccount } from "./account/deleted";
import { editNodes } from "./profile/state";
import { startOnlineBackupSave } from "./account/encrypted/backup-online";
import type { OnlineSaveResult } from "./account/encrypted/backup-online";
import { startSealBackup } from "./account/encrypted/backup-operation";
import type { BackupOperation, BackupResult } from "./account/encrypted/backup-operation";
import { startPairing } from "./account/pairing/api";
import type { PairingOperation } from "./account/pairing/api";
import { boundTransport } from "./account/pairing/bound";
import { parseCode } from "./account/pairing/protocol";
import type { AccountStore } from "./account/store";
import {
  accountOwner,
  accountStatus,
  allowGuestDew,
  connectAccounts,
  openGuestDew,
  pollAccounts,
  syncScope
} from "./account/state";
import { accountTemporary } from "./account/temporary";
import {
  confirmImport,
  confirmPairing,
  confirmSignOut,
  openAddDevice,
  openPairDevice,
  openRestore,
  pairCode,
  pairComparison,
  pairInput,
  pairServer,
  pairState,
  submitPairCode,
  connectServer,
  exportKey,
  importKey,
  importedId,
  keyPasswordInput,
  clearCreationReminder,
  dismissKeyReminder,
  enrolledHere,
  offerPairing,
  pairedUnknown,
  settingPassword,
  keyReminder,
  keyReminderOpen,
  nameText,
  newPasswordInput,
  openChangePassword,
  openSignIn,
  askDeleted,
  confirmDeleteAccount,
  confirmRestoreAccount,
  keepDeleted,
  openDeleteAccount,
  openSignOut,
  openDewSignUp,
  openSignUp,
  originText,
  passwordInput,
  pollServer,
  serverBusy,
  serverError,
  serverNotice,
  serverScreen,
  submitChangePassword,
  submitKeyPassword,
  submitRestore,
  submitSignIn,
  submitSignUp,
  wantDeviceKey
} from "./account/server";

const keys = { generate, publicKey, sign, verify };
const origin = "http://127.0.0.1:8930";
const oldOrigin = "http://127.0.0.1:8931";
const transport = { start: startHttp, poll: pollHttp, cancel: cancelHttp };

function check(value: boolean, message: string): void {
  if (!value) {
    throw new Error(message);
  }
}

function notice(): string {
  return serverNotice.value;
}

function errorText(): string {
  return serverError.value;
}

// Writes to names starting with lagging become readable only some reads
// later, as with the storage service, which settles writes asynchronously.
function memory(lagging = ""): RemovableDocuments & { files: { [name: string]: string } } {
  const files: { [name: string]: string } = {};
  const queued: { name: string; text: string; reads: number }[] = [];
  const settled = { done: () => true, failed: () => false, conflict: () => false };
  const conflicted = { done: () => false, failed: () => false, conflict: () => true };
  function matches(name: string, expected: { missing?: boolean; text?: string }) {
    const present = Object.prototype.hasOwnProperty.call(files, name);
    return expected.missing === true ? !present : present && files[name] === expected.text;
  }
  return {
    files,
    ready: () => true,
    failed: () => false,
    read: (name: string) => {
      for (let i = queued.length - 1; i >= 0; i--) {
        if (--queued[i].reads <= 0) {
          files[queued[i].name] = queued[i].text;
          queued.splice(i, 1);
        }
      }
      return Object.prototype.hasOwnProperty.call(files, name)
        ? { ok: true, missing: false, text: files[name] }
        : { ok: true, missing: true, text: "" };
    },
    write: (name: string, text: string) => {
      files[name] = text;
      return settled;
    },
    remove: (name: string) => {
      delete files[name];
      return settled;
    },
    writeIf: (name: string, text: string, expected: { missing?: boolean; text?: string }) => {
      if (!matches(name, expected)) {
        return conflicted;
      }
      if (lagging !== "" && name.startsWith(lagging)) {
        const entry = { name, text, reads: 200 };
        queued.push(entry);
        return {
          done: () => queued.indexOf(entry) < 0,
          failed: () => false,
          conflict: () => false
        };
      }
      files[name] = text;
      return settled;
    },
    removeIf: (name: string, expected: { missing?: boolean; text?: string }) => {
      if (!matches(name, expected)) {
        return conflicted;
      }
      delete files[name];
      return settled;
    }
  };
}

let nextOpen = "",
  saved = "";
const pickerResults: FileResult[] = [];
const files = {
  openText: (_: Picker): FileResult => {
    pickerResults.push({ state: "done", name: "entity-key.key", text: nextOpen });
    return { state: "started", id: pickerResults.length };
  },
  saveText: (_: Picker, name: string, text: string): FileResult => {
    saved = text;
    pickerResults.push({ state: "done", name, text: "" });
    return { state: "started", id: pickerResults.length };
  },
  poll: (id: number): FileResult => pickerResults[id - 1],
  cancel: (id: number): FileResult => {
    pickerResults[id - 1] = { state: "cancelled" };
    return { state: "cancelled" };
  }
};
const picker = { title: "t", confirm: "c", cancel: "x", types: [] };

interface Device {
  storage: RemovableDocuments & { files: { [name: string]: string } };
  store: AccountStore;
  session: { value?: BoundSession };
}

function device(lagging = ""): Device {
  const storage = memory(lagging);
  return { storage, store: accountStore(storage, keys), session: {} };
}

function use(target: Device) {
  connectAccounts(target.store);
  connectServer({
    storage: target.storage,
    transport,
    derivation: { start, poll, cancel },
    fileDerivation: { start, poll, cancel },
    keys,
    random: randomId,
    client: clientIdentity(target.storage, randomId).poll,
    session: target.session,
    now,
    files
  });
  settle();
}

function settle() {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    pollAccounts();
    pollServer();
    if (!serverBusy.value && accountStatus.value === "ok") {
      pollAccounts();
      pollServer();
      if (!serverBusy.value) {
        return;
      }
    }
  }
  throw new Error("flow did not settle at " + serverScreen.value);
}

// The other device of a pairing runs the pairing API on its own store.
function pairWith(target: Device, mode: "show" | "scan", code: string): PairingOperation {
  return startPairing(
    { mode, code, origin, store: target.store, keys, now, current: () => true },
    boundTransport(origin, transport) as typeof transport
  );
}

function exchange(other: PairingOperation, until: () => boolean, what: string) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (until()) {
      return;
    }
    other.poll();
    pollAccounts();
    pollServer();
  }
  throw new Error(what + ": " + pairState.value + " / " + JSON.stringify(other.snapshot()));
}

function form(open: () => void, at: string, name: string, password: string) {
  open();
  originText.value = at;
  nameText.value = name;
  passwordInput.value = password;
}

export function main(): void {
  const username = "e2e_" + randomId().slice(0, 8);
  const a = device(),
    b = device();
  // Device A creates the account; the password has spaces and Unicode.
  use(a);
  form(openSignUp, origin, username, " Grüße 🌱 ");
  submitSignUp();
  settle();
  check(errorText() === "", "sign-up: " + errorText());
  const owner = accountOwner.value;
  check(owner.length === 64, "account selected");
  check(a.session.value !== undefined && a.session.value.value.alias === username, "alias");
  check(keyReminder.value && keyReminderOpen.value, "creation offers key export");
  dismissKeyReminder();
  wantDeviceKey();
  check(!keyReminderOpen.value, "dismissal survives another frame");
  clearCreationReminder();
  wantDeviceKey();
  check(!keyReminderOpen.value && keyReminder.value, "reopening preserves only the backup requirement");
  use(a);
  wantDeviceKey();
  check(!keyReminderOpen.value && keyReminder.value, "existing account on restart");
  // Retrying the same name from another identity collides.
  use(b);
  form(openSignUp, origin, username, "other");
  submitSignUp();
  settle();
  check(errorText() === "username-taken", "collision: " + errorText());
  check(accountOwner.value === "", "collision keeps device B empty");
  // A changes the password; export the key for device B.
  use(a);
  wantDeviceKey();
  check(!keyReminderOpen.value && keyReminder.value, "switching back does not prompt");
  openChangePassword();
  passwordInput.value = " Grüße 🌱 ";
  newPasswordInput.value = "x";
  submitChangePassword();
  settle();
  check(notice() === "password_changed", "change: " + errorText());
  exportKey(picker);
  settle();
  check(readRecovery(saved, keys).ok, "exported key");
  // Device B: the old password fails, the new one needs the key.
  use(b);
  form(openSignIn, origin, username, " Grüße 🌱 ");
  submitSignIn();
  settle();
  check(errorText() === "password", "old password: " + errorText());
  form(openSignIn, origin, username, "x");
  submitSignIn();
  settle();
  check(serverScreen.value === "need-key", "needs key: " + errorText());
  check(accountOwner.value === "" && syncScope() === undefined, "grant alone opens nothing");
  nextOpen = saved;
  importKey(picker);
  settle();
  check(importedId.value === owner, "file for this account");
  confirmImport();
  settle();
  check(errorText() === "", "login with grant: " + errorText());
  check(accountOwner.value === owner, "device B signed in");
  check(b.session.value !== undefined, "device B session");
  check(!keyReminder.value, "a key file sign-in needs no reminder");
  use(b);
  // The public ID also works as a sign-in name.
  form(openSignIn, origin, owner.toUpperCase(), "x");
  submitSignIn();
  settle();
  check(errorText() === "", "ID sign-in: " + errorText());
  wantDeviceKey();
  check(!keyReminderOpen.value, "sign-in does not prompt");
  // Sign out on B: its session is revoked, the key stays.
  const token = (b.session.value as BoundSession).value.token;
  openSignOut();
  confirmSignOut();
  settle();
  const deadline = Date.now() + 20000;
  while (notice() !== "signed_out" && notice() !== "signed_out_offline" && Date.now() < deadline) {
    pollServer();
  }
  check(notice() === "signed_out", "online sign-out: " + notice());
  check(accountOwner.value === "" && b.store.retained(owner) !== undefined, "key retained");
  check(token !== "", "had a session");
  offerPairing({ start: startPairing, bound: boundTransport, parse: parseCode });
  // Pairing through the node's link relay. Device D signs in with the
  // password and receives the key from device A instead of a file.
  const d = device();
  use(d);
  form(openSignIn, origin, username, "x");
  submitSignIn();
  settle();
  check(serverScreen.value === "need-key", "D needs the key: " + errorText());
  openPairDevice();
  const fromA = pairWith(a, "show", "");
  check(fromA.snapshot().state === "pending", "A shows a code: " + fromA.snapshot().error);
  pairInput.value = fromA.snapshot().code;
  submitPairCode();
  check(errorText() === "" && pairComparison.value.length === 6, "D shows digits: " + errorText());
  exchange(fromA, () => fromA.snapshot().state === "confirmation-ready", "A digits");
  check(fromA.snapshot().comparison === pairComparison.value, "same digits on A and D");
  fromA.confirm();
  exchange(fromA, () => pairState.value === "received", "D receives");
  confirmPairing();
  settle();
  check(errorText() === "", "D login: " + errorText());
  check(accountOwner.value === owner && d.session.value !== undefined, "D signed in with A's key");
  // Device D adds an empty device E through the controller.
  const e = device();
  openAddDevice();
  check(serverScreen.value === "pair-show" && pairCode.value !== "", "D shows a code");
  const toE = pairWith(e, "scan", pairCode.value);
  exchange(toE, () => pairState.value === "confirmation-ready", "D digits");
  check(toE.snapshot().comparison === pairComparison.value, "same digits on D and E");
  confirmPairing();
  exchange(toE, () => toE.snapshot().state === "received", "E receives");
  check(notice() === "pair_sent", "D sent: " + notice());
  toE.confirm();
  exchange(toE, () => toE.snapshot().state === "completed", "E imports");
  const onE = e.store.read();
  check(onE.ok && onE.keys !== undefined && onE.keys.accountId === owner, "E has the account");
  // A fresh device F pairs the same password-protected account through the
  // app's own receiving path. The key proves the account, not its password,
  // and pairing asks the node nothing, so F offers no password action until
  // a sign-in proves one.
  const toF = pairWith(d, "show", "");
  check(toF.snapshot().code !== "" && toF.snapshot().state === "pending", "D shows a code to F");
  const f = device();
  use(f);
  openPairDevice();
  check(serverScreen.value === "pair-scan", "F scans");
  pairInput.value = toF.snapshot().code;
  submitPairCode();
  check(pairServer.value === origin, "F sees which server first: " + pairServer.value);
  submitPairCode();
  check(errorText() === "" && pairComparison.value.length === 6, "F shows digits");
  exchange(toF, () => toF.snapshot().state === "confirmation-ready", "D digits for F");
  check(toF.snapshot().comparison === pairComparison.value, "same digits on D and F");
  toF.confirm();
  exchange(toF, () => pairState.value === "received", "F receives");
  confirmPairing();
  settle();
  check(errorText() === "", "F pairing: " + errorText());
  check(accountOwner.value === owner, "F holds the account");
  // Pairing asks the node nothing, so F knows no password status and offers
  // no password action: not Set a password (the node would refuse it, the
  // account already has one) and not Change password (it might have none).
  check(
    !enrolledHere.value && pairedUnknown.value,
    "a paired screen offers no password action"
  );
  openSignUp();
  check(serverScreen.value === "", "Set a password stays closed");
  // Signing in proves the password and opens the actions it backs. The
  // account's password is "x" since A changed it.
  form(openSignIn, origin, username, "x");
  submitSignIn();
  settle();
  check(errorText() === "", "F signs in: " + errorText());
  check(
    enrolledHere.value && !pairedUnknown.value,
    "a sign-in proves the password"
  );
  wantDeviceKey();
  check(keyReminder.value && !keyReminderOpen.value, "paired sign-in without a saved file stays quiet");
  openChangePassword();
  check(serverScreen.value === "change-password", "Change password follows");
  serverScreen.value = "";
  // An old node keeps local state and offers no password.
  const c = device();
  use(c);
  form(openSignUp, oldOrigin, "old_" + username.slice(4), "pw");
  submitSignUp();
  settle();
  check(errorText() === "unavailable", "old node: " + errorText());
  check(c.storage.files["account-enrollment.json"] === undefined, "nothing pending");
  print("PASS Entity account management on a private node");
  serverCopies();
  print("PASS Entity server copy restore on a private node");
  passwordForKeyOnly();
  print("PASS Entity password for a key-only account on a private node");
  guestBecomesAccount();
  print("PASS Entity guest with Dew becomes an account on a private node");
  deleteAccounts();
  print("PASS Entity account deletion on a private node");
}

// A login in the background is refused and changes nothing; the person restores.
function restoresOnlyWhenAsked() {
  const username = "back_" + randomId().slice(0, 8);
  const a = device();
  use(a);
  form(openSignUp, origin, username, "pw");
  submitSignUp();
  settle();
  const owner = accountOwner.value;
  const read = a.store.read();
  const held = (read as { keys: AccountKeys }).keys;
  deleteSelected("to restore");
  const b = device();
  use(b);
  const change = b.store.select(held, {
    expectedOwner: "",
    keepProfile: false,
    created: false,
    node: origin
  });
  while (change.poll() === undefined) {}
  use(b);
  check(!askDeleted(), "nothing to ask yet");
  const refusedLogin = () => {
    const login = accountLogin(
      {
        origin,
        identity: {
          accountId: owner,
          publicKey: held.publicKey,
          clientId: randomId(),
          restore: false
        },
        sign: (message) => {
          const signed = keys.sign(held.privateKey, message);
          return signed.ok ? signed.signature : undefined;
        },
        now
      },
      transport
    );
    const deadline = Date.now() + 15000;
    while (login.poll().state === "pending" && Date.now() < deadline) {}
    check(login.poll().state === "error", "a background login is refused");
    check(deletedAccount.value === owner, "and says why");
  };
  refusedLogin();
  refusedLogin();
  check(askDeleted() && serverScreen.value === "deleted", "asks the person");
  confirmRestoreAccount();
  settle();
  check(notice() === "account_restored", "restored: " + notice() + errorText());
  const back = b.session.value as BoundSession;
  check(back.value.alias === username, "with its name: " + back.value.alias);
  check(deletedAccount.value === "" && accountOwner.value === owner, "and goes on");
  // The other answer signs out and leaves it deleted.
  deleteSelected("again");
  const c = device();
  use(c);
  const other = c.store.select(held, {
    expectedOwner: "",
    keepProfile: false,
    created: false,
    node: origin
  });
  while (other.poll() === undefined) {}
  use(c);
  refusedLogin();
  check(askDeleted(), "asks again after a new deletion");
  keepDeleted();
  settle();
  check(accountOwner.value === "" && c.store.retained(owner) !== undefined, "signed out");
  deletedAccount.value = "";
  serverNotice.value = "";
}

function deleteSelected(what: string) {
  serverNotice.value = "";
  openDeleteAccount();
  check(serverScreen.value === "delete", what + ": the question");
  confirmDeleteAccount();
  settle();
  check(notice() === "account_deleted", what + ": " + notice() + " " + errorText());
}

// The node really deletes: the name is free to nobody's key, the old password
// opens nothing, and a second request finds no account and still finishes.
function deleteAccounts() {
  const username = "del_" + randomId().slice(0, 8);
  const a = device();
  use(a);
  form(openSignUp, origin, username, "pw");
  submitSignUp();
  settle();
  check(errorText() === "", "sign-up: " + errorText());
  const owner = accountOwner.value;
  const token = (a.session.value as BoundSession).value.token;
  const key = a.store.read();
  check(key.ok && key.keys !== undefined, "the key before");
  deleteSelected("named");
  check(accountOwner.value === "" && a.store.retained(owner) === undefined, "key gone");
  const old = request("/api/v1/sync/logout", token, "{}");
  check(old.status === 401, "the session ended: " + old.status);
  form(openSignIn, origin, username, "pw");
  submitSignIn();
  settle();
  check(errorText() === "password", "the password opens nothing: " + errorText());
  // Another device still holds the key; the node has no such account any more.
  const b = device();
  use(b);
  const change = b.store.select((key as { keys: AccountKeys }).keys, {
    expectedOwner: "",
    keepProfile: false,
    created: false,
    node: origin
  });
  while (change.poll() === undefined) {}
  pollAccounts();
  use(b);
  check(accountOwner.value === owner, "device B holds the key");
  deleteSelected("already deleted");
  check(accountOwner.value === "", "device B is empty");
  restoresOnlyWhenAsked();
  // An account without a name that the node never saw.
  const c = device();
  use(c);
  const made = c.store.createTemporary("");
  while (made.poll() === undefined) {}
  use(c);
  check(accountOwner.value !== "", "unnamed account");
  editNodes((value) => {
    value.nodes = [origin];
    value.preferred = 0;
    return true;
  });
  settle();
  deleteSelected("unnamed");
  check(accountOwner.value === "", "unnamed account gone");
}

function sealed(operation: BackupOperation): BackupResult {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const result = operation.poll();
    if (result.state !== "pending") {
      return result;
    }
  }
  operation.cancel();
  throw new Error("sealing did not finish");
}

function request(path: string, token: string, body: string): { status: number; body: string } {
  const started = startHttp({
    url: origin + path,
    method: "POST",
    headers: [
      { name: "Authorization", value: "Bearer " + token },
      { name: "Content-Type", value: "application/json" }
    ],
    body,
    timeout: 10000,
    maxBytes: 65536
  });
  check(started.state === "started", "request " + path);
  const id = (started as { id: number }).id;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const result: HttpResult = pollHttp(id);
    if (result.state === "done") {
      return { status: result.status, body: result.body };
    }
    check(result.state === "pending", path + ": " + JSON.stringify(result));
  }
  cancelHttp(id);
  throw new Error("request timed out: " + path);
}

// RFC 6238 with SHA-1, six digits and 30-second steps, as the node checks it.
function totp(secret: string, step: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const key: number[] = [];
  let buffer = 0,
    bits = 0;
  for (let i = 0; i < secret.length; i++) {
    const value = alphabet.indexOf(secret.charAt(i));
    if (value < 0) {
      continue;
    }
    buffer = ((buffer << 5) | value) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key.push((buffer >> bits) & 255);
    }
  }
  const counter = [0, 0, 0, 0, (step >>> 24) & 255, (step >>> 16) & 255, (step >>> 8) & 255, step & 255];
  const digest = hmacSha1(key, counter);
  check(digest !== undefined && digest.length === 20, "hmac");
  const mac = digest as number[];
  const offset = mac[19] & 15;
  const number =
    (((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3]) %
    1000000;
  return ("00000" + number).slice(-6);
}

function stored(target: Device): { keys: AccountKeys; context: string } {
  const selected = target.store.read();
  if (!selected.ok || selected.keys === undefined) {
    throw new Error("no account on this device");
  }
  return { keys: selected.keys, context: selected.context };
}

// The 2.2.0 server copy: sealed with the copy password, saved for the account.
function saveServerCopy(target: Device, password: string): string {
  const selected = stored(target);
  const account = selected.keys;
  const result = sealed(
    startSealBackup(selected, password, { start, poll, cancel }, randomId, true)
  );
  check(result.state === "sealed", "sealed copy: " + JSON.stringify(result));
  const copy = result as { state: "sealed"; text: string; verifier?: string };
  check(copy.verifier !== undefined, "copy verifier");
  const saving = startOnlineBackupSave(
    {
      origin,
      keys: account,
      provider: keys,
      client: clientIdentity(target.storage, randomId).poll,
      now,
      current: () => true,
      twoFactor: "",
      session: target.session,
      text: copy.text,
      verifier: copy.verifier as string
    },
    transport
  );
  const deadline = Date.now() + 30000;
  let saved: OnlineSaveResult = { state: "pending" };
  while (saved.state === "pending" && Date.now() < deadline) {
    saved = saving.poll();
  }
  check(saved.state === "saved", "server copy saved: " + JSON.stringify(saved));
  return account.accountId;
}

function restore(at: string, name: string, password: string) {
  openSignIn();
  check(serverScreen.value === "sign-in", "sign-in open");
  openRestore();
  check(serverScreen.value === "restore", "restore from sign-in");
  check(passwordInput.value === "", "restore never reuses the sign-in password");
  originText.value = at;
  nameText.value = name;
  passwordInput.value = password;
  submitRestore();
  settle();
}

function serverCopies() {
  const copyPassword = "Kopie 🌱 2.2.0",
    signInPassword = "server sign-in";
  const name = "copy_" + randomId().slice(0, 8);
  // The account and its copy as Entity 2.2.0 left them.
  const old = device();
  use(old);
  form(openSignUp, origin, name, signInPassword);
  submitSignUp();
  settle();
  check(errorText() === "", "copy account: " + errorText());
  const owner = saveServerCopy(old, copyPassword);
  // A password key file as 2.2.0 exported it.
  const file = sealed(
    startSealBackup(
      stored(old),
      copyPassword,
      { start, poll, cancel },
      randomId,
      false
    )
  );
  check(file.state === "sealed", "sealed file");
  // The account turns on two-factor sign-in afterwards.
  const token = (old.session.value as BoundSession).value.token;
  const setup = request("/api/v1/account/2fa/totp/setup", token, "{}");
  check(setup.status === 200, "2fa setup: " + setup.status);
  const secret = String((JSON.parse(setup.body) as { secret: string }).secret);
  const confirmed = request(
    "/api/v1/account/2fa/totp/confirm",
    token,
    JSON.stringify({ code: totp(secret, Math.floor(Date.now() / 1000 / 30)) })
  );
  check(confirmed.status === 200, "2fa confirm: " + confirmed.status + " " + confirmed.body);
  // An empty device shows no key file reminder while signed out.
  const fresh = device();
  use(fresh);
  check(!keyReminder.value, "no reminder while signed out");
  // The server sign-in password is not the copy password.
  restore(origin, name, signInPassword);
  check(errorText() === "password", "wrong copy password: " + errorText());
  check(accountOwner.value === "" && serverScreen.value === "restore", "nothing opened");
  // A name without an account answers exactly like a wrong password.
  restore(origin, "none_" + randomId().slice(0, 8), copyPassword);
  check(errorText() === "password", "no account: " + errorText());
  // An account without a copy answers the same way.
  const plain = "plain_" + randomId().slice(0, 8);
  const other = device();
  use(other);
  form(openSignUp, origin, plain, signInPassword);
  submitSignUp();
  settle();
  check(errorText() === "", "plain account: " + errorText());
  use(fresh);
  restore(origin, plain, signInPassword);
  check(errorText() === "password", "no copy: " + errorText());
  // No node answers on this port.
  restore("http://127.0.0.1:8939", name, copyPassword);
  check(errorText() === "node", "no connection: " + errorText());
  // The copy password opens the same account and key on the empty device.
  restore(origin, name, copyPassword);
  check(errorText() === "", "restore: " + errorText());
  check(serverScreen.value === "import" && importedId.value === owner, "copy for this account");
  confirmImport();
  settle();
  check(errorText() === "", "use restored key: " + errorText());
  check(accountOwner.value === owner, "restored account selected");
  const restored = stored(fresh),
    original = stored(old);
  check(
    restored.keys.privateKey === original.keys.privateKey && restored.context === original.context,
    "same key and context"
  );
  // Restoring the key is not a new signup, even without a local backup.
  wantDeviceKey();
  check(keyReminder.value && !keyReminderOpen.value, "restored account stays quiet");
  use(fresh);
  wantDeviceKey();
  check(!keyReminderOpen.value && keyReminder.value, "no reminder after restart");
  exportKey(picker);
  settle();
  check(notice() === "key_saved" && !keyReminder.value, "saving the file ends the reminder");
  use(fresh);
  check(!keyReminder.value, "reminder stays gone");
  // The sealed 2.2.0 file still opens through Import key.
  const byFile = device();
  use(byFile);
  openSignIn();
  nextOpen = (file as { text: string }).text;
  importKey(picker);
  settle();
  check(serverScreen.value === "key-password", "file asks for its password: " + serverScreen.value);
  keyPasswordInput.value = copyPassword;
  submitKeyPassword();
  settle();
  check(serverScreen.value === "import" && importedId.value === owner, "file for this account");
  confirmImport();
  settle();
  check(accountOwner.value === owner, "file import selects the account: " + errorText());
  check(!keyReminder.value, "file import needs no reminder");
  // Five wrong copy passwords lock the copy; the next try says to wait.
  const locked = device();
  use(locked);
  for (let i = 0; i < 5; i++) {
    restore(origin, name, "wrong " + i);
    check(errorText() === "password", "wrong try " + i + ": " + errorText());
  }
  restore(origin, name, copyPassword);
  check(errorText() === "rate-limit", "too many tries: " + errorText());
  check(accountOwner.value === "", "locked copy opens nothing");
}

// An identity from Entity 2.2.0 has a key but no password on the node.
// Setting one keeps the same key and account, and the server actions follow
// without a restart.
function passwordForKeyOnly() {
  const k = device("account-server.");
  const created = k.store.create("", false);
  const deadline = Date.now() + 30000;
  let change = created.poll();
  while (change === undefined && Date.now() < deadline) {
    change = created.poll();
  }
  check(change !== undefined && change.ok, "key-only identity");
  use(k);
  const owner = accountOwner.value;
  check(owner.length === 64 && !enrolledHere.value, "signed in without a password");
  // As in 2.2.0, the node is already the preferred one.
  editNodes((value) => {
    value.nodes = [origin];
    value.preferred = 0;
    return true;
  });
  settle();
  const before = stored(k);
  openSignUp();
  check(settingPassword.value && serverScreen.value === "sign-up", "sets a password");
  check(originText.value === origin, "node preferred: " + originText.value);
  nameText.value = "key_" + randomId().slice(0, 8);
  passwordInput.value = "pw for the old key";
  submitSignUp();
  settle();
  check(errorText() === "", "set password: " + errorText());
  check(accountOwner.value === owner, "same account");
  wantDeviceKey();
  check(keyReminder.value && !keyReminderOpen.value, "setting a password is not creation");
  const after = stored(k);
  check(
    after.keys.accountId === before.keys.accountId &&
      after.keys.publicKey === before.keys.publicKey,
    "same key"
  );
  check(enrolledHere.value, "server actions follow at once");
  // A guest still creates a new account.
  const guest = device();
  use(guest);
  openSignUp();
  check(!settingPassword.value, "guest creates an account");
}

// The guest that holds Dew becomes the account, with the same ID and key.
function guestBecomesAccount() {
  const d = device();
  allowGuestDew(true);
  use(d);
  const until = Date.now() + 5000;
  while (accountOwner.value === "" && Date.now() < until) {
    pollAccounts();
  }
  const guest = accountOwner.value;
  check(guest !== "" && accountTemporary.value, "a guest is made by itself");
  editNodes((value) => {
    value.nodes = [origin];
    value.preferred = 0;
    return true;
  });
  settle();
  const key = stored(d).keys.publicKey;
  openGuestDew();
  openDewSignUp();
  check(!settingPassword.value && originText.value === origin, "on the server that has its Dew");
  nameText.value = "dew_" + randomId().slice(0, 8);
  passwordInput.value = "pw for the guest";
  submitSignUp();
  settle();
  check(errorText() === "", "create account: " + errorText());
  check(accountOwner.value === guest && !accountTemporary.value, "the guest is the account now");
  check(stored(d).keys.publicKey === key && enrolledHere.value, "with the key that has the Dew");
  allowGuestDew(false);
}
