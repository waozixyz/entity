// Direct LAN pairing offline: the real pairing code of two devices over an
// in-memory network that behaves like ziran/server and ziran/websocket.
import assert from "node:assert/strict";
import test from "node:test";
import {
  load,
  loadPairing,
  origin,
  protocol,
  provider,
  recovery,
  store,
} from "./pairing-fixture.mjs";

const addresses = []; // The node address of every account that was sealed.
const { startPairing } = await loadPairing({
  ...protocol,
  sealAccount: (...input) => {
    addresses.push(input[1]);
    return protocol.sealAccount(...input);
  },
});
const mailbox = await load("../account/pairing/mailbox.ts", { hex: protocol.hex }, [
  "linkAction",
  "linkMailbox",
]);
const { startLanPairing, lanPairingAddresses, readLanPairingCode } = await load(
  "../account/pairing/lan.ts",
  { startPairing, ...protocol, ...mailbox },
  ["startLanPairing", "lanPairingAddresses", "readLanPairingCode"],
);

const HOME = "192.168.1.5";
function network() {
  const lan = { addresses: [HOME], listens: [], connects: [], down: false };
  let ids = 0;
  const listeners = new Map(),
    sockets = new Map();
  const clean = () => ({ opened: [], requests: [], messages: [], closed: [] });
  // Connects anything to the listener: a paired device, a stranger, a browser.
  lan.join = (place, request = {}) => {
    const entry = [...listeners.entries()].find(
      ([, value]) => value.place === place,
    );
    if (entry === undefined || lan.down) return undefined;
    const client = { id: ++ids, accepted: false, inbox: [], over: 0, status: 0 };
    entry[1].clients.set(client.id, client);
    entry[1].events.opened.push(client.id);
    if (request !== null)
      entry[1].events.requests.push({
        clientId: client.id,
        method: "GET",
        path: "/api/v1/link",
        headers: [{ name: "Host", value: place }],
        body: "",
        ...request,
      });
    client.say = (text) => {
      if (client.accepted && client.over === 0)
        entry[1].events.messages.push({ clientId: client.id, text });
    };
    client.leave = () => {
      if (client.over !== 0) return;
      client.over = 1006;
      entry[1].clients.delete(client.id);
      entry[1].events.closed.push(client.id);
    };
    return client;
  };
  const find = (listener, client) => listeners.get(listener)?.clients.get(client);
  lan.server = {
    lanAddresses: () => [...lan.addresses],
    listen: (options) => {
      lan.listens.push(options);
      if (lan.busy) return { state: "error", error: "busy" };
      const id = ++ids,
        port = 40000 + id;
      listeners.set(id, {
        place: options.host + ":" + port,
        clients: new Map(),
        events: clean(),
      });
      return { state: "listening", id, port };
    },
    poll: (id) => {
      const listener = listeners.get(id);
      if (listener === undefined) return { state: "error", error: "unknown" };
      const events = listener.events;
      listener.events = clean();
      return { state: "events", ...events };
    },
    accept: (id, client) => {
      const found = find(id, client);
      if (found === undefined) return { state: "error", error: "unknown" };
      found.accepted = true;
      return { state: "accepted" };
    },
    respond: (id, client, response) => {
      const found = find(id, client);
      if (found === undefined) return { state: "error", error: "unknown" };
      found.status = response.status;
      found.over = 1006;
      listeners.get(id).clients.delete(client);
      listeners.get(id).events.closed.push(client);
      return { state: "responded" };
    },
    send: (id, client, text) => {
      const found = find(id, client);
      if (found === undefined) return { state: "error", error: "unknown" };
      found.inbox.push(text);
      return { state: "sent" };
    },
    // Like the real one, this does not report the client in `closed`.
    closeClient: (id, client) => {
      const found = find(id, client);
      if (found === undefined) return { state: "error", error: "unknown" };
      found.over = 1000;
      listeners.get(id).clients.delete(client);
      return { state: "closed" };
    },
    close: (id) => {
      for (const client of listeners.get(id)?.clients.values() ?? [])
        if (client.over === 0) client.over = 1006;
      return listeners.delete(id)
        ? { state: "closed" }
        : { state: "error", error: "unknown" };
    },
  };
  lan.socket = {
    connect: (options) => {
      lan.connects.push(options);
      const id = ++ids;
      sockets.set(id, {
        client: lan.join(options.url.slice(5).split("/")[0]),
        opened: false,
        closing: false,
      });
      return { state: "started", id };
    },
    poll: (id) => {
      const socket = sockets.get(id);
      if (socket === undefined) return { state: "error", error: "unknown" };
      const client = socket.client;
      if (client === undefined || (client.over !== 0 && !client.accepted)) {
        sockets.delete(id);
        return { state: "error", error: "network" };
      }
      if (!client.accepted) return { state: "pending" };
      if (!socket.opened) {
        socket.opened = true;
        return { state: "open" };
      }
      const messages = client.inbox.splice(0).map((text) => ({ id, text }));
      const closed = socket.closing ? 1000 : client.over;
      if (closed !== 0) {
        client.leave();
        sockets.delete(id);
      }
      return { state: "events", messages, closed };
    },
    send: (id, text) => {
      const socket = sockets.get(id);
      if (!socket?.opened) return { state: "error", error: "state" };
      if (!lan.down) socket.client.say(text);
      return { state: "sent" };
    },
    close: (id) => {
      const socket = sockets.get(id);
      if (!socket?.opened) return { state: "error", error: "state" };
      socket.closing = true;
      return { state: "closed" };
    },
  };
  // Every connection breaks, as when the other device leaves the Wi-Fi.
  lan.cut = () => {
    for (const { client } of sockets.values()) client?.leave();
  };
  lan.listening = () => listeners.size;
  lan.connected = () => sockets.size;
  return lan;
}

function devices(senderShows, extra = {}) {
  const lan = network();
  let time = 100;
  const live = { show: true, scan: true };
  const sender = store(recovery),
    receiver = store();
  const start = (mode, more) =>
    startLanPairing(
      {
        mode,
        store: (mode === "show") === senderShows ? sender : receiver,
        keys: provider,
        now: () => time,
        current: () => live[mode],
        ...more,
      },
      { server: lan.server, socket: lan.socket },
    );
  const showing = start("show", extra.show);
  const code = showing.snapshot().code;
  const scanning = start("scan", { code, ...extra.scan });
  const step = (seconds = 0.5) => {
    time += seconds;
    showing.poll();
    scanning.poll();
  };
  return {
    lan,
    live,
    code,
    showing,
    scanning,
    start,
    receiver,
    place: code.slice(code.indexOf("http://") + 7),
    id: code.slice(12, 44),
    from: senderShows ? showing : scanning,
    to: senderShows ? scanning : showing,
    step,
    wait: (seconds) => (time += seconds),
    until: (operation, state) => {
      for (let i = 0; i < 40 && operation.snapshot().state !== state; i++) step();
      assert.equal(operation.snapshot().state, state, operation.snapshot().error);
    },
    settle: () => {
      for (let i = 0; i < 40; i++) step();
      assert.equal(showing.snapshot().open, false);
      assert.equal(scanning.snapshot().open, false);
      assert.equal(lan.listening(), 0);
      assert.equal(lan.connected(), 0);
    },
  };
}

for (const senderShows of [true, false]) {
  const title = senderShows ? "account device shows" : "empty device shows";
  test(`${title}: same digits on both, two confirmations, then nothing stays open`, () => {
    addresses.length = 0;
    const d = devices(senderShows);
    d.until(d.from, "confirmation-ready");
    const digits = d.from.snapshot().comparison;
    assert.match(digits, /^\d{6}$/);
    for (let i = 0; i < 10; i++) d.step();
    assert.equal(addresses.length, 0, "sealed before the sender confirmed");
    assert.equal(d.to.snapshot().state, senderShows ? "pending" : "pending");
    d.from.confirm();
    d.until(d.to, "received");
    assert.equal(d.to.snapshot().comparison, digits);
    for (let i = 0; i < 10; i++) d.step();
    assert.equal(d.receiver.selections.length, 0, "imported before confirming");
    d.until(d.from, "completed");
    assert.equal(d.from.snapshot().comparison, digits);
    d.to.confirm();
    d.until(d.to, "completed");
    assert.deepEqual(d.receiver.selections, [
      {
        expectedOwner: "",
        keepProfile: true,
        created: false,
        localOnly: true,
        context: recovery.context,
      },
    ]);
    assert.deepEqual(addresses, [""], "the sealed account names a node");
    d.settle();
    assert.deepEqual(d.lan.listens, [{ host: HOME, port: 0, lanOnly: true }]);
    assert.deepEqual(d.lan.connects, [
      { url: `ws://${d.place}/api/v1/link`, lanOnly: true },
    ]);
    assert.equal(d.showing.snapshot().address, HOME);
    assert.equal(d.scanning.snapshot().address, HOME);
    assert.equal(d.showing.snapshot().expiresAt, 690);
  });

  test(`${title}: cancelling on either side ends both without an import`, () => {
    for (const who of ["showing", "scanning"])
      for (const stage of ["start", "digits", "received"]) {
        const d = devices(senderShows);
        if (stage !== "start") d.until(d.from, "confirmation-ready");
        if (stage === "received") {
          d.from.confirm();
          d.until(d.to, "received");
        }
        const other = who === "showing" ? d.scanning : d.showing;
        // A sender that is done cannot take the account back.
        const final = d[who].snapshot().state === "completed";
        assert.equal(d[who].cancel().state, final ? "completed" : "cancelled");
        d.settle();
        if (stage !== "received") {
          // One that is not connected yet finds out when it tries.
          if (stage === "start" || !senderShows)
            if (who === "showing") {
              d.scanning.confirm();
              for (let i = 0; i < 4; i++) d.step();
              assert.equal(other.snapshot().error, "transport");
              continue;
            }
          assert.equal(other.snapshot().error, "peer-cancelled", `${who} ${stage}`);
        }
        if (d[who] === d.to) assert.equal(d.to.confirm().state, "cancelled");
        if (stage !== "received" || d[who] === d.to)
          assert.equal(d.receiver.selections.length, 0);
      }
  });

  test(`${title}: a changed account, the time and the network fail closed`, () => {
    const cases = {
      "account-changed": (d) => (d.live.show = false),
      expired: (d) => d.wait(591),
      "lan-changed": (d) => {
        d.wait(1);
        d.lan.addresses = ["10.0.0.9"];
      },
      "invalid-clock": (d) => d.wait(-50),
      transport: (d) => d.lan.cut(),
    };
    for (const [error, change] of Object.entries(cases)) {
      const d = devices(senderShows);
      d.until(d.from, "confirmation-ready");
      for (let i = 0; i < 4; i++) d.step();
      // Only a device that is connected already can be missed.
      if (error === "transport" && !senderShows) continue;
      change(d);
      d.showing.poll();
      d.showing.poll();
      assert.equal(d.showing.snapshot().error, error);
      assert.equal(d.showing.confirm().state, "error");
      d.showing.poll();
      assert.equal(d.lan.listening(), 0, error);
      assert.equal(d.receiver.selections.length, 0);
    }
  });
}

test("the sender withdraws an account that was not collected yet", () => {
  for (const end of ["cancel", "account", "expiry"]) {
    const d = devices(true);
    d.until(d.showing, "confirmation-ready");
    d.showing.confirm();
    d.wait(1);
    d.showing.poll();
    assert.equal(d.showing.snapshot().state, "pending");
    if (end === "cancel") d.showing.cancel();
    if (end === "account") d.live.show = false;
    if (end === "expiry") d.wait(600);
    d.settle();
    assert.equal(
      d.showing.snapshot().state,
      end === "cancel" ? "cancelled" : "error",
    );
    assert.equal(d.scanning.snapshot().state, "error");
    assert.equal(d.receiver.selections.length, 0);
  }
});

test("dispose closes everything at once, also after the end", () => {
  const d = devices(true);
  d.until(d.showing, "confirmation-ready");
  d.showing.dispose();
  assert.equal(d.lan.listening(), 0);
  assert.equal(d.showing.snapshot().open, false);
  assert.equal(d.showing.snapshot().state, "cancelled");
  d.scanning.dispose();
  assert.equal(d.scanning.snapshot().open, false);
  assert.equal(d.scanning.snapshot().state, "cancelled");
  const e = devices(true);
  e.until(e.showing, "confirmation-ready");
  e.showing.confirm();
  e.until(e.scanning, "received");
  e.until(e.showing, "completed");
  e.showing.dispose();
  assert.equal(e.lan.listening(), 0);
  assert.equal(e.showing.snapshot().state, "completed");
});

test("only the first device with the code gets in", () => {
  const d = devices(true);
  const body = (fields) => JSON.stringify({ id: d.id, ...fields });
  const frame = (action, text) => JSON.stringify({ n: 1, action, body: text });
  // The account device is on the page; nobody has scanned yet.
  const refused = [
    d.lan.join(d.place, {
      headers: [
        { name: "Host", value: d.place },
        { name: "Origin", value: "https://example.com" },
      ],
    }),
    d.lan.join(d.place, { headers: [{ name: "Host", value: "example.com" }] }),
    d.lan.join(d.place, { headers: [] }),
    d.lan.join(d.place, { path: "/" }),
    d.lan.join(d.place, { method: "POST" }),
  ];
  const guess = d.lan.join(d.place),
    noise = d.lan.join(d.place),
    silent = d.lan.join(d.place),
    raw = d.lan.join(d.place, null);
  d.showing.poll();
  for (const client of refused) assert.equal(client.status, 404);
  guess.say(frame("get", JSON.stringify({ id: "00".repeat(16), slot: "response" })));
  noise.say("x".repeat(50000));
  d.showing.poll();
  assert.equal(guess.over, 1000);
  assert.equal(noise.over, 1000);
  assert.deepEqual(guess.inbox, []);
  // The real device connects now and is the only one from here on.
  d.until(d.showing, "confirmation-ready");
  silent.say(frame("get", body({ slot: "response" })));
  d.step();
  assert.equal(silent.over, 1000);
  assert.deepEqual(silent.inbox, []);
  const late = d.lan.join(d.place);
  d.step();
  assert.equal(late.status, 404);
  for (let i = 0; i < 22; i++) d.step();
  assert.equal(raw.over, 1000, "a silent connection stayed open");
  d.showing.confirm();
  d.until(d.scanning, "received");
  d.scanning.dispose();
});

test("a device with the code cannot write or read the other device's part", () => {
  const d = devices(true, { scan: { code: "" } });
  const client = d.lan.join(d.place);
  d.showing.poll();
  const ask = (action, fields) => {
    client.say(
      JSON.stringify({ n: 7, action, body: JSON.stringify({ id: d.id, ...fields }) }),
    );
    d.showing.poll();
    const reply = JSON.parse(client.inbox.pop());
    assert.equal(reply.n, 7);
    return reply.status;
  };
  assert.equal(ask("get", { slot: "response" }), 404);
  assert.equal(ask("put", { slot: "response", data: "00" }), 403);
  assert.equal(ask("get", { slot: "request" }), 403);
  assert.equal(ask("put", { slot: "other", data: "00" }), 400);
  assert.equal(ask("put", { slot: "request", data: "" }), 400);
  assert.equal(ask("put", { slot: "request", data: "xy" }), 400);
  assert.equal(ask("put", { slot: "request", data: "00".repeat(8193) }), 400);
  assert.equal(d.showing.snapshot().state, "pending");
  assert.equal(ask("put", { slot: "request", data: "00".repeat(1216) }), 200);
  assert.equal(ask("put", { slot: "request", data: "11".repeat(1216) }), 409);
});

test("a key that was replaced on the way changes the digits", () => {
  const d = devices(true, { scan: { code: "" } });
  const honest = protocol.newKeys(),
    attacker = protocol.newKeys();
  const client = d.lan.join(d.place);
  d.showing.poll();
  client.say(
    JSON.stringify({
      n: 1,
      action: "put",
      body: JSON.stringify({
        id: d.id,
        slot: "request",
        data: protocol.bundle(attacker),
      }),
    }),
  );
  d.until(d.showing, "confirmation-ready");
  assert.notEqual(
    d.showing.snapshot().comparison,
    protocol.confirmation(d.code.slice(45, 109), protocol.bundle(honest)),
  );
});

test("a device with an account never receives one, and a locked one takes no part", () => {
  const lan = network();
  const own = store(recovery);
  const locked = { ...store(), read: () => ({ ok: true, context: "", locked: "ab" }) };
  const run = (mode, accounts, code) =>
    startLanPairing(
      {
        mode,
        code,
        store: accounts,
        keys: provider,
        now: () => 1,
        current: () => true,
        deliver: () => assert.fail("delivered"),
      },
      lan,
    );
  const sends = run("show", own);
  assert.equal(sends.snapshot().role, "sender");
  assert.equal(run("scan", own, sends.snapshot().code).snapshot().error, "account-state");
  const receives = run("show", store());
  assert.equal(receives.snapshot().role, "receiver");
  assert.equal(
    run("scan", store(), receives.snapshot().code).snapshot().error,
    "account-state",
  );
  assert.equal(run("show", locked).snapshot().error, "account-locked");
  assert.equal(
    run("scan", locked, sends.snapshot().code).snapshot().error,
    "account-locked",
  );
  assert.equal(lan.connects.length, 0);
  assert.equal(lan.listening(), 2);
});

test("deliver replaces the import, and its refusal fails the pairing", () => {
  for (const takes of [true, false]) {
    let delivered = 0;
    const d = devices(true, {
      scan: { deliver: () => (delivered++, takes) },
    });
    d.until(d.showing, "confirmation-ready");
    d.showing.confirm();
    d.until(d.scanning, "received");
    assert.equal(delivered, 0);
    const end = d.scanning.confirm();
    assert.equal(end.state, takes ? "completed" : "error");
    assert.equal(end.error, takes ? "" : "refused");
    assert.equal(delivered, 1);
    assert.equal(d.receiver.selections.length, 0);
  }
});

test("without a usable network nothing listens and nothing connects", () => {
  const lan = network();
  const run = (more) =>
    startLanPairing(
      {
        mode: "show",
        store: store(recovery),
        keys: provider,
        now: () => 1,
        current: () => true,
        ...more,
      },
      lan,
    ).snapshot();
  lan.addresses = ["127.0.0.1", "8.8.8.8", "fe80::1", "169.254.1.1", "100.64.0.1"];
  assert.deepEqual(lanPairingAddresses(lan.server), []);
  assert.equal(run().error, "no-lan");
  lan.addresses = ["192.168.1.5", "10.0.0.2", "172.16.0.1"];
  assert.deepEqual(lanPairingAddresses(lan.server), lan.addresses);
  assert.equal(run({ address: "192.168.1.6" }).error, "listen");
  assert.equal(lan.listens.length, 0);
  assert.equal(run({ address: "10.0.0.2" }).address, "10.0.0.2");
  lan.busy = true;
  assert.equal(run().error, "listen");
  assert.equal(run({ now: () => NaN }).open, false);
  assert.equal(run({ mode: "scan", code: "hello" }).error, "invalid-code");
  assert.equal(lan.connects.length, 0);
});

test("an unreachable device ends the scan after ten seconds", () => {
  const d = devices(true);
  const code = d.code.replace(HOME, "192.168.1.77");
  const lonely = d.start("scan", { code });
  assert.equal(lonely.snapshot().state, "pending");
  d.step();
  lonely.poll();
  lonely.poll();
  lonely.poll();
  assert.equal(lonely.snapshot().error, "transport");
  // One that takes the connection and stays silent.
  const quiet = devices(true);
  for (let i = 0; i < 12; i++) {
    quiet.wait(1);
    quiet.scanning.poll();
  }
  assert.equal(quiet.scanning.snapshot().error, "transport");
});

test("LAN codes and node codes are never taken for each other", () => {
  const keys = protocol.newKeys(),
    id = protocol.newId();
  const node = protocol.codeText(id, keys, true, origin);
  const lan = protocol.codeText(id, keys, true, "http://192.168.1.5:4000");
  assert.equal(readLanPairingCode(node), undefined);
  assert.deepEqual(readLanPairingCode(lan), { sends: true });
  assert.equal(protocol.parseCode(lan), undefined);
  assert.equal(protocol.serverValid("http://192.168.1.5:4000"), false);
  const relay = startPairing(
    {
      mode: "scan",
      origin: "http://192.168.1.5:4000",
      code: lan,
      store: store(),
      keys: provider,
      now: () => 1,
      current: () => true,
    },
    { start: () => assert.fail("I/O") },
  );
  assert.equal(relay.snapshot().error, "unavailable");
  for (const good of ["10.0.0.1:1", "172.16.0.1:80", "172.31.255.255:65535", "192.168.0.0:4000"])
    assert.equal(protocol.lanOrigin("http://" + good), true, good);
  for (const bad of [
    "", "http://", "https://192.168.1.5:80", "http://192.168.1.5", "http://192.168.1.5:",
    "http://192.168.1.5:0", "http://192.168.1.5:65536", "http://192.168.1.5:080",
    "http://192.168.1.5:80/", "http://192.168.01.5:80", "http://192.168.1:80",
    "http://192.168.1.5.6:80", "http://192.168.1.256:80", "http://172.15.0.1:80",
    "http://172.32.0.1:80", "http://127.0.0.1:80", "http://8.8.8.8:80",
    "http://169.254.0.1:80", "http://192.168.1.5:80@x", "http://a@10.0.0.1:80",
    "http://10.0.0.1:80 ", "http://10..0.1:80", "http://10.0.0.-1:80", "http://10.0.0.1:8:0",
  ])
    assert.equal(protocol.lanOrigin(bad), false, bad);
});
