// Pairs two devices directly on one local network, without a node. The showing
// device keeps the exchange in its own memory and listens for the other one.
// Importing this entry performs no I/O.
import type { AccountStore } from "../store";
import type { KeyProvider } from "ziran/mesh/keys";
import type { Recovery } from "ziran/mesh/recovery";
import type { Request, Result } from "ziran/http/text";
import type { Transport } from "ziran/mesh/login";
import { startPairing } from "./api";
import type { PairingOperation, PairingSnapshot } from "./api";
import { lanOrigin, parseLanCode } from "./protocol";
import { linkAction, linkMailbox } from "./mailbox";
import type { LinkReply } from "./mailbox";

/** The parts of `ziran/server/server` that the showing device uses. */
export interface LanServer {
  lanAddresses: () => string[];
  listen: (options: { host: string; port: number; lanOnly: boolean }) => LanServerResult;
  poll: (listener: number) => LanServerResult;
  accept: (listener: number, client: number) => LanServerResult;
  respond: (
    listener: number,
    client: number,
    response: { status: number; body: string },
  ) => LanServerResult;
  send: (listener: number, client: number, message: string) => LanServerResult;
  closeClient: (listener: number, client: number) => LanServerResult;
  close: (listener: number) => LanServerResult;
}
export type LanServerResult =
  | { state: "listening"; id: number; port: number }
  | {
      state: "events";
      opened: number[];
      requests: {
        clientId: number;
        method: string;
        path: string;
        headers: { name: string; value: string }[];
        body: string;
      }[];
      messages: { clientId: number; text?: string; bytes?: number[] }[];
      closed: number[];
    }
  | { state: "pending" | "responded" | "accepted" | "sent" | "closed" }
  | { state: "error"; error: string };

/** The parts of `ziran/websocket/websocket` that the scanning device uses.
 * `lanOnly` keeps the connection away from proxies and other networks. */
export interface LanSocket {
  connect: (options: { url: string; lanOnly: boolean }) => LanSocketResult;
  poll: (connection: number) => LanSocketResult;
  send: (connection: number, message: string) => LanSocketResult;
  close: (connection: number) => LanSocketResult;
}
export type LanSocketResult =
  | { state: "started"; id: number }
  | {
      state: "events";
      messages: { id: number; text?: string; bytes?: number[] }[];
      closed: number;
    }
  | { state: "pending" | "open" | "sent" | "closed" }
  | { state: "error"; error: string };

/** The app hands in both modules, so an app without LAN pairing has neither. */
export interface LanPairingHost {
  server: LanServer;
  socket: LanSocket;
}

export interface LanPairingOptions {
  /** `show` displays the code and listens; `scan` connects to that device. */
  mode: "show" | "scan";
  store: AccountStore;
  keys: KeyProvider;
  /** Seconds. A reading that is not finite or goes backward ends the pairing. */
  now: () => number;
  /** False as soon as the selected account or device changed. */
  current: () => boolean;
  /** Only for `show`: one of `lanPairingAddresses`; the first by default. */
  address?: string;
  /** Only for `scan`: the exact text of the code. */
  code?: string;
  /** Takes the received account instead of `store.select`. Unlike in
   * `startPairing`, a device that has an account selected never receives one. */
  deliver?: (recovery: Recovery) => boolean;
}

/** `state` moves from `pending` to `confirmation-ready` (sender) or `received`
 * (receiver), and each of the two devices needs its own `confirm()`:
 *
 * - The device with the account shows the code: both have the six digits before
 *   the sender confirms. The receiver confirms the import.
 * - The empty device shows the code: the sender has the six digits and confirms.
 *   The receiver has them with `received`, compares, and confirms the import.
 *   Keep the sender's digits on the screen after `completed`.
 *
 * `completed` of a sender means that the other device collected the account. */
export interface LanPairingSnapshot extends PairingSnapshot {
  /** The address in the shown or scanned code. It is not a node. */
  address: string;
  /** When the pairing ends by itself, on the clock of `now`. */
  expiresAt: number;
  /** Whether the connection is still in use. Call `poll()` every 100-250 ms
   * until `state` is final and this is false: the showing device answers the
   * other one only there. */
  open: boolean;
}

/** `error` is one of the errors of `startPairing`, or:
 * `no-lan` (no Wi-Fi or Ethernet), `listen` (the address cannot be used),
 * `lan-changed` (the device left that network), `peer-cancelled` (the other
 * device ended it), `transport` (the other device cannot be reached),
 * `account-locked` (the device PIN of the selected account was not entered). */
export interface LanPairingOperation {
  snapshot: () => LanPairingSnapshot;
  poll: () => LanPairingSnapshot;
  confirm: () => LanPairingSnapshot;
  /** Ends the pairing and tells the other device while `poll()` is called. */
  cancel: () => LanPairingSnapshot;
  /** Cancels and closes everything at once, also while `open` is still true
   * after the end. For an app that closes or stops calling `poll()`. An import
   * that was confirmed already is not undone. */
  dispose: () => void;
}

const LINK = "/api/v1/link";
const LIFETIME = 590;
/** Seconds: to connect, to answer, until a device that did not show the code's
 * ID is sent away, for the other device to leave after the end, and to close. */
const CONNECT = 10;
const ANSWER = 60;
const STRANGER = 10;
const LEAVE = 5;
const CLOSE = 15;
/** More than any message of a pairing. */
const FRAME = 40000;

/** The addresses that `show` can use now. Empty without Wi-Fi or Ethernet. */
export function lanPairingAddresses(server: LanServer): string[] {
  return server
    .lanAddresses()
    .filter((address) => lanOrigin("http://" + address + ":1"));
}

/** Tells a code of a direct pairing from every other text, without I/O.
 * `sends` says whether the showing device gives its account. */
export function readLanPairingCode(
  text: string,
): { sends: boolean } | undefined {
  const code = parseLanCode(text);
  return code === undefined ? undefined : { sends: code.sends };
}

export function startLanPairing(
  options: LanPairingOptions,
  host: LanPairingHost,
): LanPairingOperation {
  return options.mode === "show"
    ? show(options, host.server)
    : scan(options, host.socket);
}

/** What `startPairing` needs besides the connection. */
function exchange(
  options: LanPairingOptions,
  origin: string,
  transport: Transport,
): PairingOperation {
  return startPairing(
    {
      mode: options.mode,
      origin,
      code: options.code,
      store: options.store,
      keys: options.keys,
      now: options.now,
      current: options.current,
      deliver: options.deliver,
      lan: true,
    },
    transport,
  );
}

function refused(
  options: LanPairingOptions,
  error: string,
): LanPairingOperation {
  const read = options.store.read();
  const sends = read.ok && read.keys !== undefined;
  const snapshot = (): LanPairingSnapshot => ({
    state: "error",
    role: sends ? "sender" : "receiver",
    code: "",
    comparison: "",
    error,
    address: "",
    expiresAt: 0,
    open: false,
  });
  return {
    snapshot,
    poll: snapshot,
    confirm: snapshot,
    cancel: snapshot,
    dispose: () => {},
  };
}

function terminal(state: PairingSnapshot["state"]): boolean {
  return state === "completed" || state === "cancelled" || state === "error";
}

function parseFrame(text: string): Record<string, unknown> | undefined {
  if (text.length > FRAME) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value === null || typeof value !== "object"
      ? undefined
      : (value as Record<string, unknown>);
  } catch (_) {
    return undefined;
  }
}

// ---- The showing device -----------------------------------------------------

function show(
  options: LanPairingOptions,
  server: LanServer,
): LanPairingOperation {
  const addresses = lanPairingAddresses(server);
  if (addresses.length === 0) return refused(options, "no-lan");
  const address = options.address ?? addresses[0];
  if (addresses.indexOf(address) < 0) return refused(options, "listen");
  const listening = server.listen({ host: address, port: 0, lanOnly: true });
  if (listening.state !== "listening") return refused(options, "listen");
  const listener = listening.id;
  const place = address + ":" + listening.port;

  const box = linkMailbox();
  const done = (reply: LinkReply): Result => ({
    state: "done",
    status: reply.status,
    body: reply.body,
    etag: "",
    headers: [],
  });
  const pairing = exchange(options, "http://" + place, {
    start: (request: Request) => {
      const action = linkAction(
        request.url.slice(("http://" + place + LINK + "/").length),
      );
      return action === undefined
        ? { state: "error", error: "request" }
        : done(box.own(action, request.body));
    },
    poll: () => ({ state: "error", error: "unknown" }),
    cancel: () => ({ state: "cancelled" }),
  });

  let open = true,
    started = 0,
    checked = 0,
    leaving = -1,
    told = false,
    peer = 0,
    peerGone = false;
  let clients: { id: number; since: number }[] = [];
  /** How the pairing ended, where that is not up to the exchange itself. */
  let ended: { state: "cancelled" | "error"; error: string } | undefined;

  function shut(): void {
    if (!open) return;
    open = false;
    box.end();
    server.close(listener);
  }
  function dismiss(client: number): void {
    server.closeClient(listener, client);
    clients = clients.filter((entry) => entry.id !== client);
  }
  /** Ends the connection from this side. The next poll sends the rest. */
  function leave(time: number): void {
    if (!open || told) return;
    leaving = time;
    if (peer === 0 || peerGone) {
      shut();
      return;
    }
    told = true;
    dismiss(peer);
  }
  function stop(state: "cancelled" | "error", error: string, time: number): void {
    pairing.cancel();
    box.end();
    ended = { state, error };
    leave(time);
  }
  /** Whether everything that this device needs of the other one was said. */
  function finished(): boolean {
    return pairing.snapshot().role === "sender"
      ? box.collected()
      : box.endedBy() === "own";
  }
  function snapshot(): LanPairingSnapshot {
    const now = pairing.snapshot();
    const last = ended;
    // The sealed account only lies here until the other device collects it.
    const waiting =
      now.role === "sender" && now.state === "completed" && !box.collected();
    return {
      state:
        last !== undefined ? last.state : waiting ? "pending" : now.state,
      role: now.role,
      code: last === undefined ? now.code : "",
      comparison: last === undefined ? now.comparison : "",
      error: last !== undefined ? last.error : now.error,
      address,
      expiresAt: started + LIFETIME,
      open,
    };
  }

  /** The only request that a device with the code makes. A page in a browser
   * always names its origin, and reaches this port under another name. */
  function welcome(
    method: string,
    path: string,
    headers: { name: string; value: string }[],
  ): boolean {
    let named = false;
    for (let i = 0; i < headers.length; i++) {
      const name = headers[i].name.toLowerCase();
      if (name === "origin") return false;
      if (name === "host") {
        if (named || headers[i].value !== place) return false;
        named = true;
      }
    }
    return named && method === "GET" && path === LINK;
  }

  function serve(time: number): void {
    const events = server.poll(listener);
    if (events.state === "error") {
      stop("error", "listen", time);
      return;
    }
    if (events.state !== "events") return;
    for (let i = 0; i < events.opened.length; i++)
      clients.push({ id: events.opened[i], since: time });
    for (let i = 0; i < events.requests.length; i++) {
      const request = events.requests[i];
      if (
        peer !== 0 ||
        leaving >= 0 ||
        !welcome(request.method, request.path, request.headers) ||
        server.accept(listener, request.clientId).state !== "accepted"
      )
        server.respond(listener, request.clientId, { status: 404, body: "{}" });
    }
    for (let i = 0; i < events.messages.length; i++) {
      const message = events.messages[i];
      const client = message.clientId;
      const frame =
        typeof message.text === "string"
          ? parseFrame(message.text)
          : undefined;
      const action =
        frame !== undefined && typeof frame.action === "string"
          ? linkAction(frame.action)
          : undefined;
      const answer =
        frame === undefined ||
        action === undefined ||
        typeof frame.body !== "string" ||
        (peer !== 0 && peer !== client)
          ? undefined
          : box.peer(action, frame.body);
      if (frame === undefined || answer === undefined) {
        dismiss(client);
        continue;
      }
      peer = client;
      server.send(
        listener,
        client,
        JSON.stringify({
          n: typeof frame.n === "number" ? frame.n : 0,
          status: answer.status,
          body: answer.body,
        }),
      );
    }
    for (let i = 0; i < events.closed.length; i++) {
      const gone = events.closed[i];
      if (gone === peer) peerGone = true;
      clients = clients.filter((client) => client.id !== gone);
    }
    const strangers = clients.filter(
      (client) => client.id !== peer && time - client.since >= STRANGER,
    );
    for (let i = 0; i < strangers.length; i++) dismiss(strangers[i].id);
  }

  /** Nothing is served any more once the account, the network, the time or the
   * other device changed before the end. */
  function guard(time: number): void {
    const { state, role } = pairing.snapshot();
    if (state === "cancelled" || state === "error") {
      box.end();
      leave(time);
    } else if (finished()) {
      // The other device leaves first, so nothing sent to it gets lost.
      if (leaving < 0) leaving = time;
    } else if (role === "receiver" && box.written()) {
      // The account is here; the exchange opens it with its next step.
      return;
    } else if (box.endedBy() === "peer") {
      stop("error", "peer-cancelled", time);
    } else if (peerGone) {
      stop("error", "transport", time);
    } else if (!options.current()) {
      stop("error", "account-changed", time);
    } else if (time >= started + LIFETIME) {
      stop("error", "expired", time);
    } else if (time - checked >= 1) {
      checked = time;
      if (lanPairingAddresses(server).indexOf(address) < 0)
        stop("error", "lan-changed", time);
    }
  }

  const first = pairing.snapshot();
  const code = parseLanCode(first.code);
  const begin = options.now();
  if (code === undefined || !Number.isFinite(begin)) {
    pairing.cancel();
    shut();
    if (first.state !== "error")
      ended = { state: "error", error: "invalid-clock" };
  } else {
    started = begin;
    checked = begin;
    box.open(code.id, code.sends);
  }

  return {
    snapshot,
    poll: () => {
      pairing.poll();
      if (!open) return snapshot();
      const time = options.now();
      if (!Number.isFinite(time) || time < checked) {
        if (ended === undefined && !finished())
          stop("error", "invalid-clock", checked);
        shut();
        return snapshot();
      }
      if (ended === undefined) guard(time);
      if (open) serve(time);
      if (open && ended === undefined) guard(time);
      if (leaving >= 0 && (told || peerGone || time - leaving >= LEAVE)) shut();
      return snapshot();
    },
    confirm: () => {
      if (ended === undefined) pairing.confirm();
      return snapshot();
    },
    cancel: () => {
      const now = snapshot();
      if (terminal(now.state)) return now;
      // An import that already began has to finish.
      const waiting = pairing.snapshot().state === "completed";
      if (waiting || pairing.cancel().state === "cancelled")
        stop("cancelled", "", checked);
      return snapshot();
    },
    dispose: () => {
      const now = snapshot();
      pairing.cancel();
      if (!terminal(now.state) && pairing.snapshot().state !== "pending")
        ended = { state: "cancelled", error: "" };
      if (open && peer !== 0 && !peerGone && !told) dismiss(peer);
      shut();
    },
  };
}

// ---- The scanning device ----------------------------------------------------

// Connections that `dispose` closed. The socket module lets go of them in poll.
let abandoned: number[] = [];

function release(socket: LanSocket): void {
  abandoned = abandoned.filter((id) => {
    const events = socket.poll(id);
    if (events.state === "open") socket.close(id);
    return !(
      events.state === "error" ||
      (events.state === "events" && events.closed !== 0)
    );
  });
}

function scan(
  options: LanPairingOptions,
  socket: LanSocket,
): LanPairingOperation {
  const code = parseLanCode(options.code === undefined ? "" : options.code);
  if (code === undefined) return refused(options, "invalid-code");
  release(socket);
  const origin = code.server;
  const place = origin.slice("http://".length);

  let connection = 0,
    opened = false,
    since = 0,
    leaving = -1,
    serial = 0,
    lost = "";
  let frame = "";
  let waiting = 0,
    asked = 0,
    result: Result | undefined;
  let closing = false;
  const begin = options.now();
  let time = Number.isFinite(begin) ? begin : 0;

  function failed(): Result {
    return { state: "error", error: "network" };
  }
  function lose(error: string): void {
    if (lost === "") lost = error;
    frame = "";
  }
  function flush(): void {
    if (!opened || frame === "" || connection === 0) return;
    const sent = socket.send(connection, frame);
    frame = "";
    if (sent.state === "error") lose("transport");
  }
  function receive(text: string): void {
    const reply = parseFrame(text);
    if (
      reply === undefined ||
      reply.n !== waiting ||
      typeof reply.status !== "number" ||
      typeof reply.body !== "string"
    )
      return;
    result = {
      state: "done",
      status: reply.status,
      body: reply.body,
      etag: "",
      headers: [],
    };
  }
  function pump(): void {
    if (connection === 0) return;
    const events = socket.poll(connection);
    if (events.state === "error") {
      connection = 0;
      lose("transport");
    } else if (events.state === "open") {
      opened = true;
      flush();
    } else if (events.state === "events") {
      for (let i = 0; i < events.messages.length; i++) {
        const text = events.messages[i].text;
        if (typeof text === "string") receive(text);
      }
      // A device that ends the pairing says so; a lost network does not.
      if (events.closed !== 0) {
        connection = 0;
        lose(events.closed === 1000 ? "peer-cancelled" : "transport");
      }
    }
    if (waiting === 0 || result !== undefined) return;
    const limit = !opened ? CONNECT : over() ? LEAVE : ANSWER;
    if (time - (opened ? asked : since) >= limit) lose("transport");
  }

  const pairing = exchange(options, origin, {
    start: (request: Request) => {
      const action = linkAction(
        request.url.slice((origin + LINK + "/").length),
      );
      if (action === undefined || lost !== "") return failed();
      if (connection === 0) {
        const connected = socket.connect({
          url: "ws://" + place + LINK,
          lanOnly: true,
        });
        if (connected.state !== "started") {
          lost = "transport";
          return failed();
        }
        connection = connected.id;
        since = time;
      }
      serial++;
      waiting = serial;
      asked = time;
      result = undefined;
      frame = JSON.stringify({ n: serial, action, body: request.body });
      flush();
      return { state: "started", id: serial };
    },
    poll: (id: number) => {
      if (id !== waiting) return failed();
      const answer = result;
      if (answer !== undefined) {
        waiting = 0;
        result = undefined;
        return answer;
      }
      return lost !== "" ? failed() : { state: "pending" };
    },
    cancel: (id: number) => {
      if (id === waiting) {
        waiting = 0;
        result = undefined;
      }
      return { state: "cancelled" };
    },
  });
  function snapshot(): LanPairingSnapshot {
    const now = pairing.snapshot();
    return {
      state: now.state,
      role: now.role,
      code: now.code,
      comparison: now.comparison,
      error: now.error === "transport" && lost !== "" ? lost : now.error,
      address: place.slice(0, place.indexOf(":")),
      expiresAt: Number.isFinite(begin) ? begin + LIFETIME : 0,
      open: connection !== 0,
    };
  }
  /** Whether this device needs nothing more of the other one. */
  function over(): boolean {
    const state = pairing.snapshot().state;
    return terminal(state) || state === "received";
  }
  /** Leaves once the last message was answered or cannot be any more. */
  function leave(): void {
    if (connection === 0) return;
    if (leaving < 0) {
      if (!over() || (waiting !== 0 && lost === "")) return;
      leaving = time;
    }
    // A connection that is still opening may refuse to be closed.
    if (!closing) closing = socket.close(connection).state !== "error";
    if (time - leaving >= CLOSE) connection = 0;
  }

  return {
    snapshot,
    poll: () => {
      const now = options.now();
      if (Number.isFinite(now) && now > time) time = now;
      pump();
      pairing.poll();
      leave();
      return snapshot();
    },
    confirm: () => {
      pairing.confirm();
      return snapshot();
    },
    cancel: () => {
      pairing.cancel();
      return snapshot();
    },
    dispose: () => {
      pairing.cancel();
      if (connection === 0) return;
      if (!closing) socket.close(connection);
      abandoned.push(connection);
      connection = 0;
      lose("transport");
      release(socket);
    },
  };
}
