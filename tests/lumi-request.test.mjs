import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

const source = stripTypeScriptTypes(
  await readFile(new URL("../profile/lumi.ts", import.meta.url), "utf8"),
)
  .replace(/^import[\s\S]*?from "[^"]+";\s*/gm, "")
  .replace(/\bexport /g, "");

function fixture() {
  const requests = [];
  let response = { state: "pending" },
    cancelled = 0,
    current = true;
  const session = {
    origin: "https://api.waozi.xyz",
    accountId: "owner",
    clientId: "client",
    value: { token: "test-token" },
  };
  const connection = {
    session: { value: session },
    now: () => 1,
    client: () => ({ state: "ready", id: "client" }),
  };
  const profile = {
    value: { owner_id: "owner", preferred: 0, nodes: [session.origin] },
  };
  const hosts = {
    parseJson: (body) => {
      try {
        return { value: JSON.parse(body) };
      } catch {
        return {};
      }
    },
    isObject: (value) =>
      value !== null && typeof value === "object" && !Array.isArray(value),
    start: (request) => {
      requests.push(request);
      return { state: "started", id: 1 };
    },
    poll: () => response,
    cancel: () => {
      cancelled++;
    },
    sessionValid: () => true,
    accountSession: () => ({ owner: "owner", current: () => current }),
    profile,
    profileStatus: { value: "ok" },
    profileSyncConnection: () => connection,
    profileSyncStatus: { value: "ok" },
  };
  const api = new Function(
    ...Object.keys(hosts),
    source + "; return { askLumi, lumiTurn, sendFeedback, transcribeVoice, canUseLumi };",
  )(...Object.values(hosts));
  return {
    api,
    sync: hosts.profileSyncStatus,
    requests,
    connection,
    profile,
    respond: (value) => {
      response = value;
    },
    leave: () => {
      current = false;
    },
    cancelled: () => cancelled,
  };
}

for (const [method, input, path, result] of [
  [
    "askLumi",
    [{ role: "user", content: "Hello" }],
    "/api/v1/chat/completions",
    { message: { role: "assistant", content: "Reply" } },
  ],
  ["transcribeVoice", "audio", "/api/v1/lumi/transcribe", { text: "Reply" }],
]) {
  test(
    method + " uses the connected account server and decodes its response",
    () => {
      const f = fixture(),
        request = f.api[method](input);
      assert.equal(f.api.canUseLumi(), true);
      assert.equal(f.requests[0].url, "https://api.waozi.xyz" + path);
      assert.equal(f.requests[0].headers[0].value, "Bearer test-token");
      assert.deepEqual(
        JSON.parse(f.requests[0].body),
        method === "askLumi" ? { messages: input } : { audio: input },
      );
      assert.deepEqual(request.poll(), { state: "pending" });
      f.respond({ state: "done", status: 200, body: JSON.stringify(result) });
      assert.deepEqual(request.poll(), { state: "done", text: "Reply" });
      request.cancel();
      assert.equal(f.cancelled(), 0);
    },
  );

  test(
    method + " cancels on owner or node changes and rejects malformed replies",
    () => {
      for (const change of [
        (f) => f.leave(),
        (f) => {
          f.profile.value.nodes[0] = "https://other.example";
        },
      ]) {
        const f = fixture(),
          request = f.api[method](input);
        change(f);
        assert.deepEqual(request.poll(), { state: "failed" });
        assert.equal(f.cancelled(), 1);
      }
      for (const body of ["{}", "null", "not JSON"]) {
        const f = fixture(),
          request = f.api[method](input);
        f.respond({ state: "done", status: 200, body });
        assert.deepEqual(request.poll(), { state: "failed" });
      }
      const f = fixture();
      f.connection.session.value = undefined;
      assert.equal(f.api.canUseLumi(), false);
      assert.deepEqual(f.api[method](input).poll(), { state: "failed" });
      assert.equal(f.requests.length, 0);
    },
  );
}

test("account tools retain the call and feedback needs the matching receipt", () => {
  const f = fixture();
  const call = { role: "assistant", tool_calls: [{ id: "call" }] };
  const turn = f.api.lumiTurn([], [{ type: "function" }], { app: "inbe" });
  f.respond({ state: "done", status: 200, body: JSON.stringify({ message: call }) });
  assert.deepEqual(JSON.parse(turn.poll().text), call);
  const report = { id: "a".repeat(64), message: "test" };
  for (const receipt of ["wrong", report.id]) {
    const send = f.api.sendFeedback(report);
    assert.equal(f.requests.at(-1).url, "https://api.waozi.xyz/api/v1/feedback");
    assert.deepEqual(JSON.parse(f.requests.at(-1).body), report);
    f.respond({ state: "done", status: 200, body: JSON.stringify(receipt) });
    assert.equal(send.poll().state, receipt === report.id ? "done" : "failed");
  }
});

test("profile sync failures do not block or interrupt authenticated Lumi turns", () => {
  const f = fixture();
  const history = [{ role: "user", content: "Hello" }];
  const turn = f.api.lumiTurn(history, [], {});
  f.sync.value = "failed";
  assert.equal(f.api.canUseLumi(), true);
  f.respond({ state: "done", status: 200, body: JSON.stringify({ message: { role: "assistant", content: "Hi" } }) });
  assert.equal(JSON.parse(turn.poll().text).content, "Hi");
  assert.deepEqual(f.api.askLumi(history).poll(), { state: "done", text: "Hi" });
  const pending = f.api.askLumi(history);
  f.connection.session.value = undefined;
  assert.equal(f.api.canUseLumi(), false);
  assert.deepEqual(pending.poll(), { state: "failed" });
  assert.equal(f.cancelled(), 1);
});
