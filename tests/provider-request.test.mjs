import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

// Exercise the actual job/session dispatcher with host I/O injected. The native
// authorization implementation has its own SDK contract tests; no network or
// cryptographic success is simulated here.
const source = stripTypeScriptTypes(
  await readFile(new URL("../profile/game-services.ts", import.meta.url), "utf8")
)
  .replace(/^import[\s\S]*?from\s+"[^"]+";\s*/gm, "")
  .replace(/\bexport /g, "");
const owner = "1".repeat(64);
const origin = "https://api.waozi.xyz";
const path = "/api/v1/tokens/purchases/walt/intents";
const body = JSON.stringify({ app_id: "inbe", product_id: "dew_500" });

function fixture(device = { id: "device" }) {
  const completions = [];
  const calls = [];
  const requests = [];
  let cancelled = 0;
  let response = { state: "pending" };
  const unexpected = () => assert.fail("unexpected host operation");
  const hosts = {
    pumpCompletionQueues: () => {},
    queuedCompletions: () => completions,
    acknowledgeCompletion: unexpected,
    submitCompletion: unexpected,
    start: unexpected,
    poll: unexpected,
    cancel: unexpected,
    parseJson: (raw) => {
      try {
        return { ok: true, value: JSON.parse(raw) };
      } catch {
        return { ok: false };
      }
    },
    randomId: () => "a".repeat(32),
    sessionValid: () => true,
    startAccountRequest: unexpected,
    parseRewardClaim: unexpected,
    readGameProgress: () => undefined,
    localDate: () => "2026-12-16",
    isObject: (v) => v !== null && typeof v === "object" && !Array.isArray(v),
    ownerAuthorizationRoute: (v) => v === path,
    startOwnerAuthorization: (options, wire) => {
      calls.push({ options, wire });
      return {
        poll: () => response,
        cancel: () => {
          cancelled++;
        }
      };
    }
  };
  const api = new Function(
    ...Object.keys(hosts),
    source + "; return { connectGameServices, pumpGameServices, providerRequest };"
  )(...Object.values(hosts));
  const wire = {
    start: (request) => {
      requests.push(request);
      return { state: "ready", status: 200, body: "{}" };
    },
    poll: unexpected,
    cancel: unexpected
  };
  const deps = {
    storage: { ready: () => false },
    client: () => ({ state: "ready", id: "client" }),
    session: {
      value: { origin, accountId: owner, clientId: "client", value: { token: "token" } }
    },
    keys: { sign: (key, message) => ({ ok: true, signature: key + message }) },
    now: () => 1797443000
  };
  const scope = { owner, origin, keys: { privateKey: "private" }, current: () => true };
  api.connectGameServices(deps, wire, () => device);
  api.pumpGameServices(scope, false);
  return {
    api,
    completions,
    deps,
    scope,
    calls,
    requests,
    wire,
    pump: () => api.pumpGameServices(scope, false),
    post: () => JSON.parse(api.providerRequest("order", "POST", path, body, true)),
    result: () => JSON.parse(api.providerRequest("order", "POST", path, body, false)),
    respond: (value) => {
      response = value;
    },
    cancelled: () => cancelled
  };
}

test("merchant POST uses owner authorization under the purchase app and physical device", () => {
  const f = fixture();
  assert.equal(f.post().status, "pending");
  f.pump();
  assert.equal(f.calls.length, 1);
  assert.equal(f.requests.length, 0);
  const { options, wire } = f.calls[0];
  assert.equal(wire, f.wire);
  assert.deepEqual(options.account, { accountId: owner, clientId: "client" });
  assert.equal(options.appId, "inbe");
  assert.equal(options.device.id, "device");
  assert.equal(options.body, body);
  assert.equal(options.path, path);
  assert.equal(options.sign("message"), "privatemessage");
  f.respond({ state: "ready", status: 200, body: '{"id":"order"}' });
  f.pump();
  assert.equal(f.result().status, "done");
  assert.equal(f.result().owner, owner);
  assert.equal(f.result().origin, origin);
});

test("missing device cannot downgrade a signed purchase to bearer-only HTTP", () => {
  const f = fixture(null);
  f.api.connectGameServices(f.deps, f.wire, () => undefined);
  f.post();
  f.pump();
  assert.equal(f.result().status, "failed");
  assert.equal(f.calls.length, 0);
  assert.equal(f.requests.length, 0);
});

test("switching accounts cancels the pending owner operation and isolates its result", () => {
  const f = fixture();
  f.post();
  f.pump();
  f.api.pumpGameServices({ ...f.scope, owner: "2".repeat(64) }, false);
  assert.equal(f.cancelled(), 1);
  assert.notEqual(f.result().owner, owner);
  assert.equal(f.requests.length, 0);
});

test("owner authorization rejection clears the expired bearer session", () => {
  const f = fixture();
  f.post();
  f.pump();
  f.respond({ state: "ready", status: 401, body: "{}" });
  f.pump();
  assert.equal(f.deps.session.value, undefined);
  assert.equal(f.result().status, "failed");
  assert.equal(f.result().code, 401);
});

test("status reads stay authenticated GETs and malformed intent routes cannot send", () => {
  const f = fixture();
  f.api.providerRequest(
    "status",
    "GET",
    "/api/v1/tokens/purchases/walt/orders/abc",
    "",
    true
  );
  f.pump();
  assert.equal(f.calls.length, 0);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].headers[0].value, "Bearer token");
  const bad = JSON.parse(
    f.api.providerRequest("bad", "POST", path + "/extra", body, true)
  );
  assert.equal(bad.status, "failed");
  f.pump();
  assert.equal(f.requests.length, 1);
});

test("eight refused proofs leave room for later wins during retry backoff", () => {
  const f = fixture();
  for (let i = 0; i < 17; i++) f.completions.push({ id: String(i), body: String(i) });
  f.wire.start = request => {
    f.requests.push(request.body);
    return { state: "ready", status: 400, body: "{}" };
  };
  f.pump();
  assert.equal(f.requests.length, 8);
  f.pump();
  f.pump();
  f.pump();
  assert.deepEqual(f.requests, f.completions.map(entry => entry.body));
  const now = f.deps.now();
  f.deps.now = () => now + 30;
  f.pump();
  assert.deepEqual(f.requests.slice(17), f.requests.slice(0, 8));
});
