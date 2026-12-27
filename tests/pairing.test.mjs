import assert from "node:assert/strict";
import test from "node:test";
import { x25519 } from "../../../ziran/ziran/node_modules/@noble/curves/ed25519.js";
import { blake2b } from "../../../ziran/ziran/node_modules/@noble/hashes/blake2.js";
import { xchacha20poly1305 } from "../../../ziran/ziran/node_modules/@noble/ciphers/chacha.js";
import { ml_kem768 } from "../../../ziran/ziran/node_modules/@noble/post-quantum/ml-kem.js";
import {
  bytes,
  hex,
  loadPairing,
  origin,
  protocol,
  provider,
  recovery,
  store,
} from "./pairing-fixture.mjs";

const { startPairing } = await loadPairing();

function fixture(senderShows = true) {
  let time = 1,
    current = true;
  const slots = {},
    calls = [];
  const transport = {
    start: (r) => {
      calls.push(r);
      const b = JSON.parse(r.body),
        action = r.url.split("/").at(-1);
      let status = 200,
        body = "{}";
      if (action === "put") slots[b.slot] = b.data;
      else if (action === "get") {
        if (slots[b.slot] === undefined) status = 404;
        else body = JSON.stringify({ data: slots[b.slot] });
      } else {
        delete slots.request;
        delete slots.response;
      }
      return { state: "done", status, body, etag: "", headers: [] };
    },
    poll: () => assert.fail("unexpected poll"),
    cancel: () => ({ state: "cancelled" }),
  };
  const sender = store(recovery),
    receiver = store();
  const options = {
    origin,
    keys: provider,
    now: () => time,
    current: () => current,
  };
  const showing = startPairing(
    { ...options, mode: "show", store: senderShows ? sender : receiver },
    transport,
  );
  const scanning = startPairing(
    {
      ...options,
      mode: "scan",
      code: showing.snapshot().code,
      store: senderShows ? receiver : sender,
    },
    transport,
  );
  const a = senderShows ? showing : scanning,
    b = senderShows ? scanning : showing;
  function pump() {
    time += 1;
    a.poll();
    b.poll();
  }
  function until(op, state) {
    for (let i = 0; i < 20 && op.snapshot().state !== state; i++) pump();
    assert.equal(op.snapshot().state, state);
  }
  return {
    a,
    b,
    sender,
    receiver,
    calls,
    slots,
    pump,
    until,
    expire: () => {
      time += 600;
    },
    change: () => {
      current = false;
    },
  };
}

for (const senderShows of [true, false])
  test(`two device explicit consent, senderShows=${senderShows}`, () => {
    const f = fixture(senderShows);
    f.until(f.a, "confirmation-ready");
    if (senderShows) assert.match(f.a.snapshot().comparison, /^\d{6}$/);
    if (senderShows)
      assert.equal(f.a.snapshot().comparison, f.b.snapshot().comparison);
    assert.equal(f.slots.response, undefined);
    assert.equal(f.receiver.selections.length, 0);
    f.a.confirm();
    f.until(f.b, "received");
    assert.equal(f.receiver.selections.length, 0);
    f.b.confirm();
    f.until(f.b, "completed");
    assert.deepEqual(f.receiver.selections, [
      {
        expectedOwner: "",
        keepProfile: true,
        created: false,
        context: recovery.context,
      },
    ]);
    assert.equal(
      f.calls.some((r) => !r.url.includes("/api/v1/link/")),
      false,
    );
    assert.ok(
      f.calls.every(
        (r) =>
          r.localOnly &&
          r.timeout === 15000 &&
          r.headers[0].value === "application/json",
      ),
    );
  });

test("cancel receiving before import discards account; expiry and account change fail closed", () => {
  const f = fixture();
  f.until(f.a, "confirmation-ready");
  f.a.confirm();
  f.until(f.b, "received");
  f.b.cancel();
  f.b.confirm();
  assert.equal(f.b.snapshot().state, "cancelled");
  assert.equal(f.receiver.selections.length, 0);
  const e = fixture();
  e.expire();
  e.a.confirm();
  assert.equal(e.a.snapshot().state, "error");
  const c = fixture();
  c.change();
  c.a.poll();
  assert.equal(c.a.snapshot().error, "account-changed");
});
test("replaced bundles, wrong pinned node, occupied receiver and malformed/version1 codes cannot link", () => {
  const f = fixture();
  f.slots.request = "00";
  f.a.poll();
  f.a.poll();
  assert.equal(f.a.snapshot().state, "error");
  const bad = startPairing(
    {
      mode: "scan",
      origin: origin + "1",
      code: f.a.snapshot().code,
      store: store(),
      keys: provider,
      now: () => 0,
      current: () => true,
    },
    {
      start: () => assert.fail("I/O"),
      poll: () => assert.fail(),
      cancel: () => assert.fail(),
    },
  );
  assert.equal(bad.snapshot().state, "error");
  for (const text of [
    "",
    "inbe-link:1:" + "a".repeat(700),
    "inbe-link:2:",
    "inbe-link:3:",
  ])
    assert.equal(protocol.parseCode(text), undefined);
});
test("cancellation cancels async request id and ignores late response", () => {
  let cancelled = 0;
  const op = startPairing(
    {
      mode: "show",
      origin,
      store: store(),
      keys: provider,
      now: () => 1,
      current: () => true,
    },
    {
      start: () => ({ state: "started", id: 42 }),
      poll: () => ({ state: "done", status: 200, body: "{}" }),
      cancel: (id) => {
        assert.equal(id, 42);
        cancelled++;
        return { state: "cancelled" };
      },
    },
  );
  op.cancel();
  op.poll();
  assert.equal(cancelled, 1);
  assert.equal(op.snapshot().state, "cancelled");
});

test("asynchronous started/pending/done transport retains request ids", () => {
  const slots = {},
    outstanding = new Map();
  let serial = 0,
    time = 1,
    polls = 0;
  const transport = {
    start: (request) => {
      const id = ++serial;
      outstanding.set(id, { request, waited: false });
      return { state: "started", id };
    },
    poll: (id) => {
      polls++;
      const entry = outstanding.get(id);
      assert.ok(entry);
      if (!entry.waited) {
        entry.waited = true;
        return { state: "pending" };
      }
      outstanding.delete(id);
      const b = JSON.parse(entry.request.body),
        action = entry.request.url.split("/").at(-1);
      let body = "{}",
        status = 200;
      if (action === "put") slots[b.slot] = b.data;
      else if (action === "get") {
        if (slots[b.slot] === undefined) status = 404;
        else body = JSON.stringify({ data: slots[b.slot] });
      } else {
        delete slots.request;
        delete slots.response;
      }
      return { state: "done", status, body, headers: [], etag: "" };
    },
    cancel: (id) => {
      outstanding.delete(id);
      return { state: "cancelled" };
    },
  };
  const receiver = store();
  const options = {
    origin,
    keys: provider,
    now: () => time,
    current: () => true,
  };
  const a = startPairing(
    { ...options, mode: "show", store: store(recovery) },
    transport,
  );
  const b = startPairing(
    { ...options, mode: "scan", code: a.snapshot().code, store: receiver },
    transport,
  );
  for (let i = 0; i < 50 && b.snapshot().state !== "received"; i++) {
    time++;
    a.poll();
    b.poll();
    if (a.snapshot().state === "confirmation-ready") a.confirm();
  }
  assert.equal(b.snapshot().state, "received");
  assert.equal(receiver.selections.length, 0);
  b.confirm();
  b.poll();
  assert.equal(b.snapshot().state, "completed");
  assert.ok(polls > 5);
});

test("non-finite and backward clocks terminate without further transfer", () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    const op = startPairing(
      {
        mode: "show",
        origin,
        store: store(),
        keys: provider,
        now: () => value,
        current: () => true,
      },
      {
        start: () => assert.fail("I/O"),
        poll: () => assert.fail(),
        cancel: () => assert.fail(),
      },
    );
    assert.equal(op.snapshot().error, "invalid-clock");
  }
  let time = 100,
    transfers = 0;
  const op = startPairing(
    {
      mode: "show",
      origin,
      store: store(recovery),
      keys: provider,
      now: () => time,
      current: () => true,
    },
    {
      start: () => {
        transfers++;
        return { state: "done", status: 404, body: "{}" };
      },
      poll: () => assert.fail(),
      cancel: () => assert.fail(),
    },
  );
  time = 99;
  op.poll();
  assert.equal(op.snapshot().error, "invalid-clock");
  assert.equal(transfers, 0);
});

test("existing receiver cannot be overwritten and empty imported context stays empty", () => {
  const f = fixture();
  const occupied = startPairing(
    {
      mode: "scan",
      origin,
      code: f.a.snapshot().code,
      store: store(recovery),
      keys: provider,
      now: () => 1,
      current: () => true,
    },
    {
      start: () => assert.fail("I/O"),
      poll: () => assert.fail(),
      cancel: () => assert.fail(),
    },
  );
  assert.equal(occupied.snapshot().state, "error");
  const sender = protocol.newKeys(),
    receiver = protocol.newKeys(),
    id = protocol.newId();
  const wire = protocol.sealAccount(
    { ...recovery, context: "" },
    origin,
    id,
    sender,
    protocol.bundle(receiver),
    true,
  );
  assert.equal(
    protocol.openAccount(wire, id, receiver, false, provider).recovery.context,
    "",
  );
  assert.throws(() =>
    protocol.openAccount(wire, id, receiver, false, provider, "00".repeat(32)),
  );
  const altered = wire.slice(0, -2) + (wire.endsWith("00") ? "01" : "00");
  assert.throws(() =>
    protocol.openAccount(altered, id, receiver, false, provider),
  );
  protocol.forget(sender);
  protocol.forget(receiver);
});

test("synthetic version2 wire opens in independent legacy-layout decoder and rejects wrong id", () => {
  const s = protocol.newKeys(),
    r = protocol.newKeys(),
    id = "ab".repeat(16);
  const message = protocol.sealAccount(
      recovery,
      origin,
      id,
      s,
      protocol.bundle(r),
      true,
    ),
    w = bytes(message);
  const legacyHash = hex(
    blake2b(
      Buffer.concat([Buffer.from("inbe-link-hash-2"), bytes(s.publicKey)]),
      { dkLen: 32 },
    ),
  );
  assert.equal(protocol.commitment(s.publicKey), legacyHash);
  const legacyDigits = blake2b(
    Buffer.concat([
      Buffer.from("inbe-link-code-2"),
      bytes(legacyHash),
      bytes(protocol.bundle(r)),
    ]),
    { dkLen: 32 },
  );
  assert.equal(
    protocol.confirmation(legacyHash, protocol.bundle(r)),
    String(Buffer.from(legacyDigits).readUInt32BE(0) % 1000000).padStart(
      6,
      "0",
    ),
  );
  // Independently spell the released legacy transcript and header offsets.
  const dh = x25519.getSharedSecret(bytes(r.privateKey), w.subarray(0, 32));
  const kem = ml_kem768.decapsulate(
    w.subarray(32, 1120),
    Uint8Array.from(r.kemSecret),
  );
  const material = Buffer.concat([
    Buffer.from("inbe-link-key-2\n"),
    dh,
    kem,
    w.subarray(0, 32),
    bytes(r.publicKey),
    Uint8Array.from(r.kemPublic),
    w.subarray(32, 1120),
  ]);
  const key = blake2b(material, { dkLen: 32 });
  const plain = xchacha20poly1305(
    key,
    w.subarray(1120, 1144),
    Buffer.from(id),
  ).decrypt(Buffer.concat([w.subarray(1160), w.subarray(1144, 1160)]));
  assert.equal(plain[0], 3);
  assert.equal(hex(plain.subarray(1, 33)), recovery.keys.accountId);
  assert.equal(hex(plain.subarray(1345, 3905)), recovery.keys.privateKey);
  assert.deepEqual(
    protocol.openAccount(
      message,
      id,
      r,
      false,
      provider,
      protocol.commitment(s.publicKey),
    ).recovery,
    recovery,
  );
  assert.throws(() =>
    protocol.openAccount(message, "cd".repeat(16), r, false, provider),
  );
  protocol.forget(s);
  protocol.forget(r);
  assert.ok(r.kemSecret.every((v) => v === 0));
});

test("replaying a received response after completion never imports the account twice", () => {
  const f = fixture();
  f.until(f.a, "confirmation-ready");
  f.a.confirm();
  f.until(f.b, "received");
  const response = f.slots.response;
  f.b.confirm();
  f.until(f.b, "completed");
  for (let i = 0; i < 3; i++) {
    f.slots.response = response;
    f.b.poll();
    f.b.confirm();
  }
  assert.equal(f.b.snapshot().state, "completed");
  assert.equal(f.receiver.selections.length, 1);
});
