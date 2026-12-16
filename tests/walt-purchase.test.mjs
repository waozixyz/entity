import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

// Keep the production module's extensionless imports; resolve them for Node's
// TypeScript test runner without maintaining a second controller implementation.
const source = (
  await readFile(
    new URL("../profile/walt-funding-controller.ts", import.meta.url),
    "utf8"
  )
).replaceAll(
  '"./walt-funding-model"',
  JSON.stringify(new URL("../profile/walt-funding-model.ts", import.meta.url).href)
);
const { walletPurchase } = await import(
  "data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(source))
);
const owner = "1".repeat(64);
const origin = "https://api.waozi.xyz";
const offer = {
  product_id: "dew_500",
  amount_atoms: "39000",
  token_units: "500000000"
};
const order = {
  ...offer,
  id: "a".repeat(64),
  account_id: owner,
  app_id: "inbe",
  status: "awaiting_payer",
  currency: "BTC",
  expires_at: 1797443000,
  bot_url: "https://t.me/inlumi_bot?start=dew_" + "x".repeat(43)
};

function fixture(saved) {
  let value = saved;
  let write;
  let current = true;
  let reply = { status: "pending", code: 0, owner, origin };
  const calls = [];
  const store = {
    ready: () => true,
    failed: () => false,
    read: () => ({ ok: true, missing: value === undefined, text: value ?? "" }),
    writeIf: (name, text, version) => {
      const conflict = version.missing ? value !== undefined : value !== version.text;
      write = { done: false, text, conflict };
      const operation = write;
      return {
        done: () => operation.done,
        failed: () => false,
        conflict: () => operation.conflict
      };
    }
  };
  const options = {
    owner,
    origin,
    app: "inbe",
    filename: "payment.json",
    storage: store,
    decode: (text) => {
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    },
    current: () => current,
    random: () => "request_1",
    request: (method, path, body, refresh) => {
      calls.push({ method, path, body, refresh });
      return reply;
    }
  };
  return {
    create: () => walletPurchase(options),
    calls,
    save: () => {
      assert.ok(write);
      assert.equal(write.conflict, false);
      value = write.text;
      write.done = true;
    },
    saved: () => value,
    scope: (next) => {
      current = next;
    },
    reply: (next) => {
      reply = { owner, origin, ...next };
    }
  };
}

test("persist the immutable quote before POST and retain its request on uncertain response", () => {
  const f = fixture();
  const purchase = f.create();
  purchase.pump(0);
  assert.equal(purchase.begin(offer), true);
  purchase.pump(1);
  assert.equal(f.calls.length, 0);
  f.save();
  purchase.pump(2);
  const request = JSON.parse(f.calls[0].body);
  assert.deepEqual(request, {
    app_id: "inbe",
    product_id: "dew_500",
    request_id: "request_1",
    expected_amount_atoms: "39000",
    expected_token_units: "500000000"
  });
  f.reply({ status: "failed", code: 0 });
  purchase.pump(3);
  assert.equal(purchase.state(), "retry");
  assert.equal(purchase.begin({ ...offer, product_id: "other" }), false);
  assert.equal(purchase.check(), true);
  purchase.pump(4);
  assert.deepEqual(JSON.parse(f.calls.at(-1).body), request);
});

test("restoring an uncertain creation requires explicit retry of the same attempt", () => {
  const f = fixture();
  const first = f.create();
  first.pump(0);
  first.begin(offer);
  f.save();
  const restored = f.create();
  restored.pump(1);
  assert.equal(restored.state(), "retry");
  assert.equal(f.calls.length, 0);
  assert.equal(restored.check(), true);
  restored.pump(2);
  assert.equal(JSON.parse(f.calls[0].body).request_id, "request_1");
});

test("a provider response must match account, issuer and full quote before opening is possible", () => {
  for (const change of [
    { account_id: "2".repeat(64) },
    { amount_atoms: "39001" },
    { token_units: "500000001" }
  ]) {
    const f = fixture();
    const purchase = f.create();
    purchase.pump(0);
    purchase.begin(offer);
    f.save();
    f.reply({ status: "done", code: 200, body: { ...order, ...change } });
    purchase.pump(1);
    assert.equal(purchase.state(), "retry");
    assert.equal(purchase.attempt().order, undefined);
  }
  const f = fixture();
  const purchase = f.create();
  purchase.pump(0);
  purchase.begin(offer);
  f.save();
  f.reply({
    status: "done",
    code: 200,
    origin: "https://other.invalid",
    body: order
  });
  purchase.pump(1);
  assert.equal(purchase.attempt().order, undefined);
});

test("known orders resume with GET and clearing needs a freshly verified receipt", () => {
  const stored = JSON.stringify({
    version: 1,
    owner,
    origin,
    app: "inbe",
    attempt: {
      request_id: "request_1",
      offer,
      order: {
        ...order,
        status: "credited",
        receipt_id: "old_receipt",
        bot_url: ""
      }
    }
  });
  const f = fixture(stored);
  const purchase = f.create();
  purchase.pump(0);
  assert.equal(f.calls[0].method, "GET");
  assert.equal(purchase.finish(), false);
  f.reply({
    status: "done",
    code: 200,
    body: { ...order, status: "active", bot_url: "" }
  });
  purchase.pump(1);
  f.save();
  purchase.pump(2);
  assert.equal(purchase.attempt().order.status, "active");
  assert.equal(purchase.finish(), false);
  f.reply({
    status: "done",
    code: 200,
    body: {
      ...order,
      status: "credited",
      receipt_id: "verified_receipt",
      bot_url: ""
    }
  });
  purchase.check();
  purchase.pump(3);
  f.save();
  purchase.pump(4);
  assert.equal(purchase.finish(), true);
  f.save();
  purchase.pump(5);
  assert.equal(purchase.state(), "idle");
  assert.equal(f.saved(), "{}");
});

test("a rejected stale quote can be cleared, while transport uncertainty cannot", () => {
  const f = fixture();
  const purchase = f.create();
  purchase.pump(0);
  purchase.begin(offer);
  f.save();
  f.reply({ status: "failed", code: 409, body: { error: "quote_changed" } });
  purchase.pump(1);
  assert.equal(purchase.state(), "quote-changed");
  assert.equal(purchase.finish(), true);
  f.save();
  purchase.pump(2);
  assert.equal(purchase.state(), "idle");
  assert.equal(purchase.begin(offer), true);
  f.save();
  f.reply({ status: "failed", code: 503, body: { error: "unavailable" } });
  purchase.pump(3);
  assert.equal(purchase.state(), "retry");
  assert.equal(purchase.finish(), false);
});

test("automatic status reads are bounded and never create a second order", () => {
  const f = fixture();
  const purchase = f.create();
  purchase.pump(0);
  purchase.begin(offer);
  f.save();
  f.reply({ status: "done", code: 200, body: order });
  purchase.pump(1);
  f.save();
  purchase.pump(2);
  const calls = f.calls.length;
  for (let now = 3; now < 10001; now += 33) purchase.pump(now);
  assert.equal(f.calls.length, calls);
  purchase.pump(10001);
  assert.equal(f.calls.at(-1).method, "GET");
  assert.equal(f.calls.at(-1).path.endsWith(order.id), true);
  assert.equal(
    f.calls.filter((call) => call.method === "POST" && call.refresh).length,
    1
  );
});

test("scope changes and corrupt storage cannot send payment requests", () => {
  const f = fixture();
  const purchase = f.create();
  purchase.pump(0);
  purchase.begin(offer);
  f.save();
  f.scope(false);
  purchase.pump(1);
  assert.equal(purchase.state(), "stale");
  assert.equal(purchase.check(), false);
  assert.equal(f.calls.length, 0);
  for (const corrupt of [
    "not json",
    "{}broken",
    JSON.stringify({
      version: 1,
      owner: "other",
      origin,
      app: "inbe",
      attempt: {}
    })
  ]) {
    const broken = fixture(corrupt);
    const restored = broken.create();
    restored.pump(0);
    assert.equal(restored.state(), "storage-error");
    assert.equal(restored.begin(offer), false);
    assert.equal(broken.calls.length, 0);
  }
});
