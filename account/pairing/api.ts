// Importing this entry performs no discovery, HTTP, account selection or sync.
import type { AccountStore, AccountOperation, Selection } from "../store";
import type { KeyProvider, AccountKeys } from "ziran/mesh/keys";
import type { Recovery } from "ziran/mesh/recovery";
import type { Transport } from "ziran/mesh/login";
import type { Result } from "ziran/http/text";
import {
  newKeys,
  forget,
  newId,
  bundle,
  commitment,
  codeText,
  parseCode,
  parseLanCode,
  readBundle,
  confirmation,
  sealAccount,
  openAccount,
  serverValid,
  lanOrigin,
} from "./protocol";
import type { LinkKeys } from "./protocol";
import { boundTransport } from "./bound";

/** Pass to Profile's offerPairing at startup. Registration does no I/O. */
export function relayPairing() {
  return { start: startPairing, bound: boundTransport, parse: parseCode };
}

export interface PairingOptions {
  mode: "show" | "scan";
  origin: string;
  code?: string;
  store: AccountStore;
  keys: KeyProvider;
  now: () => number; // Seconds; non-finite and backward readings fail closed.
  current: () => boolean; // Selected account, physical device and node revision.
  // Hands a received account to the host instead of selecting it. The host
  // then selects it itself, as after a key file, so the receiving device may
  // already have another account selected. Returning false fails the exchange.
  deliver?: (recovery: Recovery) => boolean;
  // Set by startLanPairing only: origin is the showing device, not a node. The
  // sealed account then names no node, and both directions compare digits.
  lan?: boolean;
}
export interface PairingSnapshot {
  state:
    | "pending"
    | "confirmation-ready"
    | "received"
    | "completed"
    | "cancelled"
    | "error";
  role: "sender" | "receiver";
  code: string;
  comparison: string;
  error: string;
}
export interface PairingOperation {
  snapshot: () => PairingSnapshot;
  poll: () => PairingSnapshot;
  confirm: () => PairingSnapshot;
  cancel: () => PairingSnapshot;
}

// The caller must supply a transport pinned to origin. No default transport or
// node permissions exist here. A received account is selected only on confirm,
// with expectedOwner:""; the relay's server hint never grants a node permission.
export function startPairing(
  options: PairingOptions,
  transport: Transport,
): PairingOperation {
  let state: PairingSnapshot["state"] = "pending",
    error = "",
    code = "",
    comparison = "";
  let role: PairingSnapshot["role"] = "receiver";
  let keys: LinkKeys | undefined,
    id = "",
    expected: string | undefined;
  let peer = "",
    shows = options.mode === "show",
    sends = false;
  let owner = "",
    initialContext = "";
  let request = "",
    active: Result | undefined,
    next = 0,
    expires = 0;
  let lastNow: number | undefined;
  let transferId = 0;
  let pending: Recovery | undefined, importing: AccountOperation | undefined;
  let fetchPeer = false;
  const lan = options.lan === true;
  function clock(): number {
    const value = options.now();
    if (!Number.isFinite(value) || (lastNow !== undefined && value < lastNow))
      throw new Error("invalid-clock");
    lastNow = value;
    return value;
  }
  // A selected account whose device PIN was not entered reads like no account.
  function locked(read: { locked?: string }): boolean {
    return read.locked !== undefined && read.locked !== "";
  }
  function snapshot(): PairingSnapshot {
    return { state, role, code, comparison, error };
  }
  function clear(): void {
    if (keys !== undefined) forget(keys);
    keys = undefined;
    pending = undefined;
    peer = "";
  }
  function stop(): void {
    if (
      active !== undefined &&
      (active.state === "pending" || active.state === "started")
    )
      transport.cancel(transferId);
    active = undefined;
  }
  function fail(reason: string): void {
    stop();
    clear();
    state = "error";
    error = reason;
  }
  function terminal(): boolean {
    return state === "completed" || state === "cancelled" || state === "error";
  }
  function current(): boolean {
    if (!options.current()) return false;
    const read = options.store.read();
    return (
      read.ok &&
      !(lan && locked(read)) &&
      (read.keys === undefined ? "" : read.keys.accountId) === owner &&
      read.context === initialContext
    );
  }
  function send(action: string, data = ""): void {
    request = action;
    const body =
      action === "close"
        ? { id }
        : action === "put"
          ? { id, slot: "request", data }
          : action === "seal"
            ? { id, slot: "response", data }
            : { id, slot: action === "get-key" ? "request" : "response" };
    const route =
      action === "close"
        ? "close"
        : action === "put" || action === "seal"
          ? "put"
          : "get";
    active = transport.start({
      method: "POST",
      url: options.origin + "/api/v1/link/" + route,
      headers: [
        { name: "Content-Type", value: "application/json" },
        { name: "Accept", value: "application/json" },
      ],
      timeout: 15000,
      maxBytes: 12000,
      localOnly: true,
      body: JSON.stringify(body),
    });
    if (active.state === "started") transferId = active.id;
  }
  function seal(): void {
    const read = options.store.read();
    if (keys === undefined || !current() || !read.ok || read.keys === undefined)
      throw new Error("account-changed");
    const checked = validateSender(read.keys);
    if (!checked) throw new Error("invalid-account");
    send(
      "seal",
      sealAccount(
        { keys: read.keys, context: read.context },
        lan ? "" : options.origin,
        id,
        keys,
        peer,
        shows,
      ),
    );
    state = "pending";
  }
  function validateSender(account: AccountKeys): boolean {
    const result = options.keys.publicKey(account.privateKey);
    return result.ok && result.publicKey === account.publicKey;
  }
  function finished(result: Result): void {
    if (request === "close") return;
    if (result.state !== "done") throw new Error("transport");
    if (
      (request === "get-key" || request === "get-account") &&
      result.status === 404
    )
      return;
    if (result.status !== 200) throw new Error("relay-status");
    if (request === "put") return;
    if (request === "seal") {
      state = "completed";
      clear();
      return;
    }
    if (result.body.length > 12000) throw new Error("invalid-message");
    const response = JSON.parse(result.body);
    if (
      response === null ||
      typeof response !== "object" ||
      typeof response.data !== "string"
    )
      throw new Error("invalid-message");
    if (keys === undefined) throw new Error("cancelled");
    if (request === "get-key") {
      if (!readBundle(response.data, fetchPeer ? expected : undefined))
        throw new Error("invalid-peer");
      peer = response.data;
      if (fetchPeer) {
        fetchPeer = false;
        seal();
      } else {
        comparison = confirmation(commitment(keys.publicKey), peer);
        state = "confirmation-ready";
      }
      return;
    }
    pending = openAccount(
      response.data,
      id,
      keys,
      shows,
      options.keys,
      expected,
    ).recovery;
    if (lan && shows)
      comparison = confirmation(
        commitment(bundle(keys)),
        response.data.slice(0, 64),
      );
    forget(keys);
    keys = undefined;
    state = "received";
    send("close");
  }
  function guarded(action: () => void): PairingSnapshot {
    try {
      action();
    } catch (failure) {
      fail(failure instanceof Error ? failure.message : "pairing-failed");
    }
    return snapshot();
  }
  guarded(() => {
    expires = clock() + 590;
    if (
      !options.current() ||
      !options.store.ready() ||
      options.store.failed() ||
      !(lan ? lanOrigin(options.origin) : serverValid(options.origin))
    )
      throw new Error("unavailable");
    const read = options.store.read();
    if (!read.ok) throw new Error("account");
    if (lan && locked(read)) throw new Error("account-locked");
    owner = read.keys === undefined ? "" : read.keys.accountId;
    initialContext = read.context;
    if (shows) {
      sends = owner !== "";
      id = newId();
    } else {
      const text = options.code === undefined ? "" : options.code;
      const scanned = lan ? parseLanCode(text) : parseCode(text);
      if (scanned === undefined || scanned.server !== options.origin)
        throw new Error("invalid-code");
      id = scanned.id;
      expected = scanned.commitment;
      sends = scanned.sends;
    }
    role = shows === sends ? "sender" : "receiver";
    if (
      (role === "receiver" &&
        owner !== "" &&
        (lan || options.deliver === undefined)) ||
      (role === "sender" && owner === "")
    )
      throw new Error("account-state");
    keys = newKeys();
    if (shows) {
      code = codeText(id, keys, sends, options.origin);
      if (!sends) send("put", bundle(keys));
    } else if (sends) {
      comparison = confirmation(expected as string, bundle(keys));
      send("put", bundle(keys));
    } else {
      if (lan)
        comparison = confirmation(expected as string, keys.publicKey);
      state = "confirmation-ready";
    }
  });
  return {
    snapshot,
    poll: () =>
      guarded(() => {
        if (terminal()) {
          if (
            active !== undefined &&
            (active.state === "pending" || active.state === "started")
          )
            active = transport.poll(transferId);
          return;
        }
        if (importing !== undefined) {
          const result = importing.poll();
          if (result !== undefined) {
            importing = undefined;
            if (!result.ok) fail(result.error);
            else {
              clear();
              state = "completed";
            }
          }
          return;
        }
        if (!current()) {
          fail("account-changed");
          return;
        }
        if (clock() >= expires) {
          fail("expired");
          return;
        }
        if (active !== undefined) {
          if (active.state === "pending" || active.state === "started")
            active = transport.poll(transferId);
          if (active.state === "pending") return;
          const result = active;
          active = undefined;
          finished(result);
          return;
        }
        if (state !== "pending" || clock() < next) return;
        next = clock() + 1;
        send(fetchPeer || (shows && sends) ? "get-key" : "get-account");
      }),
    confirm: () =>
      guarded(() => {
        if (terminal() || importing !== undefined) return;
        if (!current()) {
          fail("account-changed");
          return;
        }
        if (clock() >= expires) {
          fail("expired");
          return;
        }
        if (state === "received" && pending !== undefined) {
          stop();
          if (options.deliver !== undefined) {
            const received = pending;
            pending = undefined;
            if (!options.deliver(received)) throw new Error("refused");
            clear();
            state = "completed";
            return;
          }
          const choice: Selection = {
            expectedOwner: "",
            keepProfile: true,
            created: false,
            context: pending.context,
          };
          // Without a node there is no permission to sync with one either.
          if (lan) choice.localOnly = true;
          importing = options.store.select(pending.keys, choice);
          pending = undefined;
          state = "pending";
        } else if (state === "confirmation-ready" && role === "sender") {
          if (!shows) {
            fetchPeer = true;
            state = "pending";
            next = 0;
          } else seal();
        }
      }),
    cancel: () =>
      guarded(() => {
        // Account selection is already committed once its explicit confirmation
        // starts. Cancellation is available throughout the pairing exchange.
        if (terminal() || importing !== undefined) return;
        stop();
        clear();
        state = "cancelled";
        code = "";
        comparison = "";
        if (id !== "") send("close");
      }),
  };
}
