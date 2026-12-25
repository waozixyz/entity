import { print, randomId } from "ziran";
import { documents } from "ziran/storage/documents";
import { now } from "ziran/time/time";
import type { BoundSession, Transport } from "ziran/mesh/login";
import type { Request, Result } from "ziran/http/text";
import type { Recovery } from "ziran/mesh/recovery";
import { createKeys } from "ziran/mesh/keys";
import type { AccountKeys } from "ziran/mesh/keys";
import * as provider_keys from "ziran/mldsa44/keys";
import type {
  PairingOperation,
  PairingOptions,
  PairingSnapshot
} from "./account/pairing/api";
import { accountStore } from "./account/store";
import { accountOwner, connectAccounts, pollAccounts } from "./account/state";
import { signedInAccount } from "./account/temporary";
import { profile } from "./profile/state";
import {
  connectServer,
  confirmPairing,
  enrolledHere,
  followServer,
  backFromPairing,
  pairingOffered,
  directPairingOffered,
  openPairDevice,
  openSignUp,
  pairedUnknown,
  pairInput,
  pairServer,
  pairState,
  pollServer,
  queuePasswordStatus,
  serverScreen,
  submitPairCode
} from "./account/server";
import { connectPairingScanner, observeAccounts, offerPairing } from "./profile/api";
import { relayPairing } from "./account/pairing/api";
import type { ServerServices } from "./account/server";

// A device that received its account by pairing asks the node nothing about
// the password (2026-12-23): its screen offers no password action until a
// sign-in or a status answer proves one. Key imports are different: they ask
// the node (password-status.test.ts). Run like backup.test.ts:
//   XDG_CACHE_HOME=$PWD/build/test-cache ziran/tools/private-app env
//   XDG_CACHE_HOME=$PWD/build/test-cache ziran run pairing-status.test.ts
const origin = "http://127.0.0.1:8930";

// The paired sender's identity is real (the store checks it); the test never
// touches a real account or node.
const keys = {
  generate: provider_keys.generate,
  publicKey: provider_keys.publicKey,
  sign: provider_keys.sign,
  verify: provider_keys.verify
};
const created = createKeys(keys);
check(created.ok, "sender keys");
const one = created.ok ? created.keys.accountId : "";

const requests: Request[] = [];
let scripted: Result | undefined;
const transport: Transport = {
  start: (request: Request): Result => {
    requests.push(request);
    return { state: "started", id: requests.length };
  },
  poll: (): Result => scripted ?? { state: "pending" },
  cancel: (): Result => ({ state: "cancelled" })
};

function check(value: boolean, label: string): void {
  if (!value) throw new Error(label);
}

// Reads through a function, so the compiler keeps every comparison live.
function text(signal: { value: string }): string {
  return signal.value;
}
function flag(signal: { value: boolean }): boolean {
  return signal.value;
}

const senderKeys: AccountKeys = created.ok
  ? created.keys
  : { accountId: "", publicKey: "", privateKey: "" };

function bound(token: string): BoundSession {
  return {
    origin,
    accountId: one,
    clientId: "test",
    value: {
      token,
      alias: "",
      aliasKnown: false,
      picture: 0,
      pictureKnown: false,
      expiresIn: 3600,
      serverTime: 0,
      loginTime: 0,
      expiresAt: now() + 3600
    }
  };
}

const storage = documents("pairing-status-test");
{
  const deadline = Date.now() + 10000;
  while (!storage.ready()) {
    check(!storage.failed() && Date.now() < deadline, "storage ready");
  }
}

// The sender side of the test: digits were compared, and confirming hands
// the account over, exactly where a real exchange completes.
function fakeProtocol(options: PairingOptions): PairingOperation {
  let confirmed = false;
  const snap = (): PairingSnapshot => ({
    state: confirmed ? "completed" : "confirmation-ready",
    role: "receiver",
    code: "",
    comparison: confirmed ? "" : "492813",
    error: ""
  });
  return {
    snapshot: snap,
    poll: snap,
    confirm: (): PairingSnapshot => {
      confirmed = true;
      check(options.deliver !== undefined, "the host receives the key");
      if (options.deliver !== undefined) {
        const recovery: Recovery = { keys: senderKeys, context: "" };
        check(options.deliver(recovery), "the host accepts the key");
      }
      return snap();
    },
    cancel: snap
  };
}

const provider = {
  storage,
  transport,
  session: { value: undefined as BoundSession | undefined },
  keys,
  random: randomId,
  client: () => ({ id: "status-test" }),
  now,
  files: {}
} as unknown as ServerServices;
connectAccounts(accountStore(storage, keys));
connectServer(provider);

function pump(times = 3): void {
  for (let i = 0; i < times; i++) {
    pollAccounts();
    pollServer();
  }
}

function settle(): void {
  const deadline = Date.now() + 10000;
  while (text(accountOwner) === "") {
    check(Date.now() < deadline, "the account settles");
    pump(1);
  }
  pump(2);
}

// Storage settles writes and removals a few reads later, as in the app.
function settleWrite(write: { done: () => boolean; failed: () => boolean } | undefined): void {
  const deadline = Date.now() + 10000;
  while (write !== undefined && !write.done()) {
    check(!write.failed() && Date.now() < deadline, "the write settles");
    pump(1);
  }
}

// A simulated restart discards the in-memory status. Wait for its durable
// record just as we wait for account selection and removal.
function waitForRecord(name: string): void {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const saved = storage.read(name);
    if (saved.ok && !saved.missing) return;
    pump(1);
  }
  throw new Error("record did not settle: " + name);
}

// Registration must not open the host camera or start a relay request.
let opens = 0;
let closes = 0;
let frame = 0;
let observed = "";
observeAccounts((owner, status) => {
  if (status === "ok") observed = owner;
});
const otherNode = "http://127.0.0.1:8931";
const invitation = "inbe-link:2:" + "a".repeat(32) + ":" + "b".repeat(64) + ":s:" + otherNode;
const live = () => ({
  state: "live",
  reason: "",
  frame: ++frame,
  preview: undefined,
  luma: { __ziranImage: 1 }
});
const initialRequests = requests.length;
offerPairing(relayPairing());
connectPairingScanner({
  open: () => {
    opens++;
    return live();
  },
  poll: live,
  close: () => {
    closes++;
  },
  settings: live,
  decode: () => invitation
});
check(flag(pairingOffered) && !flag(directPairingOffered), "relay opt-in is independent");
check(!opens && !closes && requests.length === initialRequests, "registration is idle");
openPairDevice();
check(opens === 1, "the user opened the scanner");
pump(3);
check(text(pairServer) === otherNode && text(pairInput) === invitation, "ask before using a new relay");
check(closes === 1 && requests.length === initialRequests, "scan stops before relay consent");
backFromPairing();
check(closes === 1 && requests.length === initialRequests, "cancel closes without relay I/O");
check(text(accountOwner) === "", "no account selected without confirmation");
offerPairing({
  start: (options: PairingOptions): PairingOperation => fakeProtocol(options),
  bound: (): Transport => transport,
  parse: (text: string) =>
    text === "pair-code"
      ? { id: "1", commitment: "c", sends: true, server: origin }
      : undefined
});

profile.value = { ...profile.value, nodes: [origin], preferred: 0 };
// 1. A fresh device pairs a password-protected account. The arrival itself
//    asks the node for nothing, and the screen offers no password action.
openPairDevice();
check(text(serverScreen) === "pair-scan", "the scan screen is open");
const before = requests.length;
check(flag(pairedUnknown) === false, "nothing is known about a guest");
pairInput.value = "pair-code";
submitPairCode();
check(text(pairState) === "confirmation-ready", "pasted code reaches confirmation");
pump(2);
check(requests.length === before, "the exchange itself sends nothing");
confirmPairing(); // The digits matched: the account arrives.
settle();
check(observed === one, "Profile observer received the confirmed account");
check(text(accountOwner) === one, "the paired account is selected");
check(text(signedInAccount) === one, "the paired screen is signed in, no Sign in");
check(requests.length === before, "pairing asks the node nothing");
check(flag(enrolledHere) === false, "no password is known here");
check(flag(pairedUnknown) === true, "the screen offers no password action");
openSignUp();
check(text(serverScreen) === "", "Set a password stays closed");

// 2. The paired arrival survives an app restart.
waitForRecord("account-paired." + one + ".json");
connectServer(provider);
pump(3);
check(text(accountOwner) === one, "still selected");
check(flag(pairedUnknown) === true, "the paired record survives a restart");
openSignUp();
check(text(serverScreen) === "", "still no password action after a restart");

// 3. A status answer proves the account has no password: the action returns.
//    Only an import asks this; pairing never did. The answer persists.
provider.session.value = bound("token-1");
queuePasswordStatus(one);
pump(4);
check(requests.length > before, "an import asks the node");
scripted = {
  state: "done",
  status: 200,
  body: '{"enrolled":false}',
  etag: "",
  headers: []
};
pump(4);
check(flag(enrolledHere) === false, "still no password on this node");
check(flag(pairedUnknown) === false, "the answer ends the unknown");
openSignUp();
check(text(serverScreen) === "sign-up", "Set a password follows the answer");
serverScreen.value = "";
waitForRecord("account-unenrolled." + one + ".json");
scripted = undefined;
provider.session.value = undefined;
connectServer(provider);
pump(3);
const kept: boolean = pairedUnknown.value;
check(kept === false, "the answer survives a restart");
openSignUp();
check(text(serverScreen) === "sign-up", "and so does the action");
serverScreen.value = "";

// 4. A malformed reply proves nothing and records nothing.
settleWrite(storage.remove("account-unenrolled." + one + ".json"));
connectServer(provider);
pump(3);
check(flag(pairedUnknown) === true, "unknown again without the answer");
provider.session.value = bound("token-2");
queuePasswordStatus(one);
scripted = {
  state: "done",
  status: 200,
  body: '{"oops":1}',
  etag: "",
  headers: []
};
pump(4);
check(flag(pairedUnknown) === true, "a malformed reply keeps the unknown");
openSignUp();
check(text(serverScreen) === "", "and offers no password action");
scripted = undefined;
provider.session.value = undefined;

// 5. A sign-in proves the password instead, and it persists like the answer.
// What a successful sign-in leaves behind on this device:
settleWrite(storage.write(
  "account-server." + one + ".json",
    '{"version":1,"origins":["' + origin + '"]}'
  )
);
followServer(one);
check(flag(enrolledHere) === true, "enrolled");
check(flag(pairedUnknown) === false, "and the unknown ends");
check(text(serverScreen) === "", "the dialog stays closed on its own");

// 6. Signing out offers no password actions, as for any signed-out account.
accountOwner.value = "";
followServer("");
check(flag(pairedUnknown) === false, "no account, no unknown");

print("PASS paired arrival asks nothing and offers no password action");
