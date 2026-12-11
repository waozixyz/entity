import { parseJson } from "ziran";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";
import { sha256 } from "ziran/crypto/sha256";
import {
  fields,
  text,
  accountID,
  usesAlphabet,
  parseAccount
} from "./game-panels-model";

interface Attempt {
  size: string;
  period: string;
  request_id: string;
}

export interface PlanPurchase {
  pump: () => void;
  state: () => string;
  current: () => Attempt | undefined;
  busy: () => boolean;
  begin: (size: string, period: string) => boolean;
  retry: () => boolean;
}

export interface PanelReply {
  status: string;
  code: number;
  body?: unknown;
  owner?: string;
  raw: string;
}

export type PanelRequest = (
  operation: string,
  body: string,
  refresh: boolean
) => string;

export function panelReply(raw: string): PanelReply {
  const parsed = parseJson(raw),
    value = fields(parsed.ok ? parsed.value : undefined);
  return {
    status: text(value.status),
    code: typeof value.code === "number" ? value.code : 0,
    body: value.body,
    owner: text(value.owner),
    raw: text(value.raw)
  };
}

function attempt(value: unknown): Attempt | undefined {
  const row = fields(value);
  return (row.size === "1gb" || row.size === "5gb") &&
    (row.period === "monthly" || row.period === "yearly") &&
    usesAlphabet(text(row.request_id), "0123456789abcdef", 32, 32)
    ? {
        size: row.size as string,
        period: row.period as string,
        request_id: row.request_id as string
      }
    : undefined;
}

// A stored attempt never sends by itself after opening or restoring a panel.
// The owner explicitly retries that same request after an uncertain response.
export function planPurchase(
  storage: DocumentStorage,
  owner: string,
  origin: string,
  random: () => string,
  send: PanelRequest
): PlanPurchase {
  const filename = "dew-plan-purchase." + owner + "." + sha256(origin) + ".json";
  let phase = "loading",
    original = "",
    missing = true,
    pending: Attempt | undefined;
  let write: DocumentWrite | undefined,
    snapshot = "",
    authorize = false,
    retrying = false;
  const decode = (raw: string): Attempt | undefined => {
    const parsed = parseJson(raw);
    if (!parsed.ok) {
      return undefined;
    }
    const value = fields(parsed.value);
    if (value.owner !== owner || value.origin !== origin || value.version !== 1) {
      return undefined;
    }
    return attempt(value.purchase);
  };
  const settle = () => {
    if (write === undefined) {
      return;
    }
    if (write.failed()) {
      write = undefined;
      phase = "storage-error";
      authorize = false;
      return;
    }
    if (write.conflict()) {
      write = undefined;
      phase = "loading";
      authorize = false;
      return;
    }
    if (!write.done()) {
      return;
    }
    write = undefined;
    original = snapshot;
    missing = false;
    if (phase === "clearing") {
      pending = undefined;
      phase = "idle";
      return;
    }
    phase = "ready";
  };
  const pump = () => {
    if (storage.failed()) {
      phase = "storage-error";
      authorize = false;
      return;
    }
    settle();
    if (phase === "loading" && storage.ready()) {
      const saved = storage.read(filename);
      if (!saved.ok) {
        phase = "storage-error";
        return;
      }
      missing = saved.missing;
      original = saved.text;
      if (missing || saved.text === "{}") {
        pending = undefined;
        phase = "idle";
      } else {
        pending = decode(saved.text);
        phase = pending === undefined ? "storage-error" : "ready";
      }
    }
    if (phase === "ready" && authorize && pending !== undefined) {
      const response = panelReply(
        send(
          retrying ? "dew-retry-plan" : "dew-buy-plan",
          JSON.stringify(pending),
          true
        )
      );
      authorize = false;
      phase =
        response.status === "signin" || response.owner !== owner
          ? "failed"
          : response.status === "done"
            ? "pending"
            : response.status === "pending"
              ? "pending"
              : "failed";
    }
    if (phase === "pending" && pending !== undefined) {
      const result = panelReply(
        send(
          retrying ? "dew-retry-plan" : "dew-buy-plan",
          JSON.stringify(pending),
          false
        )
      );
      if (result.status === "pending" || result.status === "idle") {
        return;
      }
      if (
        result.owner !== owner ||
        result.status !== "done" ||
        result.code !== 200 ||
        parseAccount(result.body, owner) === undefined
      ) {
        phase = "failed";
        return;
      }
      snapshot = "{}";
      phase = "clearing";
      write = storage.writeIf(filename, snapshot, { text: original });
      if (write === undefined) {
        phase = "storage-error";
      }
    }
  };
  return {
    pump,
    state: () => phase,
    current: () => pending,
    busy: () =>
      phase === "loading" ||
      phase === "saving" ||
      phase === "pending" ||
      phase === "clearing",
    begin: (size: string, period: string): boolean => {
      pump();
      if (phase !== "idle" || !accountID(owner)) {
        return false;
      }
      const value = attempt({ size, period, request_id: random() });
      if (value === undefined) {
        return false;
      }
      pending = value;
      snapshot = JSON.stringify({ version: 1, owner, origin, purchase: value });
      write = storage.writeIf(
        filename,
        snapshot,
        missing ? { missing: true } : { text: original }
      );
      if (write === undefined) {
        phase = "storage-error";
        return false;
      }
      phase = "saving";
      authorize = true;
      retrying = false;
      return true;
    },
    retry: (): boolean => {
      pump();
      if (pending === undefined || (phase !== "ready" && phase !== "failed")) {
        return false;
      }
      authorize = true;
      retrying = true;
      phase = "ready";
      return true;
    }
  };
}
