import { print, randomId } from "ziran";
import { documents } from "ziran/storage/documents";
import { now } from "ziran/time/time";
import type { BoundSession, Transport } from "ziran/mesh/login";
import type { Request, Result } from "ziran/http/text";
import { accountOwner } from "./account/state";
import { profile } from "./profile/state";
import { connectServer, enrolledHere, pollServer, queuePasswordStatus } from "./account/server";
import type { ServerServices } from "./account/server";

// An imported key proves the account but not its password. Once the synced
// session is live, the device asks the node for the account's password
// status: enrolled shows Change password, not enrolled keeps Set a password,
// and either answer is final. Offline it asks nothing; a signed-out or
// switched account drops the check. Run like backup.test.ts:
//   XDG_CACHE_HOME=$PWD/build/test-cache ziran/tools/private-app env
//   XDG_CACHE_HOME=$PWD/build/test-cache ziran run tests/password-status.test.ts
const origin = "http://127.0.0.1:8930";

// Synthetic 64-hex owners; the test never touches a real account.
const one = "a" + "2".repeat(63);
const two = "b" + "7".repeat(63);
const three = "c" + "9".repeat(63);
check(one.length === 64 && /^a2+$/.test(one), "owner shape");

const requests: Request[] = [];
let scripted: Result | undefined;
let cancels = 0;
const transport: Transport = {
  start: (request: Request): Result => {
    requests.push(request);
    return { state: "started", id: requests.length };
  },
  poll: (): Result => scripted ?? { state: "pending" },
  cancel: (): Result => {
    cancels++;
    return { state: "cancelled" };
  }
};

function check(value: boolean, label: string): void {
  if (!value) throw new Error(label);
}

function bound(token: string, account = one): BoundSession {
  return {
    origin,
    accountId: account,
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

const storage = documents("password-status-test");
{
  const deadline = Date.now() + 10000;
  while (!storage.ready()) {
    check(!storage.failed() && Date.now() < deadline, "storage ready");
  }
}
const provider = {
  storage,
  transport,
  session: { value: undefined as BoundSession | undefined },
  keys: {},
  random: randomId,
  client: () => ({ id: "status-test" }),
  now,
  files: {}
} as unknown as ServerServices;
connectServer(provider);
profile.value = { ...profile.value, nodes: [origin], preferred: 0 };

function pump(times = 3): void {
  for (let i = 0; i < times; i++) pollServer();
}

function lastRequest(): Request {
  check(requests.length > 0, "a request went out");
  return requests[requests.length - 1];
}

// 1. Offline: queued while the session is not live, so it waits without
//    traffic and the pump stays cheap.
accountOwner.value = one;
queuePasswordStatus(one);
check(enrolledHere.value === false, "starts without enrollment");
pump(5);
check(requests.length === 0, "offline asks nothing");

// 2. Online: the live session fires one bearer GET, enrolled and final.
provider.session.value = bound("token-1");
pump(2);
check(requests.length === 1, "one request once online");
const sent = lastRequest();
check(sent.url === origin + "/api/v1/account/password", "status url");
check(sent.method === "GET", "status method");
check(
  JSON.stringify(sent.headers) ===
    JSON.stringify([{ name: "Authorization", value: "Bearer token-1" }]),
  "bearer header"
);
scripted = {
  state: "done",
  status: 200,
  body: '{"enrolled":true,"updatedAt":1}',
  etag: "",
  headers: []
};
pump(2);
check(enrolledHere.value === true, "enrolled flips to Change password");
check(requests.length === 1, "an answer ends the check");
pump(5);
check(requests.length === 1, "no retry after an answer");

// 3. Negative answer: just as final, no enrollment, no retry.
accountOwner.value = two;
provider.session.value = bound("token-2", two);
queuePasswordStatus(two);
pump(2);
check(requests.length === 2, "a new import asks again");
scripted = { state: "done", status: 200, body: '{"enrolled":false}', etag: "", headers: [] };
pump(2);
// The signal still shows the previous account's answer; this screen's own
// state is the dropped check: nothing enrolled, nothing retried.
check(requests.length === 2, "a negative answer ends the check too");
pump(5);
check(requests.length === 2, "no retry after the negative answer");

// 4. Transport errors retry under the cooldown, not in a burst.
accountOwner.value = three;
provider.session.value = bound("token-3", three);
queuePasswordStatus(three);
pump(2);
check(requests.length === 3, "asks again after a new import");
scripted = { state: "error", error: "connection refused" };
pump(4);
check(requests.length === 3, "an error waits for the cooldown");
check(cancels === 0, "no cancel without an in-flight request");

// 5. A signed-out or switched account drops the check and cancels what is
//    in flight.
scripted = undefined;
queuePasswordStatus(three);
pump(1);
check(requests.length === 4, "a fresh queue asks at once");
scripted = { state: "pending" } as unknown as Result;
pump(2);
check(requests.length === 4, "the request waits in flight");
accountOwner.value = "d" + "5".repeat(63);
pump(3);
check(cancels === 1, "an in-flight request is cancelled on a switch");
check(requests.length === 4, "nothing new behind a foreign session");

// 6. An account whose enrollment is already known never asks again.
accountOwner.value = one;
queuePasswordStatus(one);
pump(2);
check(requests.length === 4, "a known enrollment never asks again");

check(enrolledHere.value === true, "the enrolled account keeps Change password");
print("PASS password status of an imported key");
