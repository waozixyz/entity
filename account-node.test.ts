// End-to-end account management against private Mesh nodes. Run only inside
// an isolated network namespace with a disposable node at 127.0.0.1:8930
// (passwords on) and 127.0.0.1:8931 (passwords off); see
// tests/account-node.sh. Synthetic identities only.
import { print, randomId } from "ziran";
import { start, poll, cancel } from "ziran/argon2id/derive";
import type { Picker, Result as FileResult } from "ziran/files/text";
import { start as startHttp, poll as pollHttp, cancel as cancelHttp } from "ziran/http/text";
import { clientIdentity } from "ziran/mesh/client-id";
import type { BoundSession } from "ziran/mesh/login";
import { readRecovery } from "ziran/mesh/recovery";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import type { RemovableDocuments } from "ziran/storage/documents";
import { now } from "ziran/time/time";
import { accountStore } from "./account/store";
import { startPairing } from "./account/pairing/api";
import type { PairingOperation } from "./account/pairing/api";
import { boundTransport } from "./account/pairing/bound";
import type { AccountStore } from "./account/store";
import { accountOwner, accountStatus, connectAccounts, pollAccounts, syncScope } from "./account/state";
import {
  confirmImport,
  confirmPairing,
  confirmSignOut,
  openAddDevice,
  openPairDevice,
  pairCode,
  pairComparison,
  pairInput,
  pairState,
  submitPairCode,
  connectServer,
  exportKey,
  importKey,
  importedId,
  nameText,
  newPasswordInput,
  openChangePassword,
  openSignIn,
  openSignOut,
  openSignUp,
  originText,
  passwordInput,
  pollServer,
  serverBusy,
  serverError,
  serverNotice,
  serverScreen,
  submitChangePassword,
  submitSignIn,
  submitSignUp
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

function memory(): RemovableDocuments & { files: { [name: string]: string } } {
  const files: { [name: string]: string } = {};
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
    read: (name: string) =>
      Object.prototype.hasOwnProperty.call(files, name)
        ? { ok: true, missing: false, text: files[name] }
        : { ok: true, missing: true, text: "" },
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

function device(): Device {
  const storage = memory();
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
  // Retrying the same name from another identity collides.
  use(b);
  form(openSignUp, origin, username, "other");
  submitSignUp();
  settle();
  check(errorText() === "username-taken", "collision: " + errorText());
  check(accountOwner.value === "", "collision keeps device B empty");
  // A changes the password; export the key for device B.
  use(a);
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
  // The public ID also works as a sign-in name.
  form(openSignIn, origin, owner.toUpperCase(), "x");
  submitSignIn();
  settle();
  check(errorText() === "", "ID sign-in: " + errorText());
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
  // An old node keeps local state and offers no password.
  const c = device();
  use(c);
  form(openSignUp, oldOrigin, "old_" + username.slice(4), "pw");
  submitSignUp();
  settle();
  check(errorText() === "unavailable", "old node: " + errorText());
  check(c.storage.files["account-enrollment.json"] === undefined, "nothing pending");
  print("PASS Entity account management on a private node");
}
