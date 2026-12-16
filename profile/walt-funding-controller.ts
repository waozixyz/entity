import {
  parseWaltOrder,
  waltAtomic,
  waltIdentifier,
  waltOrderMatches
} from "./walt-funding-model";
import type { WaltOrder, WaltProduct } from "./walt-funding-model";

interface Write {
  done: () => boolean;
  failed: () => boolean;
  conflict: () => boolean;
}

interface Store {
  ready: () => boolean;
  failed: () => boolean;
  read: (name: string) => { ok: boolean; missing: boolean; text: string };
  writeIf: (
    name: string,
    text: string,
    version: { missing?: boolean; text?: string }
  ) => Write | undefined;
}

export interface WalletReply {
  status: string;
  code: number;
  owner: string;
  origin: string;
  body?: unknown;
}

export interface WalletAttempt {
  request_id: string;
  offer: WaltProduct;
  order?: WaltOrder;
}

export interface WalletPurchase {
  pump: (now: number) => void;
  state: () => string;
  attempt: () => WalletAttempt | undefined;
  begin: (offer: WaltProduct) => boolean;
  check: () => boolean;
  finish: () => boolean;
}

export function walletPurchase(options: {
  owner: string;
  origin: string;
  app: string;
  filename: string;
  storage: Store;
  decode: (raw: string) => unknown;
  current: () => boolean;
  random: () => string;
  request: (
    method: string,
    path: string,
    body: string,
    refresh: boolean
  ) => WalletReply;
}): WalletPurchase {
  const base = "/api/v1/tokens/purchases/walt";
  let phase = "loading";
  let original = "";
  let missing = true;
  let pending: WalletAttempt | undefined;
  let writing: Write | undefined;
  let snapshot = "";
  let afterSave = "";
  let nextPoll = 0;
  let checking = false;
  let verified = false;
  let quoteRejected = false;

  const persist = (next: string): boolean => {
    snapshot = JSON.stringify({
      version: 1,
      owner: options.owner,
      origin: options.origin,
      app: options.app,
      attempt: pending
    });
    writing = options.storage.writeIf(
      options.filename,
      snapshot,
      missing ? { missing: true } : { text: original }
    );
    if (writing === undefined) {
      phase = "storage-error";
      return false;
    }
    afterSave = next;
    phase = "saving";
    return true;
  };
  const result = (fresh: boolean): WalletReply => {
    if (pending?.order === undefined) {
      return options.request(
        "POST",
        base + "/intents",
        JSON.stringify({
          app_id: options.app,
          product_id: pending?.offer.product_id,
          request_id: pending?.request_id,
          expected_amount_atoms: pending?.offer.amount_atoms,
          expected_token_units: pending?.offer.token_units
        }),
        fresh
      );
    }
    return options.request("GET", base + "/orders/" + pending.order.id, "", fresh);
  };
  const terminal = (): boolean => {
    const state = pending?.order?.status;
    return (
      state === "credited" ||
      state === "expired" ||
      state === "cancelled" ||
      state === "failed"
    );
  };
  const pump = (now: number) => {
    if (!options.current()) {
      phase = "stale";
      return;
    }
    if (options.storage.failed()) {
      phase = "storage-error";
      return;
    }
    if (phase === "loading" && options.storage.ready()) {
      const saved = options.storage.read(options.filename);
      if (!saved.ok) {
        phase = "storage-error";
        return;
      }
      original = saved.text;
      missing = saved.missing;
      if (missing || saved.text === "{}") {
        phase = "idle";
      } else {
        const decoded = options.decode(saved.text) as
          | {
              version?: unknown;
              owner?: unknown;
              origin?: unknown;
              app?: unknown;
              attempt?: WalletAttempt;
            }
          | undefined;
        const attempt = decoded?.attempt;
        if (
          decoded?.version !== 1 ||
          decoded.owner !== options.owner ||
          decoded.origin !== options.origin ||
          decoded.app !== options.app ||
          attempt === undefined ||
          !waltIdentifier(attempt.request_id) ||
          !waltIdentifier(attempt.offer?.product_id ?? "") ||
          !waltAtomic(attempt.offer?.amount_atoms) ||
          !waltAtomic(attempt.offer?.token_units)
        ) {
          phase = "storage-error";
          return;
        }
        if (attempt.order !== undefined) {
          const order = parseWaltOrder(attempt.order, options.owner, options.app);
          if (order === undefined || !waltOrderMatches(order, attempt.offer)) {
            phase = "storage-error";
            return;
          }
          attempt.order = order;
        }
        pending = attempt;
        // Restoring a POST requires an explicit retry. Reading a known order is safe.
        phase = pending.order === undefined ? "retry" : "tracking";
      }
    }
    if (writing !== undefined) {
      if (writing.failed() || writing.conflict()) {
        phase = "storage-error";
        writing = undefined;
        return;
      }
      if (!writing.done()) {
        return;
      }
      writing = undefined;
      original = snapshot;
      missing = false;
      phase = afterSave;
      if (phase === "idle") {
        pending = undefined;
      }
    }
    if (phase === "create") {
      result(true);
      checking = true;
      phase = "checking";
    } else if (phase === "tracking" && (!terminal() || !verified) && now >= nextPoll) {
      result(true);
      checking = true;
      phase = "checking";
    }
    if (!checking || phase !== "checking" || pending === undefined) {
      return;
    }
    const reply = result(false);
    if (reply.status === "pending" || reply.status === "idle") {
      return;
    }
    checking = false;
    if (
      reply.owner === options.owner &&
      reply.origin === options.origin &&
      reply.code === 409 &&
      pending.order === undefined &&
      (reply.body as { error?: unknown } | undefined)?.error === "quote_changed"
    ) {
      quoteRejected = true;
      phase = "quote-changed";
      return;
    }
    if (
      reply.owner !== options.owner ||
      reply.origin !== options.origin ||
      reply.status !== "done" ||
      reply.code !== 200
    ) {
      phase = "retry";
      return;
    }
    const order = parseWaltOrder(reply.body, options.owner, options.app);
    if (
      order === undefined ||
      !waltOrderMatches(order, pending.offer) ||
      (pending.order !== undefined && pending.order.id !== order.id)
    ) {
      phase = "retry";
      return;
    }
    pending.order = order;
    verified = true;
    nextPoll = now + 10000;
    persist("tracking");
  };
  return {
    pump,
    state: () => phase,
    attempt: () => pending,
    begin: (offer) => {
      if (
        !options.current() ||
        phase !== "idle" ||
        !waltIdentifier(offer.product_id) ||
        !waltAtomic(offer.amount_atoms) ||
        !waltAtomic(offer.token_units)
      ) {
        return false;
      }
      const request = options.random();
      if (!waltIdentifier(request)) {
        return false;
      }
      pending = { request_id: request, offer: { ...offer } };
      verified = false;
      return persist("create");
    },
    check: () => {
      if (
        !options.current() ||
        pending === undefined ||
        (phase !== "retry" && phase !== "tracking")
      ) {
        return false;
      }
      if (pending.order === undefined) {
        phase = "create";
      } else {
        result(true);
        checking = true;
        phase = "checking";
      }
      return true;
    },
    finish: () => {
      if (
        !options.current() ||
        !(
          (phase === "tracking" && terminal() && verified) ||
          (phase === "quote-changed" && quoteRejected)
        )
      ) {
        return false;
      }
      pending = undefined;
      snapshot = "{}";
      writing = options.storage.writeIf(options.filename, snapshot, {
        text: original
      });
      if (writing === undefined) {
        phase = "storage-error";
        return false;
      }
      afterSave = "idle";
      phase = "saving";
      return true;
    }
  };
}
