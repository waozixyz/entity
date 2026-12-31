// Offline account-management flows against a simulated Mesh node: real ML-DSA
// keys and Argon2id, in-memory documents, a scripted file picker. Synthetic
// identities only. Run:
//   ../../ziran/ziran/tools/private-app ../../ziran/ziran/ziran run account.test.ts
import { parseJson, print, randomId } from "ziran";
import { start, poll, cancel } from "ziran/argon2id/derive";
import { decodeHex, encodeHex } from "ziran/bytes/hex";
import { digestSha256, sha256 } from "ziran/crypto/sha256";
import type { Picker, Result as FileResult } from "ziran/files/text";
import type { Request, Result } from "ziran/http/text";
import { isObject } from "ziran/json/json";
import { decodeUtf8, encodeUtf8 } from "ziran/text/utf8";
import { clientIdentity } from "ziran/mesh/client-id";
import { createKeys } from "ziran/mesh/keys";
import type { AccountKeys } from "ziran/mesh/keys";
import type { BoundSession } from "ziran/mesh/login";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import type { RemovableDocuments } from "ziran/storage/documents";
import { accountStore } from "./account/store";
import {
  accountLocal,
  accountTemporary,
  dewAccount,
  hostAccount,
  signedInAccount
} from "./account/temporary";
import { defaultNode } from "./profile/model";
import { editNodes, profile } from "./profile/state";
import { startPairing } from "./account/pairing/api";
import { boundTransport } from "./account/pairing/bound";
import { parseCode } from "./account/pairing/protocol";
import type { PairingOperation } from "./account/pairing/api";
import type { LanPairingSnapshot } from "./account/pairing/lan";
import { keyFileKind, openKeyFile } from "./account/key-file";
import { keyFormats } from "./tests/key-formats";
import type { AccountChange, AccountStore } from "./account/store";
import {
  accountAction,
  accountLocked,
  accountOwner,
  accountStatus,
  allowGuestDew,
  allowTemporaryAccounts,
  carryGuestDew,
  explainGuestDew,
  guestDewNote,
  hostSession,
  openGuestDew,
  joinedTemporary,
  temporaryStatus,
  connectAccounts,
  pollAccounts,
  refreshAccount,
  syncScope
} from "./account/state";
import {
  closeServer,
  leaveServer,
  stayPairing,
  pairLeaving,
  codeInput,
  confirmImport,
  confirmKeyFile,
  downloadKeyAgain,
  confirmPairing,
  openAddDevice,
  openPairDevice,
  connectPairingScanner,
  pairCamera,
  pairCameraReason,
  pairCode,
  pairComparison,
  pairInput,
  pairServer,
  pairState,
  submitPairCode,
  disablePin,
  forgotPin,
  openPinRecovery,
  openPin,
  openUnlock,
  pinConfirmInput,
  pinEnabled,
  pinInput,
  pinLimitInput,
  pinNewInput,
  submitPinChange,
  submitPinSetup,
  submitUnlock,
  confirmDeleteAccount,
  confirmSignOut,
  connectServer,
  enrolledHere,
  exportKey,
  importKey,
  importedId,
  importServer,
  nameText,
  newPasswordInput,
  openChangePassword,
  openSignIn,
  openDeleteAccount,
  openSignOut,
  openDewSignUp,
  openSignUp,
  settingPassword,
  knownServer,
  originText,
  passwordInput,
  pollServer,
  serverBusy,
  serverError,
  serverNotice,
  serverScreen,
  submitChangePassword,
  submitCode,
  submitSignIn,
  submitSignUp,
  usernameLocked,
  offerDirectPairing,
  openAddDirectDevice,
  openPairDirectDevice,
  directPairingOffered,
  pairDirect,
  offerPairing,
  pairingOffered
} from "./account/server";

import {
  acceptSharedAccount,
  dismissSharedAccount,
  sharedAccountName,
  sharedAccountError,
  sharedAccountOwner,
  sharedBrowserAccounts
} from "./account/shared-browser";
import type { SharedRequest, SharedSnapshot } from "./account/shared-browser";

// Signals change behind calls; read them through a function, not a narrowed path.
function notice(): string {
  return serverNotice.value;
}

function check(value: boolean, message: string): void {
  if (!value) {
    throw new Error(message);
  }
}

const keys = { generate, publicKey, sign, verify };
const origin = "http://127.0.0.1:8930";

// ---- In-memory private documents --------------------------------------------

// How often each write answers "not yet"; its text can be read at once.
let delay = 0;

function memory(): RemovableDocuments & { files: { [name: string]: string } } {
  const files: { [name: string]: string } = {};
  const written = () => {
    let left = delay;
    return { done: () => left-- <= 0, failed: () => false, conflict: () => false };
  };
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
      return written();
    },
    remove: (name: string) => {
      delete files[name];
      return written();
    },
    writeIf: (name: string, text: string, expected: { missing?: boolean; text?: string }) => {
      if (!matches(name, expected)) {
        return conflicted;
      }
      files[name] = text;
      return written();
    },
    removeIf: (name: string, expected: { missing?: boolean; text?: string }) => {
      if (!matches(name, expected)) {
        return conflicted;
      }
      delete files[name];
      return written();
    }
  };
}

// ---- Simulated node ---------------------------------------------------------

interface Credential {
  salt: string;
  verifier: string;
  operation: string;
}
interface NodeAccount {
  publicKey: string;
  alias: string;
  credential?: Credential;
  twoFactor: boolean;
}

const node = {
  capability: true,
  accounts: {} as { [id: string]: NodeAccount },
  grants: {} as {
    [grant: string]: { account: string; client: string; origin: string; expires: number; used: boolean };
  },
  sessions: {} as { [token: string]: { account: string; client: string } },
  nonces: {} as { [nonce: string]: boolean },
  links: {} as { [id: string]: { [slot: string]: string } },
  closedLinks: {} as { [id: string]: boolean },
  dropNext: "",
  down: false,
  time: 1000,
  log: [] as string[]
};

function nodeAccount(name: string): string {
  const lower = name.toLowerCase();
  if (node.accounts[lower] !== undefined) {
    return lower;
  }
  for (const id in node.accounts) {
    if (node.accounts[id].alias === lower) {
      return id;
    }
  }
  return "";
}

function json(status: number, value: unknown): { status: number; body: string } {
  return { status, body: JSON.stringify(value) };
}

function header(request: Request, name: string): string {
  const headers = request.headers as { name: string; value: string }[];
  for (let i = 0; i < headers.length; i++) {
    if (headers[i].name === name) {
      return headers[i].value;
    }
  }
  return "";
}

function hashHex(hex: string): string {
  const bytes = decodeHex(hex);
  return bytes === undefined ? "" : encodeHex(digestSha256(bytes) as number[]);
}

function signedBy(request: Request, path: string, account: string, publicKey: string): boolean {
  const body = request.body as string;
  const signature = header(request, "X-Mesh-Signature");
  for (const nonce in node.nonces) {
    const message =
      "mesh-sync-v1\nPOST\n" + path + "\n" + sha256(body) + "\n" + nonce + "\n";
    const checked = verify(publicKey, message, signature);
    if (checked.ok && checked.valid) {
      delete node.nonces[nonce];
      return header(request, "X-Mesh-User") === account;
    }
  }
  return false;
}

function issue(account: string, client: string) {
  const token = "token-" + randomId();
  node.sessions[token] = { account, client };
  return json(200, {
    status: "ok",
    account_id: account,
    auth_token: token,
    expires_in_seconds: 3600,
    server_time: node.time,
    account_alias: node.accounts[account].alias,
    profile_icon: 0
  });
}

function handle(request: Request): { status: number; body: string } {
  const url = request.url as string;
  const path = url.slice(origin.length);
  node.log.push(request.method + " " + path.split("?")[0]);
  if (path === "/api/v1/node") {
    return json(200, {
      status: "ok",
      capabilities: node.capability ? ["sync", "account-password-v1"] : ["sync"]
    });
  }
  if (!node.capability && path.startsWith("/api/v1/account/password")) {
    return { status: 405, body: "Method Not Allowed" };
  }
  if (path.startsWith("/api/v1/sync/challenge")) {
    const nonce = randomId() + randomId();
    node.nonces[nonce] = true;
    return json(200, { nonce, expires_in_seconds: 60 });
  }
  const parsed = request.body === "" ? undefined : parseJson(request.body as string);
  const body = parsed !== undefined && parsed.ok && isObject(parsed.value) ? parsed.value : {};
  if (path === "/api/v1/account/password/salt") {
    const id = nodeAccount(body.name as string);
    const credential = id === "" ? undefined : node.accounts[id].credential;
    return json(200, { salt: credential !== undefined ? credential.salt : "00".repeat(16) });
  }
  if (path === "/api/v1/account/password/verify") {
    const id = nodeAccount(body.name as string);
    const credential = id === "" ? undefined : node.accounts[id].credential;
    if (credential === undefined || hashHex(body.proof as string) !== credential.verifier) {
      return json(401, { error: "invalid password" });
    }
    const grant = (randomId() + randomId()).slice(0, 43);
    node.grants[grant] = {
      account: id,
      client: body.client_id as string,
      origin: body.origin as string,
      expires: node.time + 300,
      used: false
    };
    return json(200, { account_id: id, alias: node.accounts[id].alias, grant, expires_at: node.time + 300 });
  }
  if (path === "/api/v1/sync/login") {
    const id = body.user_id_hash as string;
    const account = node.accounts[id];
    const key = account === undefined ? (body.public_key as string) : account.publicKey;
    if (!signedBy(request, path, id, key)) {
      return json(401, { error: "invalid signature" });
    }
    if (account !== undefined && account.twoFactor && header(request, "X-Mesh-2FA") === "") {
      return json(401, { error: "2fa_required" });
    }
    if (typeof body.password_grant === "string") {
      const grant = node.grants[body.password_grant];
      if (
        grant === undefined ||
        grant.used ||
        grant.expires <= node.time ||
        grant.account !== id ||
        grant.client !== body.client_id ||
        grant.origin !== origin
      ) {
        return json(401, { error: "invalid password grant" });
      }
      grant.used = true;
    }
    if (account === undefined) {
      node.accounts[id] = { publicKey: key, alias: "", twoFactor: false };
    }
    return issue(id, body.client_id as string);
  }
  if (path === "/api/v1/account/password") {
    const id = body.user_id_hash as string;
    if (!signedBy(request, path, id, body.public_key as string)) {
      return json(401, { error: "invalid signature" });
    }
    let account = node.accounts[id];
    if (account !== undefined && account.twoFactor && header(request, "X-Mesh-2FA") === "") {
      return json(401, { error: "2fa_required" });
    }
    const verifier = hashHex(body.proof as string);
    const username = body.username as string;
    if (account !== undefined && account.credential !== undefined) {
      const same =
        account.credential.operation === body.operation_id &&
        account.credential.verifier === verifier;
      return same ? issue(id, body.client_id as string) : json(409, { error: "password exists" });
    }
    if (username !== "") {
      const owner = nodeAccount(username);
      if (owner !== "" && owner !== id) {
        return json(409, { error: "username taken" });
      }
      if (account !== undefined && account.alias !== "" && account.alias !== username) {
        return json(409, { error: "username mismatch" });
      }
    }
    if (account === undefined) {
      account = { publicKey: body.public_key as string, alias: "", twoFactor: false };
      node.accounts[id] = account;
    }
    if (username !== "") {
      account.alias = username;
    }
    account.credential = {
      salt: body.salt as string,
      verifier,
      operation: body.operation_id as string
    };
    const reply = issue(id, body.client_id as string);
    if (node.dropNext === "enroll") {
      node.dropNext = "";
      return { status: 502, body: "" };
    }
    return reply;
  }
  if (path === "/api/v1/account/password/change") {
    const id = body.user_id_hash as string;
    const account = node.accounts[id];
    if (account === undefined || !signedBy(request, path, id, account.publicKey)) {
      return json(401, { error: "invalid signature" });
    }
    if (account.twoFactor && header(request, "X-Mesh-2FA") === "") {
      return json(401, { error: "2fa_required" });
    }
    if (account.credential === undefined) {
      return json(404, { error: "no password" });
    }
    if (hashHex(body.proof as string) !== account.credential.verifier) {
      return json(401, { error: "invalid password" });
    }
    account.credential = {
      salt: body.salt as string,
      verifier: hashHex(body.new_proof as string),
      operation: body.operation_id as string
    };
    for (const grant in node.grants) {
      if (node.grants[grant].account === id) {
        delete node.grants[grant];
      }
    }
    for (const token in node.sessions) {
      if (node.sessions[token].account === id && node.sessions[token].client !== body.client_id) {
        delete node.sessions[token];
      }
    }
    return json(200, { status: "ok" });
  }
  // The device-link relay: one request and one response slot per link.
  if (path.startsWith("/api/v1/link/")) {
    const id = body.id as string;
    if (typeof id !== "string" || id.length !== 32) {
      return json(400, { error: "invalid link" });
    }
    let link = node.links[id];
    if (link === undefined) {
      link = {};
      node.links[id] = link;
    }
    if (path === "/api/v1/link/close") {
      node.closedLinks[id] = true;
      return json(200, { status: "ok" });
    }
    const slot = body.slot as string;
    if (node.closedLinks[id] === true || (slot !== "request" && slot !== "response")) {
      return json(404, { error: "not found" });
    }
    if (path === "/api/v1/link/put") {
      if (link[slot] !== undefined) {
        return json(409, { error: "slot used" });
      }
      link[slot] = body.data as string;
      return json(200, { status: "ok" });
    }
    const data = link[slot];
    return data === undefined ? json(404, { error: "not found" }) : json(200, { data });
  }
  if (path === "/api/v1/account/delete") {
    const id = body.user_id_hash as string;
    const account = node.accounts[id];
    check(syncScope() === undefined, "nothing syncs during a deletion");
    if (account === undefined) {
      return json(400, { error: "public_key required for first sync" });
    }
    if (!signedBy(request, path, id, account.publicKey)) {
      return json(401, { error: "signature rejected" });
    }
    if (account.twoFactor && header(request, "X-Mesh-2FA") === "") {
      return json(401, { error: "2fa_required" });
    }
    delete node.accounts[id];
    if (node.dropNext === "delete") {
      node.dropNext = "";
      return { status: 502, body: "" };
    }
    return json(200, { status: "deleted" });
  }
  if (path === "/api/v1/sync/logout") {
    const token = header(request, "Authorization").slice(7);
    if (node.sessions[token] === undefined) {
      return json(401, { error: "invalid bearer token" });
    }
    delete node.sessions[token];
    return json(200, { status: "ok" });
  }
  return { status: 404, body: '{"error":"not found"}' };
}

function transport() {
  const replies: { status: number; body: string }[] = [];
  return {
    start: (request: Request): Result => {
      if (node.down) {
        return { state: "error", error: "network" } as Result;
      }
      replies.push(handle(request));
      return { state: "started", id: replies.length } as Result;
    },
    poll: (id: number): Result =>
      ({ state: "done", status: replies[id - 1].status, body: replies[id - 1].body }) as Result,
    cancel: (): Result => ({ state: "cancelled" }) as Result
  };
}

// ---- Scripted picker --------------------------------------------------------

const picker = { title: "t", confirm: "c", cancel: "x", types: [] };
let nextOpen = "",
  nextName = "",
  saved = "",
  savedName = "",
  pickerId = 0;
const pickerResults: FileResult[] = [];
const files = {
  openText: (_: Picker): FileResult => {
    pickerResults.push(
      nextOpen === ""
        ? { state: "cancelled" }
        : nextOpen.startsWith("error:")
        ? { state: "error", error: nextOpen.slice(6) }
        : { state: "done", name: nextName, text: nextOpen }
    );
    pickerId = pickerResults.length;
    return { state: "started", id: pickerId };
  },
  saveText: (_: Picker, name: string, text: string): FileResult => {
    if (noPicker) {
      return { state: "error", error: "unavailable" };
    }
    saved = text;
    savedName = name;
    pickerResults.push({ state: "done", name, text: "" });
    pickerId = pickerResults.length;
    return { state: "started", id: pickerId };
  },
  poll: (id: number): FileResult => pickerResults[id - 1],
  cancel: (id: number): FileResult => {
    pickerResults[id - 1] = { state: "cancelled" };
    return { state: "cancelled" };
  }
};

// ---- Harness ----------------------------------------------------------------

// A stand-in device keystore: reversible sealing marks text as protected.
const vault = {
  ready: () => true,
  want: () => undefined,
  seal: (text: string): string | undefined => "sealed:" + encodeHex(encodeUtf8(text)),
  open: (text: string): string | undefined => {
    if (!text.startsWith("sealed:")) {
      return undefined;
    }
    const bytes = decodeHex(text.slice(7));
    return bytes === undefined ? undefined : decodeUtf8(bytes);
  }
};

let storage = memory();
let store: AccountStore = accountStore(storage, keys, vault);
const session: { value?: BoundSession } = {};

// A browser without a file picker, and whether it can download.
let noPicker = false,
  downloads = false,
  downloaded = "";

// Every node that the selected account would have asked.
let asked: string[] = [];

function device() {
  asked = [];
  storage = memory();
  store = accountStore(storage, keys, vault);
  session.value = undefined;
  const client = clientIdentity(storage, randomId);
  connectAccounts(store);
  connectServer({
    storage,
    transport: transport(),
    derivation: { start, poll, cancel },
    fileDerivation: { start, poll, cancel },
    keys,
    random: randomId,
    client: client.poll,
    session,
    now: () => node.time,
    files,
    download: (name, text) => {
      downloaded = name + "\n" + text;
      return downloads;
    },
    vault
  });
  settle();
}

function settle() {
  for (let i = 0; i < 200000; i++) {
    pollAccounts();
    pollServer();
    const scope = syncScope();
    if (scope !== undefined && asked.indexOf(scope.origin) < 0) {
      asked.push(scope.origin);
    }
    if (!serverBusy.value && accountStatus.value === "ok") {
      // Let any write started in this round commit.
      pollAccounts();
      pollServer();
      if (!serverBusy.value) {
        return;
      }
    }
  }
  throw new Error("flow did not settle at " + serverScreen.value);
}

function selected(): AccountKeys | undefined {
  const read = store.read();
  return read.ok ? read.keys : undefined;
}

function signUp(name: string, password: string) {
  openSignUp();
  check(serverScreen.value === "sign-up", "sign-up opens");
  originText.value = origin;
  nameText.value = name;
  passwordInput.value = password;
  submitSignUp();
  settle();
}

let formSubmissions = 0;

function signIn(name: string, password: string) {
  openSignIn();
  check(serverScreen.value === "sign-in", "sign-in opens");
  originText.value = origin;
  nameText.value = name;
  passwordInput.value = password;
  submitSignIn(() => {
    formSubmissions++;
  });
  settle();
}

// ---- Flows ------------------------------------------------------------------

function newAccount(): AccountKeys {
  device();
  check(accountOwner.value === "", "guest");
  // A dropped response: the node stored the credential, the client retries.
  node.dropNext = "enroll";
  signUp("mira", " short ");
  check(serverError.value === "node", "dropped response reported: " + serverError.value);
  check(accountOwner.value === "", "nothing selected before the node answers");
  const pending = storage.files["account-enrollment.json"];
  check(pending !== undefined && pending.indexOf('"key"') > 0, "pending identity saved");
  passwordInput.value = " short ";
  submitSignUp();
  settle();
  check(serverError.value === "", "retry succeeds: " + serverError.value);
  const keys = selected();
  check(keys !== undefined, "new identity selected");
  const owner = (keys as AccountKeys).accountId;
  check(Object.keys(node.accounts).length === 1, "one identity on the node");
  check(node.accounts[owner].alias === "mira", "alias claimed");
  check(storage.files["account-enrollment.json"] === undefined, "pending cleared");
  check(session.value !== undefined && session.value.accountId === owner, "session kept");
  check(enrolledHere.value, "enrolled on the preferred node");
  check(asked.join() === origin, "only the chosen node is asked: " + asked.join());
  check(profile.value.nodes.join() === origin, "the preset is not taken over");
  return keys as AccountKeys;
}

// Polls long enough for several account checks, 250 ms apart.
function pollFor(milliseconds: number) {
  const end = Date.now() + milliseconds;
  while (Date.now() < end) {
    pollAccounts();
  }
}

function followOutsideChanges() {
  device();
  const made = createKeys(keys);
  check(made.ok, "outside identity");
  if (!made.ok) {
    return;
  }
  const guest = storage.files;
  let reads = 0,
    failing = false;
  const counted: RemovableDocuments = {
    ...storage,
    read: (name) => {
      reads++;
      return failing ? { ok: false, missing: false, text: "" } : storage.read(name);
    },
    version: (names) => JSON.stringify(names.map((name) => guest[name] ?? null))
  };
  connectAccounts(accountStore(counted, keys, vault));
  pollFor(600);
  reads = 0;
  pollFor(1200);
  check(reads === 0, "unchanged files are not read: " + reads);

  // Another process selects an account and edits its profile.
  guest["account.key"] = writeRecovery({ keys: made.keys, context: "" }) as string;
  pollFor(600);
  check(accountOwner.value === made.keys.accountId, "outside account followed");
  editNodes((value) => {
    value.nodes.push("https://first.example");
    return true;
  });
  pollFor(600);
  const file = "entity." + made.keys.accountId + ".json";
  guest[file] = guest[file].replace("first.example", "other.example");
  pollFor(600);
  check(
    profile.value.nodes.indexOf("https://other.example") >= 0,
    "outside profile change followed"
  );

  // A failed read is retried although the files did not change again.
  failing = true;
  guest["account.key"] += "\n";
  pollFor(600);
  check(accountStatus.value === "read", "failed read reported");
  failing = false;
  pollFor(600);
  check(accountStatus.value !== "read", "failed read retried");
  storage.remove("account.key");
  pollFor(600);
  check(accountOwner.value === "", "outside sign-out followed");
}

function collision() {
  device();
  signUp("mira", "another");
  check(serverError.value === "username-taken", "collision: " + serverError.value);
  check(accountOwner.value === "", "collision keeps the guest");
  const pending = storage.files["account-enrollment.json"];
  signUp("mira_two", "another");
  check(serverError.value === "", "second name works");
  check(storage.files["account-enrollment.json"] === undefined, "pending done");
  const created = selected() as AccountKeys;
  check(pending.indexOf(created.accountId) > 0, "the retry reused the pending identity");
}

function connectExisting() {
  device();
  // An identity that already exists on this device, with records and a context.
  const made = createKeys(keys);
  check(made.ok, "local identity");
  if (!made.ok) {
    return;
  }
  const keyText = writeRecovery({ keys: made.keys, context: "app context" }) as string;
  storage.files["account.key"] = keyText;
  storage.files["entity-record.sample"] = "kept";
  refreshAccount();
  settle();
  check(accountOwner.value === made.keys.accountId, "local identity selected");
  const before = JSON.stringify(storage.files);
  openSignUp();
  check(!usernameLocked.value, "no alias yet");
  originText.value = origin;
  nameText.value = "local_one";
  passwordInput.value = "pw";
  submitSignUp();
  settle();
  check(serverError.value === "", "connect: " + serverError.value);
  check(storage.files["account.key"] === keyText, "key bytes and context unchanged");
  check(storage.files["entity-record.sample"] === "kept", "records unchanged");
  const after = JSON.parse(before) as { [name: string]: string };
  for (const name in after) {
    check(
      name.startsWith("entity.") || storage.files[name] === after[name],
      "document unchanged: " + name
    );
  }
  check(node.accounts[made.keys.accountId].alias === "local_one", "alias kept");
}

function signInNewDevice(owner: AccountKeys) {
  const submissionsBefore = formSubmissions;
  device();
  signIn("mira", "wrong");
  check(serverError.value === "password", "wrong password: " + serverError.value);
  check(
    formSubmissions === submissionsBefore,
    "failed sign-in does not submit the form"
  );
  signIn("@Mira", " short ");
  check(serverScreen.value === "need-key", "needs the key");
  check(
    formSubmissions === submissionsBefore,
    "password grant alone does not submit the form"
  );
  // The grant alone selects nothing and starts no sync.
  check(accountOwner.value === "" && session.value === undefined, "no key, no session");
  check(syncScope() === undefined, "no sync scope");
  // Another account's file is refused.
  const other = createKeys(keys);
  if (other.ok) {
    nextOpen = writeRecovery({ keys: other.keys, context: "" }) as string;
    nextName = "other.key";
    importKey(picker);
    settle();
    check(serverError.value === "wrong-key", "wrong key refused");
    check(accountOwner.value === "", "selection untouched");
  }
  // A file that is gone is no trouble with the server.
  for (const [error, shown] of [
    ["io", "file-read"],
    ["unavailable", "file-read"],
    ["utf8", "format"]
  ]) {
    nextOpen = "error:" + error;
    importKey(picker);
    settle();
    check(serverError.value === shown, error + ": " + serverError.value);
  }
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  nextName = "entity-mira.key";
  importKey(picker);
  settle();
  check(serverScreen.value === "import" && importedId.value === owner.accountId, "confirm ID");
  confirmImport();
  settle();
  check(serverError.value === "", "signed in: " + serverError.value);
  check(accountOwner.value === owner.accountId, "key selected after login");
  check(asked.join() === origin, "sign-in asks only its node: " + asked.join());
  check(profile.value.nodes.join() === origin, "sign-in takes over no preset");
  check(
    formSubmissions === submissionsBefore + 1,
    "successful sign-in submits the form once"
  );
  check(session.value !== undefined && session.value.clientId !== "", "device session");
  // The used grant cannot be replayed.
  for (const grant in node.grants) {
    check(node.grants[grant].used, "grant consumed");
  }
}

// The account was here before, with another node. It keeps that one, unasked.
function signInKnownAccount(owner: AccountKeys) {
  device();
  const known = store.profile(owner.accountId).update((value) => {
    value.name = "Mira";
    return true;
  });
  check(known.ok, "known profile");
  signIn("mira", " short ");
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  nextName = "entity-mira.key";
  importKey(picker);
  settle();
  confirmImport();
  settle();
  check(accountOwner.value === owner.accountId, "known account: " + serverError.value);
  check(asked.join() === origin, "its other node is not asked: " + asked.join());
  check(
    profile.value.nodes.join() === defaultNode + "," + origin,
    "nothing is removed: " + profile.value.nodes.join()
  );
  check(profile.value.name === "Mira", "profile kept");
}

const elsewhere = "https://own.example";

function chooseFile(owner: AccountKeys) {
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  nextName = "entity-mira.key";
  importKey(picker);
  settle();
  check(serverScreen.value === "import" && importServer.value, "import names the server");
}

// A key file opened without signing in: the person sees and chooses the server first.
function importAsksForServer(owner: AccountKeys) {
  device();
  chooseFile(owner);
  check(originText.value === defaultNode, "the preset is offered: " + originText.value);
  check(asked.length === 0, "nothing is asked before confirming");
  originText.value = "not a server";
  confirmImport();
  check(serverError.value === "origin" && accountOwner.value === "", "a server is needed");
  originText.value = elsewhere;
  confirmImport();
  settle();
  check(accountOwner.value === owner.accountId, "imported: " + serverError.value);
  check(asked.join() === elsewhere, "only the chosen server: " + asked.join());
  check(profile.value.nodes.join() === elsewhere, "no preset: " + profile.value.nodes.join());

  // An account known here offers its own server instead of the preset.
  device();
  const known = store.profile(owner.accountId).update((value) => {
    value.nodes = [elsewhere, defaultNode];
    return true;
  });
  check(known.ok, "known profile");
  chooseFile(owner);
  check(originText.value === elsewhere, "its own server: " + originText.value);
  confirmImport();
  settle();
  check(asked.join() === elsewhere, "known account asks its server: " + asked.join());
  check(profile.value.nodes.length === 2, "and keeps its list");
}

// The shared sign-in of the Waozi sites, with a hub that records what it is told.
function sharedSignIn(owner: AccountKeys) {
  const key = writeRecovery({ keys: owner, context: "" }) as string;
  let told: SharedRequest[] = [];
  let hub: SharedSnapshot = {
    available: true,
    pending: false,
    initialized: false,
    owner: "",
    key: "",
    signed_out: "",
    profile: "",
    result: null
  };
  let clock = 1000;
  function start(chosen: string, held: string, node = "", explicit = false) {
    device();
    told = [];
    hub = {
      available: true,
      pending: false,
      initialized: held !== "none",
      owner: held === "key" ? owner.accountId : "",
      key: held === "key" ? key : "",
      signed_out: held === "signed-out" ? owner.accountId : "",
      profile:
        node === ""
          ? ""
          : JSON.stringify({ owner_id: owner.accountId, nodes: [node], preferred: 0 }),
      result: null
    };
    const shared = sharedBrowserAccounts(store, keys, (request) => {
      if (request.op !== "snapshot") {
        told.push(request);
        if (request.op === "withdraw") {
          hub.initialized = false;
          hub.key = "";
          hub.owner = "";
          hub.profile = "";
        } else if (request.op === "share") {
          hub.initialized = true;
          hub.key = request.key ?? "";
          hub.owner = hub.key === "" ? "" : (request.owner ?? "");
        }
        // The real hub answers like this too.
        const sent =
          request.op === "profile" ? JSON.parse(request.profile ?? "") : undefined;
        hub.result = {
          ok:
            sent === undefined ||
            (sent.version === 1 && sent.owner_id === hub.owner && hub.owner !== "")
        };
      }
      return hub;
    }, () => clock, explicit ? "explicit" : "automatic");
    const turns = () => {
      for (let i = 0; i < 12; i++) {
        settle();
        clock += 1000;
        shared.frame();
      }
      settle();
    };
    turns();
    if (chosen !== "") {
      chooseFile(owner);
      originText.value = chosen;
      confirmImport();
      turns();
      check(accountOwner.value === owner.accountId, "signed in: " + serverError.value);
    }
    return turns;
  }

  // On an own server neither signing in nor a later start nor signing out says a word.
  for (const held of ["none", "signed-out"]) {
    const turns = start(elsewhere, held);
    check(told.length === 0, held + ": told " + told.map((one) => one.op).join());
    check(accountOwner.value === owner.accountId, "the hub signs nobody out there");
    openSignOut();
    confirmSignOut();
    turns();
    check(accountOwner.value === "" && told.length === 0, held + ": silent sign-out");
  }

  // On the Waozi server the sign-in is shared as before.
  let turns = start(defaultNode, "none");
  check(told.length > 0 && told[0].op === "share" && told[0].key === key, "shared");
  check(told.some((one) => one.op === "profile"), "with its public profile");
  check(!sharedAccountError.value, "which the hub accepts");
  openSignOut();
  confirmSignOut();
  turns();
  check(hub.key === "", "signing out clears the hub");

  // An account on the Waozi server is signed in by itself, once its server is known.
  turns = start("", "key", defaultNode);
  check(accountOwner.value === owner.accountId, "signed in from the hub");
  check(asked.join() === defaultNode, "on the Waozi server: " + asked.join());
  check(!told.some((one) => one.op === "share"), "nothing to share back");
  turns = start("", "key");
  check(accountOwner.value === "", "no profile, no silent sign-in");
  check(sharedAccountOwner.value === owner.accountId, "but an offer");
  hub.profile = JSON.stringify({
    version: 1,
    owner_id: owner.accountId,
    nodes: [defaultNode],
    preferred: 0
  });
  turns();
  check(accountOwner.value === owner.accountId, "signed in when the profile arrives");
  check(sharedAccountOwner.value === "", "and the offer is gone");

  // An embedded host can require consent even for the default server.
  const publicProfile = (name: string, server = defaultNode) => JSON.stringify({
    version: 1, owner_id: owner.accountId, name, nodes: [server], preferred: 0
  });
  turns = start("", "key", "", true);
  check(!sharedAccountOwner.value && !selected(), "wait for the node before preview");
  hub.profile = publicProfile("Mira");
  turns();
  check(sharedAccountName.value === "Mira" && !selected(), "only preview the guest offer");
  dismissSharedAccount();
  hub.profile = publicProfile("Mira updated");
  turns();
  acceptSharedAccount();
  turns();
  check(!sharedAccountOwner.value && !selected() && !asked.length, "dismissal survives a late profile");

  for (const change of ["name", "node", "owner", "key", "pending", "withdraw", "logout"]) {
    turns = start("", "key", defaultNode, true);
    check(sharedAccountOwner.value === owner.accountId, "preview before " + change);
    if (change === "name") hub.profile = publicProfile("Changed");
    if (change === "node") hub.profile = publicProfile("Mira", elsewhere);
    if (change === "owner") hub.owner = "";
    if (change === "key") hub.key = writeRecovery({ keys: owner, context: "changed" }) as string;
    if (change === "pending") hub.pending = true;
    if (change === "withdraw") hub.initialized = false;
    if (change === "logout") hub.signed_out = owner.accountId;
    acceptSharedAccount();
    check(!sharedAccountOwner.value, "clear stale offer on " + change);
    turns();
    check(!selected() && !asked.length && !told.length, "no stale confirmation on " + change);
  }

  turns = start("", "key", defaultNode, true);
  hub.key = "";
  hub.owner = "";
  hub.initialized = false;
  turns();
  check(!sharedAccountOwner.value, "withdrawal removes the preview");
  hub.key = key;
  hub.owner = owner.accountId;
  hub.initialized = true;
  acceptSharedAccount();
  turns();
  check(!selected() && sharedAccountOwner.value === owner.accountId, "returning key needs a fresh click");
  allowTemporaryAccounts(true);
  nextTemporaryAccount();
  allowTemporaryAccounts(false);
  const temporary = accountOwner.value;
  acceptSharedAccount();
  turns();
  check(temporary !== "" && accountTemporary.value && accountOwner.value === temporary,
    "never replace a temporary selection");
  check(!sharedAccountOwner.value && !told.length, "no temporary offer or share");

  turns = start("", "key", defaultNode, true);
  acceptSharedAccount();
  settle();
  openSignOut();
  confirmSignOut();
  turns();
  check(!selected() && !hub.key && !sharedAccountOwner.value, "immediate logout clears the accepted account");
  check(told.length === 1 && told[0].owner === owner.accountId && told[0].key === "",
    "immediate logout targets only the accepted account");

  for (const event of ["logout", "withdraw"]) {
    turns = start("", "key", defaultNode, true);
    acceptSharedAccount();
    settle();
    hub.key = "";
    hub.owner = "";
    hub.profile = "";
    hub.initialized = event === "logout";
    hub.signed_out = event === "logout" ? owner.accountId : "";
    turns();
    check(!hub.key && !told.length, "never echo the key after sibling " + event);
    check(accountOwner.value === (event === "logout" ? "" : owner.accountId),
      "honor immediate sibling " + event);
  }

  const other = createKeys(keys);
  if (!other.ok) throw new Error("second shared account");
  const otherKey = writeRecovery({ keys: other.keys, context: "" }) as string;
  // settle() completes local writes without advancing the hub clock. Run the
  // delayed control first, then change the sibling before the first hub poll.
  for (const timing of ["delayed", "immediate", "both-before-poll"]) {
    turns = start("", "key", defaultNode, true);
    check(!selected() && !asked.length && !told.length, "guest makes no account request");
    acceptSharedAccount();
    settle();
    check(accountOwner.value === owner.accountId && asked.join() === defaultNode, "explicit sign-in");
    check(!sharedAccountOwner.value, "no offer after selection");
    if (timing === "delayed") turns();
    hub.owner = other.keys.accountId;
    hub.key = otherKey;
    hub.profile = JSON.stringify({ owner_id: hub.owner, nodes: [defaultNode], preferred: 0 });
    if (timing !== "both-before-poll") turns();
    acceptSharedAccount();
    check(!sharedAccountOwner.value && accountOwner.value === owner.accountId, "keep the current account");
    check(hub.key === otherKey, timing + " sibling must not be overwritten");
    openSignOut();
    confirmSignOut();
    turns();
    check(!selected() && hub.key === otherKey && sharedAccountOwner.value === other.keys.accountId,
      timing + " local logout offers the sibling account");
    check(!told.some((request) => request.op === "share"), timing + " no outbound selection");
  }

  // On another server it is offered with that server, never taken by itself.
  turns = start("", "key", elsewhere);
  check(accountOwner.value === "" && asked.length === 0, "not taken over by itself");
  check(sharedAccountOwner.value === owner.accountId, "offered");
  acceptSharedAccount();
  check(serverScreen.value === "import", "on the key page");
  check(originText.value === elsewhere, "with its server: " + originText.value);
  confirmImport();
  turns();
  check(accountOwner.value === owner.accountId, "taken over: " + serverError.value);
  check(asked.join() === elsewhere, "asks only that server: " + asked.join());
  check(told.length === 0, "tells the hub nothing: " + told.map((one) => one.op).join());
  // A hub that can drop it does, once, and the account stays signed in.
  hub.withdraws = true;
  turns();
  check(told.map((one) => one.op).join() === "withdraw", "the old key leaves the hub");
  check(accountOwner.value === owner.accountId && hub.key === "", "nobody is signed out");
  openSignOut();
  confirmSignOut();
  turns();
  check(told.length === 1, "signing out has nothing left to say");

  turns = start("", "key", elsewhere);
  acceptSharedAccount();
  confirmImport();
  turns();
  openSignOut();
  confirmSignOut();
  turns();
  check(told.length === 1 && told[0].key === "", "without that, signing out removes it");
  // The Waozi server's accounts stay shared.
  turns = start("", "key", defaultNode);
  hub.withdraws = true;
  turns();
  check(!told.some((one) => one.op === "withdraw"), "a Waozi account is not withdrawn");
}

function exportRoundTrip(owner: AccountKeys) {
  exportKey(picker);
  settle();
  check(notice() === "key_saved", "export saved");
  const read = readRecovery(saved, keys);
  check(read.ok && read.recovery.keys.privateKey === owner.privateKey, "export round-trip");
  check(savedName === "account-mira.key", "export name " + savedName);
  serverNotice.value = "";
  noPicker = true;
  exportKey(picker);
  check(serverError.value === "file-write", "no picker and no download");
  downloads = true;
  exportKey(picker);
  settle();
  check(serverScreen.value === "key-check", "asks whether the download is there");
  check(downloaded === "account-mira.key\n" + saved, "downloaded key");
  check(notice() === "" && serverError.value === "", "a download is not called saved");
  downloaded = "";
  downloadKeyAgain();
  check(downloaded === "account-mira.key\n" + saved, "downloaded again");
  check(serverScreen.value === "key-check", "and asks again");
  const mark = "account-key-saved." + owner.accountId + ".json";
  delete storage.files[mark];
  closeServer();
  settle();
  check(storage.files[mark] === undefined, "closing the question keeps the reminder");
  exportKey(picker);
  confirmKeyFile();
  settle();
  check(storage.files[mark] !== undefined, "only Yes ends the reminder");
  check(serverError.value === "" && serverScreen.value === "", "nothing stays open");
  noPicker = false;
  serverNotice.value = "";
}

function changePassword(owner: AccountKeys) {
  openChangePassword();
  passwordInput.value = " short ";
  newPasswordInput.value = "Ünïcode pass";
  node.accounts[owner.accountId].twoFactor = true;
  submitChangePassword();
  settle();
  check(serverScreen.value === "two-factor", "2FA asked");
  codeInput.value = "123 456";
  submitCode();
  settle();
  check(notice() === "password_changed", "changed: " + serverError.value);
  node.accounts[owner.accountId].twoFactor = false;
  serverNotice.value = "";
}

function signOutKeepsKey(owner: AccountKeys) {
  const token = (session.value as BoundSession).value.token;
  openSignOut();
  confirmSignOut();
  settle();
  for (let i = 0; i < 100 && notice() === ""; i++) {
    pollServer();
  }
  check(notice() === "signed_out", "signed out online");
  check(accountOwner.value === "", "no selection");
  check(node.sessions[token] === undefined, "session revoked");
  check(store.retained(owner.accountId) !== undefined, "key retained");
  // Returning on this device uses the retained key without a file.
  signIn("mira", " short ");
  check(serverError.value === "password", "old password fails");
  signIn("mira", "Ünïcode pass");
  check(serverError.value === "", "retained key signs in: " + serverError.value);
  check(accountOwner.value === owner.accountId, "retained key selected");
  check(store.retained(owner.accountId) === undefined, "retained slot cleared");
}

// Offline sign-out still finishes locally and keeps the key.
function offlineSignOut(owner: AccountKeys) {
  check(accountOwner.value === owner.accountId, "signed in before going offline");
  node.down = true;
  openSignOut();
  confirmSignOut();
  settle();
  for (let i = 0; i < 100 && notice() === ""; i++) {
    pollServer();
  }
  node.down = false;
  check(notice() === "signed_out_offline", "offline sign-out notice: " + notice());
  serverNotice.value = "";
  check(accountOwner.value === "", "signed out locally");
  check(store.retained(owner.accountId) !== undefined, "key kept offline");
}

// Every document that names the account, apart from app records.
function traces(id: string): string[] {
  const found: string[] = [];
  for (const name in storage.files) {
    if (
      !name.startsWith("entity-record") &&
      (name.indexOf(id) >= 0 || storage.files[name].indexOf(id) >= 0)
    ) {
      found.push(name);
    }
  }
  return found;
}

function deletesAccount() {
  device();
  signUp("gone", "pw");
  const id = accountOwner.value;
  check(id !== "" && node.accounts[id] !== undefined, "account to delete");
  storage.files["entity-record.sample"] = "kept";
  // Cancelling asks the server nothing.
  let asks = node.log.length;
  openDeleteAccount();
  check(serverScreen.value === "delete", "asks first");
  closeServer();
  check(node.log.length === asks && accountOwner.value === id, "cancel keeps the account");
  // Offline nothing changes, and sync goes on.
  node.down = true;
  openDeleteAccount();
  confirmDeleteAccount();
  settle();
  node.down = false;
  check(serverError.value === "node" && serverScreen.value === "delete", "offline says so");
  check(accountOwner.value === id && syncScope() !== undefined, "offline keeps all");
  // A two-step code is asked for; the lost reply is settled by trying again.
  node.accounts[id].twoFactor = true;
  confirmDeleteAccount();
  settle();
  check(serverScreen.value === "two-factor", "asks for the code: " + serverError.value);
  node.dropNext = "delete";
  codeInput.value = "123456";
  submitCode();
  settle();
  check(node.accounts[id] === undefined, "server deleted it");
  check(serverError.value === "node" && accountOwner.value === id, "reply lost");
  asks = node.log.length;
  confirmDeleteAccount();
  settle();
  check(node.log.length > asks, "asks the server again");
  check(accountOwner.value === "", "no account selected");
  check(notice() === "account_deleted", "says so: " + notice());
  check(session.value === undefined, "session dropped");
  check(traces(id).length === 0, "left on the device: " + traces(id).join(", "));
  check(storage.files["entity-record.sample"] === "kept", "app data stays");
  check(node.accounts[id] === undefined, "nothing created it again");
  serverNotice.value = "";
}

function deletesUnnamed() {
  device();
  allowTemporaryAccounts(true);
  settle();
  nextTemporaryAccount();
  allowTemporaryAccounts(false);
  const id = accountOwner.value;
  check(id !== "" && accountTemporary.value, "account without a name");
  // It never reached the server, which then has nothing to delete.
  openDeleteAccount();
  confirmDeleteAccount();
  settle();
  check(accountOwner.value === "" && notice() === "account_deleted", "unnamed deleted");
  check(traces(id).length === 0, "left on the device: " + traces(id).join(", "));
  serverNotice.value = "";
}

// A host that makes accounts by itself makes one that stays on the device, takes
// over the records and asks no server until the person signs up.
function staysLocalAfterDeletion() {
  device();
  signUp("stays", "pw");
  const id = accountOwner.value;
  allowTemporaryAccounts(true);
  openDeleteAccount();
  confirmDeleteAccount();
  settle();
  nextTemporaryAccount();
  const local = accountOwner.value;
  check(local !== "" && local !== id, "a new account on the device");
  check(accountTemporary.value && accountLocal.value, "made after a deletion");
  check(temporaryStatus(local).join === id, "takes over the records");
  check(joinedTemporary(local, id), "records taken");
  settle();
  check(temporaryStatus(local).join === "", "once");
  check(traces(id).length === 0, "left on the device: " + traces(id).join(", "));
  const asks = node.log.length;
  check(syncScope() === undefined, "nothing syncs");
  // The same after a restart.
  store = accountStore(storage, keys, vault);
  connectAccounts(store);
  settle();
  check(accountOwner.value === local && accountLocal.value, "still local after a restart");
  check(syncScope() === undefined && node.log.length === asks, "still nothing syncs");
  serverNotice.value = "";
  signUp("again", "pw");
  check(accountOwner.value === local && !accountTemporary.value, "becomes the account");
  check(!accountLocal.value && syncScope() !== undefined, "and syncs from now on");
  // A later sign-out is no deletion.
  openSignOut();
  confirmSignOut();
  settle();
  nextTemporaryAccount();
  check(accountTemporary.value && !accountLocal.value, "a sign-out makes a normal one");
  allowTemporaryAccounts(false);
  serverNotice.value = "";
}

function importOwner(owner: AccountKeys) {
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  nextName = "entity-mira.key";
  importKey(picker);
  settle();
  confirmImport();
  settle();
  check(accountOwner.value === owner.accountId, "imported account: " + serverError.value);
}

// A host that offers Dew without an account: the guest carries only Dew, and
// what was bought survives both ways out of the guest.
function guestCarriesDew(owner: AccountKeys) {
  device();
  explainGuestDew(() => "note");
  allowGuestDew(true);
  const asks = node.log.length;
  nextTemporaryAccount();
  const guest = accountOwner.value;
  check(guest !== "" && accountTemporary.value, "a guest is made by itself");
  check(dewAccount.value === guest, "it holds the Dew");
  check(hostAccount.value === "" && signedInAccount.value === "", "the host sees no account");
  check(hostSession()?.owner === "", "nor a session of one");
  const shown = hostSession()?.store.profile("").read();
  check(shown?.ok === true && shown.value.owner_id === guest, "the guest's profile is shown");
  settle();
  check(syncScope() === undefined && node.log.length === asks, "no server before Dew is opened");
  openGuestDew();
  check(syncScope()?.owner === guest, "connects for Dew");
  check(guestDewNote() === "", "nothing to explain yet");
  check(carryGuestDew(guest), "kept before paying");
  settle();
  check(guestDewNote() === "note", "a sign-in explains where the Dew stays");
  openDewSignUp();
  check(!settingPassword.value && knownServer.value, "asks for an account on its server");
  closeServer();
  signUp("keeper", "pw");
  check(accountOwner.value === guest && hostAccount.value === guest, "becomes the account");
  check(dewAccount.value === guest && signedInAccount.value === guest, "with its Dew");
  check(!store.carriesDew(guest) && guestDewNote() === "", "no guest left");

  // Signing in to another account keeps the guest's key, and it comes back.
  device();
  nextTemporaryAccount();
  const second = accountOwner.value;
  check(carryGuestDew(second), "second guest kept");
  settle();
  importOwner(owner);
  check(store.retained(second) !== undefined, "the key that spends the Dew is kept");
  check(hostAccount.value === owner.accountId, "the host has its account");
  openSignOut();
  confirmSignOut();
  settle();
  nextTemporaryAccount();
  check(accountOwner.value === second && hostAccount.value === "", "the guest is back");
  check(store.carriesDew(second), "and still carries its Dew");

  // A guest that never bought leaves nothing behind.
  device();
  nextTemporaryAccount();
  const empty = accountOwner.value;
  importOwner(owner);
  check(store.retained(empty) === undefined, "an empty guest's key is dropped");
  allowGuestDew(false);
}

// The next account made by itself waits two seconds after the last one.
function nextTemporaryAccount() {
  const until = Date.now() + 5000;
  while (accountOwner.value === "" && Date.now() < until) {
    pollAccounts();
    pollServer();
  }
}

function deletesWithPin() {
  device();
  signUp("pinned", "pw");
  const id = accountOwner.value;
  openPin();
  saved = "";
  pinNewInput.value = "2468";
  pinConfirmInput.value = "2468";
  submitPinSetup();
  settle();
  check(pinEnabled.value && saved === "", "PIN set without exporting a key: " + serverError.value);
  serverNotice.value = "";
  openDeleteAccount();
  check(serverScreen.value === "unlock", "asks for the PIN first");
  pinInput.value = "1111";
  submitUnlock();
  settle();
  check(node.accounts[id] !== undefined && serverScreen.value === "unlock", "wrong PIN");
  pinInput.value = "2468";
  submitUnlock();
  settle();
  check(serverScreen.value === "delete", "then the question: " + serverScreen.value);
  confirmDeleteAccount();
  settle();
  check(accountOwner.value === "" && notice() === "account_deleted", "deleted with a PIN");
  check(traces(id).length === 0 && !pinEnabled.value, "left: " + traces(id).join(", "));
  serverNotice.value = "";
}

function oldServer() {
  device();
  node.capability = false;
  signUp("legacy", "pw");
  check(serverError.value === "unavailable", "old server: " + serverError.value);
  check(storage.files["account-enrollment.json"] === undefined, "nothing pending");
  check(accountOwner.value === "", "local state intact");
  node.capability = true;
}

// A restart: the same files, a new store and a new account state.
function restart() {
  store = accountStore(storage, keys, vault);
  connectAccounts(store);
  refreshAccount();
  settle();
}

function pinFlows(owner: AccountKeys) {
  // Set: the key is sealed on disk and stays usable in this process.
  openPin();
  check(serverScreen.value === "pin-setup" && pinLimitInput.value === 0, "PIN limit starts off");
  pinNewInput.value = "12";
  pinConfirmInput.value = "12";
  submitPinSetup();
  settle();
  check(serverError.value === "pin-format", "short PIN refused");
  pinNewInput.value = "4826";
  pinConfirmInput.value = "4826";
  // The account is looked at again while the sealed key is still being written.
  delay = 3;
  submitPinSetup();
  for (let i = 0; i < 12; i++) {
    refreshAccount();
    check(!accountLocked.value, "setting a PIN locks nobody out");
    pollServer();
  }
  delay = 0;
  settle();
  check(notice() === "pin_set", "PIN set: " + serverError.value);
  serverNotice.value = "";
  const sealedKey = storage.files["account.key"];
  check(sealedKey.startsWith("entity-account-locked-v1\n"), "key sealed");
  check(sealedKey.indexOf(owner.privateKey) < 0, "no plain key on disk");
  check(pinEnabled.value && !accountLocked.value, "unlocked after setting");
  openAddDirectDevice();
  check(serverScreen.value === "unlock" && directStarts === 0, "no LAN listener before PIN");
  pinInput.value = "4826";
  submitUnlock();
  settle();
  check(pairDirect.value && pairCode.value === "fixture" && directStarts === 1, "PIN resumes LAN");
  confirmPairing();
  check(pairState.value === "completed" && pairComparison.value === "381024", "digits stay visible");
  leaveServer();
  check(!pairDirect.value && !pairLeaving.value, "finished LAN pairing closes");
  // Lock: nothing can sign or sync until the PIN is entered.
  store.lock();
  refreshAccount();
  settle();
  check(accountLocked.value && accountOwner.value === owner.accountId, "locked");
  check(syncScope() === undefined, "no sync while locked");
  openUnlock();
  pinInput.value = "0000";
  submitUnlock();
  settle();
  check(serverError.value === "pin" && store.pin().failures === 1, "wrong PIN counted");
  pinInput.value = "4826";
  submitUnlock();
  settle();
  check(!accountLocked.value && store.pin().failures === 0, "unlocked");
  store.lock();
  for (let i = 0; i < 6; i++) {
    restart();
    check(!run(store.unlock("0000")).ok && !store.pin().unlocked, "wrong PIN refused");
  }
  check(store.pin().limit === 0 && run(store.unlock("4826")).ok, "no default lockout");
  refreshAccount();
  settle();
  openPin();
  pinInput.value = "4826";
  pinLimitInput.value = 10;
  submitPinChange();
  settle();
  check(store.pin().limit === 10, "change limit without changing PIN");
  serverNotice.value = "";
  openPin();
  check(pinLimitInput.value === 10, "limit shown when reopened");
  pinLimitInput.value = 0;
  pinInput.value = "4826";
  submitPinChange();
  settle();
  check(store.pin().limit === 0, "turn limit back off");
  serverNotice.value = "";
  // A wrong PIN for the export locks the account, asks again and then exports.
  saved = "";
  exportKey(picker);
  check(serverScreen.value === "unlock", "export asks for the PIN");
  for (const wrong of ["1111", "2222"]) {
    pinInput.value = wrong;
    submitUnlock();
    settle();
    check(accountLocked.value, "a wrong PIN locks");
    check(accountAction.value === "server", "the page stays open");
    check(serverScreen.value === "unlock" && serverError.value === "pin", "and says so");
  }
  pinInput.value = "4826";
  submitUnlock();
  settle();
  check(!accountLocked.value && notice() === "key_saved", "then exports: " + serverError.value);
  check(readRecovery(saved, keys).ok, "the key");
  serverNotice.value = "";
  // The same on the page that changes the PIN.
  openPin();
  pinInput.value = "1111";
  pinNewInput.value = "135790";
  pinConfirmInput.value = "135790";
  submitPinChange();
  settle();
  check(serverScreen.value === "unlock" && serverError.value === "pin", "asks for the old PIN");
  pinInput.value = "4826";
  submitUnlock();
  settle();
  check(serverScreen.value === "pin-change", "back to changing it");
  closeServer();
  // Change, then turn off.
  openPin();
  check(serverScreen.value === "pin-change", "change opens");
  pinInput.value = "4826";
  pinNewInput.value = "135790";
  pinConfirmInput.value = "135790";
  submitPinChange();
  settle();
  check(notice() === "pin_changed", "PIN changed: " + serverError.value);
  serverNotice.value = "";
  openPin();
  pinInput.value = "135790";
  disablePin();
  settle();
  check(notice() === "pin_off", "PIN off: " + serverError.value);
  serverNotice.value = "";
  check(readRecovery(storage.files["account.key"], keys).ok, "plain key restored");
  check(storage.files["account-pin.json"] === undefined, "PIN removed");
  // A PIN survives sign-out and guards the retained key.
  openPin();
  pinNewInput.value = "2468";
  pinConfirmInput.value = "2468";
  submitPinSetup();
  settle();
  serverNotice.value = "";
  openSignOut();
  confirmSignOut();
  settle();
  for (let i = 0; i < 100 && notice() === ""; i++) {
    pollServer();
  }
  serverNotice.value = "";
  check(accountOwner.value === "", "signed out with PIN");
  const retained = JSON.stringify(storage.files["account-retained.json"]);
  check(retained.indexOf(owner.privateKey) < 0, "retained key sealed");
  store.lock();
  signIn("mira", "Ünïcode pass");
  check(serverScreen.value === "unlock", "retained key asks for the PIN");
  pinInput.value = "2468";
  submitUnlock();
  settle();
  check(serverError.value === "", "PIN then login: " + serverError.value);
  check(accountOwner.value === owner.accountId, "back in");
  check(storage.files["account.key"].startsWith("entity-account-locked-v1\n"), "still sealed");
  // Forgotten PIN: the key file replaces the protected key.
  store.lock();
  refreshAccount();
  settle();
  openUnlock();
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  nextName = "entity-mira.key";
  forgotPin();
  settle();
  check(
    serverScreen.value === "pin-recovery" && accountLocked.value,
    "says first what it takes"
  );
  check(storage.files["account-pin.json"] !== undefined, "and changes nothing yet");
  // The key of another account is refused.
  const stranger = createKeys(keys);
  check(stranger.ok, "another account");
  if (!stranger.ok) {
    return;
  }
  nextOpen = writeRecovery({ keys: stranger.keys, context: "" }) as string;
  openPinRecovery(picker);
  settle();
  check(serverError.value === "wrong-key" && accountLocked.value, "another account's key");
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  openPinRecovery(picker);
  settle();
  check(notice() === "pin_off", "forgot PIN: " + serverError.value);
  serverNotice.value = "";
  check(!accountLocked.value && readRecovery(storage.files["account.key"], keys).ok, "file key");
  // Only an explicit limit requires the file again. Test a non-default count.
  openPin();
  pinLimitInput.value = 3;
  pinNewInput.value = "9999";
  pinConfirmInput.value = "9999";
  submitPinSetup();
  settle();
  serverNotice.value = "";
  storage.files["entity-record.sample"] = "kept";
  store.lock();
  refreshAccount();
  settle();
  for (let i = 0; i < 3; i++) {
    // Each count is stored before its comparison, so restarts keep it.
    restart();
    openUnlock();
    pinInput.value = "1111";
    submitUnlock();
    settle();
    if (i < 2) {
      check(store.pin().limit === 3 && store.pin().failures === i + 1, "count kept across restarts: " + store.pin().failures);
    }
  }
  check(notice() === "pin_locked", "locked out");
  serverNotice.value = "";
  check(storage.files["account.key"] === undefined, "protected key removed");
  check(storage.files["account-pin.json"] === undefined, "PIN removed after lockout");
  check(storage.files["entity-record.sample"] === "kept", "records kept");
  check(accountOwner.value === "", "device needs the key file again");
}

function run(operation: { poll: () => AccountChange | undefined }): AccountChange {
  for (let i = 0; i < 1000; i++) {
    const result = operation.poll();
    if (result !== undefined) {
      return result;
    }
  }
  throw new Error("operation did not finish");
}

// PIN files that fail, or commit while their result never arrives: the app
// quitting right after the raised count was stored.
function pinTrap(base: RemovableDocuments & { files: { [name: string]: string } }) {
  const trap = { mode: "" };
  const wrapped = {
    files: base.files,
    ready: base.ready,
    failed: base.failed,
    read: base.read,
    write: base.write,
    remove: base.remove,
    removeIf: base.removeIf,
    writeIf: (name: string, text: string, expected: { missing?: boolean; text?: string }) => {
      if (name === "account-pin.json" && trap.mode === "fail") {
        return { done: () => false, failed: () => true, conflict: () => false };
      }
      const write = base.writeIf(name, text, expected);
      if (name === "account-pin.json" && trap.mode === "quit") {
        return { done: () => false, failed: () => false, conflict: () => false };
      }
      return write;
    }
  };
  return { trap, storage: wrapped };
}

function pinAttemptChecks(owner: AccountKeys) {
  const trapped = pinTrap(storage);
  let pins = accountStore(trapped.storage, keys, vault);
  check(run(pins.setPin(owner.accountId, "5172")).ok, "PIN for the attempt checks");
  pins.lock();
  // Quit after the raised count is stored, before the comparison.
  trapped.trap.mode = "quit";
  const quitting = pins.unlock("5172");
  check(quitting.poll() === undefined, "the entry waits for its count");
  check(!pins.pin().unlocked, "nothing opens before the comparison");
  trapped.trap.mode = "";
  pins = accountStore(trapped.storage, keys, vault);
  check(pins.pin().failures === 1, "the interrupted entry stays counted");
  // A failed count write: no comparison and a named error.
  trapped.trap.mode = "fail";
  const failed = run(pins.unlock("5172"));
  check(!failed.ok && failed.error === "pin-attempt", "failed count write: " + JSON.stringify(failed));
  check(pins.pin().failures === 1 && !pins.pin().unlocked, "no comparison without the count");
  trapped.trap.mode = "";
  // Two entries at once cannot share one attempt.
  const first = pins.unlock("0000"),
    second = pins.unlock("5172");
  const a = run(first),
    b = run(second);
  check(!a.ok && a.error === "pin", "first entry counted: " + JSON.stringify(a));
  check(!b.ok && b.error === "changed", "second entry refused: " + JSON.stringify(b));
  check(pins.pin().failures === 2, "one attempt each");
  // Changing or turning off the PIN counts the same way.
  check(!run(pins.changePin("0000", "8642")).ok && pins.pin().failures === 3, "wrong PIN on change counted");
  check(run(pins.unlock("5172")).ok && pins.pin().failures === 0, "the right PIN resets the count");
  check(run(pins.disablePin("5172")).ok && storage.files["account-pin.json"] === undefined, "PIN off");
  check(readRecovery(storage.files["account.key"], keys).ok, "plain key again");
  restart();
}

// Breeze 2.2.0 (Entity bd3c47a, mesh 6a44594) kept a signed-in identity as
// account.key in the same recovery format, beside accounts.json, its profile,
// the sync device key and its records. After the update the identity must stay
// selected and syncing, without any prompt, and every one of those files must
// stay as it was.
function releasedFiles(): { [name: string]: string } {
  const released = ["account.key", "accounts.json", "device.mldsa44.key", "entity-record.sample"];
  const old: { [name: string]: string } = {};
  for (const name in storage.files) {
    if (released.indexOf(name) >= 0 || (name.startsWith("entity.") && name.endsWith(".json"))) {
      old[name] = storage.files[name];
    }
  }
  return old;
}

function upgradeFrom220(owner: AccountKeys, old: { [name: string]: string }) {
  check(old["account.key"] !== undefined && old["entity." + owner.accountId + ".json"] !== undefined,
    "2.2.0 key and profile present: " + Object.keys(old).join(","));
  device();
  for (const name in old) {
    storage.files[name] = old[name];
  }
  refreshAccount();
  settle();
  check(accountOwner.value === owner.accountId, "2.2.0 identity still selected");
  check(!accountLocked.value && serverScreen.value === "", "no PIN or sign-in prompt");
  check(syncScope() !== undefined, "sync continues after the update");
  for (const name in old) {
    check(storage.files[name] === old[name], "2.2.0 file unchanged: " + name);
  }
}

function openFile(text: string, password: string) {
  const operation = openKeyFile(text, password, { start, poll, cancel }, keys);
  for (let i = 0; i < 100000000; i++) {
    const result = operation.poll();
    if (result.state !== "pending") {
      return result;
    }
  }
  throw new Error("key file did not open");
}

// Every released key-file format opens to the same identity and context.
function keyFiles() {
  const f = keyFormats;
  const v1 =
    "account-key-v1\nalgorithm=ML-DSA-44\npublic_id=" + f.accountId + "\npublic_key=" +
    f.publicKey + "\nprivate_key=" + f.privateKey + "\n";
  const context = "self_context=" + encodeHex(encodeUtf8(f.context)) + "\n";
  const cases: { name: string; text: string; password: string; context: string }[] = [
    { name: "account-key-v1", text: v1, password: "", context: "" },
    { name: "self_context", text: v1 + context, password: "", context: f.context },
    { name: "CRLF", text: v1.split("\n").join("\r\n"), password: "", context: "" },
    { name: "BOM", text: "\ufeff" + v1, password: "", context: "" },
    {
      name: "uppercase hex",
      text: v1.replace(f.publicKey, f.publicKey.toUpperCase()).replace(f.privateKey, f.privateKey.toUpperCase()),
      password: "",
      context: ""
    },
    {
      name: "ksync-account-key-v1",
      text:
        "ksync-account-key-v1\npublic_id=" + f.accountId + "\npublic_key=" + f.publicKey +
        "\nsecret_key=" + f.privateKey + "\n",
      password: "",
      context: ""
    },
    {
      name: "exported_key JSON",
      text: JSON.stringify({ version: 1, exported_key: v1 + context }),
      password: "",
      context: f.context
    },
    { name: "ksync-account-key-v2", text: f.pbkdf2, password: f.password, context: f.context },
    { name: "mesh-account-key-v3", text: f.xchacha, password: f.password, context: f.context }
  ];
  for (let i = 0; i < cases.length; i++) {
    const item = cases[i];
    const result = openFile(item.text, item.password);
    check(result.state === "opened", item.name + " opens: " + JSON.stringify(result));
    if (result.state === "opened") {
      check(result.recovery.keys.accountId === f.accountId, item.name + " ID");
      check(result.recovery.keys.privateKey === f.privateKey, item.name + " key bytes");
      check(result.recovery.context === item.context, item.name + " context");
    }
  }
  check(keyFileKind(f.pbkdf2) === "encrypted" && keyFileKind(f.xchacha) === "encrypted", "kinds");
  const wrong = openFile(f.xchacha, "not the password");
  check(wrong.state === "error" && wrong.error === "password", "wrong file password");
  const other = v1.replace("public_id=" + f.accountId, "public_id=" + "0".repeat(64));
  check(keyFileKind(other) === "unknown", "mismatched public ID refused");
  check(keyFileKind("not a key") === "unknown", "unknown text refused");
}


// ---- Local device pairing ---------------------------------------------------

// Another device, outside this harness's controller: its own store and the
// pairing API directly. Pairing polls the relay once per clock second.
function otherDevice(owner: AccountKeys | undefined): AccountStore {
  const other = accountStore(memory(), keys, vault);
  for (let i = 0; i < 1000 && !other.ready(); i++) {
    other.read();
  }
  if (owner !== undefined) {
    const selecting = other.select(owner, {
      expectedOwner: "",
      keepProfile: false,
      created: false,
      context: ""
    });
    for (let i = 0; ; i++) {
      const done = selecting.poll();
      if (done !== undefined) {
        check(done.ok, "other device selects its account");
        break;
      }
      check(i < 100000, "other device selection settles");
    }
  }
  return other;
}

function pairWith(other: AccountStore, mode: "show" | "scan", code: string): PairingOperation {
  return startPairing(
    { mode, code, origin, store: other, keys, now: () => node.time, current: () => true },
    transport()
  );
}

// Runs both sides until `until` holds, a second of clock per round.
function exchange(other: PairingOperation, until: () => boolean, what: string) {
  for (let i = 0; i < 400; i++) {
    if (until()) {
      return;
    }
    node.time += 1;
    other.poll();
    pollAccounts();
    pollServer();
  }
  throw new Error(what + " did not happen: " + pairState.value + " / " + other.snapshot().state);
}

function addDevice(owner: AccountKeys) {
  // This signed-in device sends; a new, empty device scans its code.
  openAddDevice();
  check(serverScreen.value === "pair-show" && pairCode.value.startsWith("inbe-link:2:"), "code shown");
  const fresh = otherDevice(undefined);
  const receiver = pairWith(fresh, "scan", pairCode.value);
  check(receiver.snapshot().comparison.length === 6, "receiver shows the digits at once");
  exchange(receiver, () => pairState.value === "confirmation-ready", "sender comparison");
  check(pairComparison.value === receiver.snapshot().comparison, "same six digits on both");
  confirmPairing();
  exchange(receiver, () => receiver.snapshot().state === "received", "receiver gets the account");
  check(notice() === "pair_sent" && serverScreen.value === "", "sender done: " + notice());
  serverNotice.value = "";
  receiver.confirm();
  exchange(receiver, () => receiver.snapshot().state === "completed", "receiver import");
  const read = fresh.read();
  check(read.ok && read.keys !== undefined && read.keys.accountId === owner.accountId, "new device has the account");
  check(accountOwner.value === owner.accountId, "sender keeps its account");
}

function pairDuringSignIn(owner: AccountKeys) {
  device();
  signIn("mira", "Ünïcode pass");
  check(serverScreen.value === "need-key", "sign-in needs the key: " + serverScreen.value + " " + serverError.value);
  // A mismatched account is refused after the exchange; nothing is selected.
  const stranger = createKeys(keys);
  if (stranger.ok) {
    openPairDevice();
    check(serverScreen.value === "pair-scan", "scan screen");
    const sender = pairWith(otherDevice(stranger.keys), "show", "");
    pairInput.value = sender.snapshot().code;
    submitPairCode();
    exchange(sender, () => sender.snapshot().state === "confirmation-ready", "stranger digits");
    sender.confirm();
    exchange(sender, () => pairState.value === "received", "stranger account received");
    confirmPairing();
    settle();
    check(serverError.value === "wrong-key" && serverScreen.value === "need-key", "other account refused: " + serverError.value);
    check(accountOwner.value === "" && session.value === undefined, "selection untouched");
  }
  // A code that is not a pairing code, or one for another node, is refused.
  openPairDevice();
  pairInput.value = "inbe-link:2:nonsense";
  submitPairCode();
  check(serverError.value === "pair-code" && pairState.value === "", "bad code refused");
  const elsewhere = pairWith(otherDevice(owner), "show", "");
  const foreign = elsewhere.snapshot().code.replace(origin, "http://127.0.0.1:8931");
  pairInput.value = foreign;
  submitPairCode();
  check(serverError.value === "pair-code", "code for another node refused");
  elsewhere.cancel();
  // The owner's other device: the key continues the sign-in like a key file.
  const sender = pairWith(otherDevice(owner), "show", "");
  pairInput.value = sender.snapshot().code;
  submitPairCode();
  check(serverError.value === "" && pairComparison.value.length === 6, "digits shown");
  exchange(sender, () => sender.snapshot().state === "confirmation-ready", "sender digits");
  check(sender.snapshot().comparison === pairComparison.value, "both show the same digits");
  sender.confirm();
  exchange(sender, () => pairState.value === "received", "account received");
  check(accountOwner.value === "", "nothing selected before confirming");
  confirmPairing();
  settle();
  check(serverError.value === "", "signed in after pairing: " + serverError.value);
  check(accountOwner.value === owner.accountId, "paired key selected after login");
  check(session.value !== undefined && session.value.clientId !== "", "device session");
  for (const grant in node.grants) {
    check(node.grants[grant].used, "grant consumed");
  }
}

function pairFromGuest(owner: AccountKeys) {
  device();
  // A code for a node this device does not use shows it before contacting it.
  openPairDevice();
  const unknown = pairWith(otherDevice(owner), "show", "");
  pairInput.value = unknown.snapshot().code;
  submitPairCode();
  settle();
  check(
    serverError.value === "" && pairServer.value === origin && pairState.value === "",
    "unknown node shown first"
  );
  submitPairCode();
  exchange(unknown, () => unknown.snapshot().state === "confirmation-ready", "agreed node");
  check(unknown.snapshot().comparison === pairComparison.value, "same digits there");
  unknown.cancel();
  closeServer();
  settle();
  check(pairServer.value === "", "asks again next time");
  editNodes((value) => {
    value.nodes.push(origin);
    return true;
  });
  settle();
  openPairDevice();
  check(serverScreen.value === "pair-scan", "guest scan screen");
  const sender = pairWith(otherDevice(owner), "show", "");
  pairInput.value = sender.snapshot().code;
  submitPairCode();
  exchange(sender, () => sender.snapshot().state === "confirmation-ready", "guest digits");
  sender.confirm();
  exchange(sender, () => pairState.value === "received", "guest receives");
  confirmPairing();
  settle();
  check(accountOwner.value === owner.accountId, "guest device now has the account");
  check(session.value === undefined, "no node session without a sign-in");
}

// The camera of the Entity app, held against what `shown` says is in front of it.
function pairWithCamera(owner: AccountKeys) {
  let state = "",
    frame = 0,
    shown = "",
    decoded = 0;
  const status = () => ({
    state,
    reason: state === "denied" ? "blocked" : "",
    frame,
    preview: undefined,
    luma: state === "live" ? { __ziranImage: 1 } : undefined
  });
  connectPairingScanner({
    open: () => {
      state = "permission";
      return status();
    },
    poll: () => {
      frame++;
      return status();
    },
    close: () => {
      state = "";
    },
    settings: status,
    decode: () => {
      decoded++;
      return shown;
    }
  });
  const off = () => state === "";
  const look = (text: string, frames: number) => {
    shown = text;
    for (let i = 0; i < frames; i++) {
      pollServer();
    }
  };
  device();
  openPairDevice();
  look("", 5);
  check(pairCamera.value === "permission" && decoded === 0, "waits for the permission");
  state = "denied";
  look("", 1);
  check(
    pairCamera.value === "denied" && pairCameraReason.value === "blocked",
    "refused"
  );
  closeServer();
  settle();
  openPairDevice();
  state = "live";
  look("", 9);
  check(pairCamera.value === "live" && decoded === 3, "reads every third picture");
  look("https://example.org\nWIFI:S:home;;", 3);
  check(serverError.value === "" && !off(), "another code is ignored");
  look("inbe-link:2:nonsense", 3);
  check(
    serverError.value === "pair-code" && !off(),
    "a broken code keeps looking"
  );
  // Seen between other codes, for a server this device does not use.
  const sender = pairWith(otherDevice(owner), "show", "");
  look("https://example.org\n" + sender.snapshot().code, 3);
  check(
    serverError.value === "" && pairServer.value === origin,
    "names the server first"
  );
  check(off() && pairState.value === "", "the camera is off, nothing is sent");
  submitPairCode();
  exchange(sender, () => sender.snapshot().state === "confirmation-ready", "seen code");
  check(
    sender.snapshot().comparison === pairComparison.value,
    "same digits after a scan"
  );
  // Escape asks; the pairing goes on behind the question.
  leaveServer();
  check(pairLeaving.value && pairState.value !== "", "asks before a pairing ends");
  stayPairing();
  check(!pairLeaving.value && serverScreen.value === "pair-scan", "stays");
  leaveServer();
  sender.confirm();
  exchange(sender, () => pairState.value === "received", "account after a scan");
  confirmPairing();
  settle();
  check(accountOwner.value === owner.accountId, "a scanned code brings the account");
  check(!pairLeaving.value, "a finished pairing takes the question along");
  // Leaving the page lets go of the camera.
  device();
  openPairDevice();
  state = "live";
  look("", 2);
  leaveServer();
  check(!pairLeaving.value, "nothing to ask before a device was found");
  settle();
  check(off() && pairCamera.value === "", "the camera is off after leaving");
}

// Exercise the controller independently of the socket provider. This fixture
// hands over a synthetic recovery only on the receiving device's confirmation.
let directStarts = 0, directDisposed = false;
function offerTestPairing(owner: AccountKeys) {
  offerDirectPairing({
    parse: (text) => text === "fixture" ? { sends: true } : undefined,
    start: (options) => {
      directStarts++;
      const sending = options.mode === "show";
      const result: LanPairingSnapshot = {
        address: "", expiresAt: node.time + 590, open: true,
        role: sending ? "sender" : "receiver",
        state: sending ? "confirmation-ready" : "received",
        comparison: "381024", code: sending ? "fixture" : "", error: ""
      };
      return {
        snapshot: () => result,
        dispose: () => { result.open = false; directDisposed = true; },
        poll: () => {
          if (result.state === "completed" || result.state === "cancelled") result.open = false;
          return result;
        },
        confirm: () => {
          if (!sending) check(options.deliver?.({ keys: owner, context: "" }) === true, "delivery");
          result.state = "completed";
          return result;
        },
        cancel: () => {
          result.state = "cancelled";
          return result;
        }
      };
    }
  });
}

function directGuest(owner: AccountKeys) {
  device();
  const nodes = JSON.stringify(profile.value.nodes);
  openPairDirectDevice();
  pairInput.value = pairWith(otherDevice(owner), "show", "").snapshot().code;
  submitPairCode();
  check(serverError.value === "pair" && directStarts === 1, "LAN rejects relay codes");
  pairInput.value = "fixture";
  submitPairCode();
  check(pairState.value === "received" && accountOwner.value !== owner.accountId, "approval required");
  closeServer();
  check(directDisposed && accountOwner.value === "", "closing releases LAN without importing");
  openPairDirectDevice();
  pairInput.value = "fixture";
  submitPairCode();
  confirmPairing();
  settle();
  check(accountOwner.value === owner.accountId, "approved LAN import");
  check(session.value === undefined && syncScope() === undefined, "no sync grant");
  check(JSON.stringify(profile.value.nodes) === nodes, "no LAN node added");
  restart();
  check(accountLocal.value && asked.length === 0 && syncScope() === undefined, "LAN stays local after restart");
}

export function main(): void {
  keyFiles();
  followOutsideChanges();
  const owner = newAccount();
  collision();
  connectExisting();
  signInKnownAccount(owner);
  importAsksForServer(owner);
  sharedSignIn(owner);
  signInNewDevice(owner);
  exportRoundTrip(owner);
  check(!directPairingOffered.value, "direct pairing off by default");
  openAddDirectDevice();
  openPairDirectDevice();
  check(!pairingOffered.value, "pairing off by default");
  const before = serverScreen.value;
  openAddDevice();
  openPairDevice();
  check(serverScreen.value === before, "no pairing screen unless offered");
  offerTestPairing(owner);
  check(!pairingOffered.value, "offering LAN leaves relay off");
  offerPairing({ start: startPairing, bound: boundTransport, parse: parseCode });
  addDevice(owner);
  changePassword(owner);
  signOutKeepsKey(owner);
  pinFlows(owner);
  // The lockout removed the key from this device: sign in with the key file.
  signIn("mira", "Ünïcode pass");
  check(serverScreen.value === "need-key", "key file needed after lockout");
  nextOpen = writeRecovery({ keys: owner, context: "" }) as string;
  nextName = "entity-mira.key";
  importKey(picker);
  settle();
  confirmImport();
  settle();
  check(accountOwner.value === owner.accountId, "the key file brings the account back");
  check(storage.files["entity-record.sample"] === "kept", "local records kept after the lockout");
  pinAttemptChecks(owner);
  const signedIn220 = releasedFiles();
  offlineSignOut(owner);
  pairDuringSignIn(owner);
  pairFromGuest(owner);
  directGuest(owner);
  pairWithCamera(owner);
  oldServer();
  deletesAccount();
  deletesUnnamed();
  staysLocalAfterDeletion();
  guestCarriesDew(owner);
  deletesWithPin();
  upgradeFrom220(owner, signedIn220);
  print("PASS Entity account management flows");
}
