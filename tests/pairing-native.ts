// Synthetic offline smoke test over the actual upstream ZX providers.
import { print } from "ziran";
import * as provider from "ziran/mldsa44/keys";
import { createKeys } from "ziran/mesh/keys";
import {
  newKeys,
  forget,
  newId,
  bundle,
  codeText,
  parseCode,
  sealAccount,
  openAccount,
  commitment,
} from "../account/pairing/protocol";
import { startPairing } from "../account/pairing/api";
import type { Request, Result } from "ziran/http/text";
import type { Transport } from "ziran/mesh/login";

export function main() {
  const account = createKeys(provider);
  if (!account.ok) throw new Error("synthetic-account-generation");
  const sender = newKeys(),
    receiver = newKeys(),
    id = newId();
  const origin = "http://127.0.0.1:8000";
  const recovery = { keys: account.keys, context: "synthetic-only" };
  const code = codeText(id, sender, true, origin);
  if (parseCode(code)?.id !== id) throw new Error("code");
  const sealed = sealAccount(
    recovery,
    origin,
    id,
    sender,
    bundle(receiver),
    true,
  );
  const opened = openAccount(
    sealed,
    id,
    receiver,
    false,
    provider,
    commitment(sender.publicKey),
  );
  if (
    opened.recovery.keys.privateKey !== account.keys.privateKey ||
    opened.recovery.context !== recovery.context
  )
    throw new Error("roundtrip");
  const reverse = sealAccount(
    recovery,
    origin,
    id,
    receiver,
    bundle(sender),
    false,
  );
  if (
    openAccount(reverse, id, sender, true, provider).recovery.keys.accountId !==
    account.keys.accountId
  )
    throw new Error("reverse-roundtrip");
  forget(sender);
  forget(receiver);
  // No transport operation may occur for a malformed scan.
  const invalid = startPairing(
    {
      mode: "scan",
      origin,
      code: "invalid",
      store: {
        ready: () => true,
        failed: () => false,
        read: () => ({ ok: true, keys: undefined, context: "" }),
      } as any,
      keys: provider,
      now: () => 1,
      current: () => true,
    },
    {
      start: (_request: Request): Result => {
        throw new Error("unexpected-io");
      },
      poll: (_id: number): Result => {
        throw new Error("unexpected-io");
      },
      cancel: (_id: number): Result => {
        throw new Error("unexpected-io");
      },
    },
  );
  if (invalid.snapshot().state !== "error") throw new Error("invalid-code");
  let imported = false,
    time = 1,
    request = "",
    response = "";
  const sending = {
    ready: () => true,
    failed: () => false,
    read: () => ({ ok: true, keys: account.keys, context: "synthetic-only" }),
  } as any;
  const receiving = {
    ready: () => true,
    failed: () => false,
    read: () => ({ ok: true, keys: undefined, context: "" }),
    select: (keys: any, choice: any) => {
      if (
        imported ||
        choice.expectedOwner !== "" ||
        choice.recoveryNode !== undefined ||
        keys.accountId !== account.keys.accountId
      )
        throw new Error("import-permission");
      imported = true;
      return { poll: () => ({ ok: true, owner: keys.accountId }) };
    },
  } as any;
  const wire: Transport = {
    start: (r: Request): Result => {
      const body = JSON.parse(r.body);
      let data = "",
        status = 200;
      if (r.url.endsWith("/put")) {
        if (body.slot === "request") request = body.data;
        else response = body.data;
      } else if (r.url.endsWith("/get")) {
        data = body.slot === "request" ? request : response;
        if (data === "") status = 404;
      } else {
        request = "";
        response = "";
      }
      return {
        state: "done",
        status,
        body: JSON.stringify({ data }),
        headers: [],
        etag: "",
      };
    },
    poll: (_id: number): Result => {
      throw new Error("unexpected-poll");
    },
    cancel: (_id: number): Result => ({ state: "cancelled" }),
  };
  const options = {
    origin,
    keys: provider,
    now: () => time,
    current: () => true,
  };
  const a = startPairing({ ...options, mode: "show", store: sending }, wire);
  const b = startPairing(
    { ...options, mode: "scan", code: a.snapshot().code, store: receiving },
    wire,
  );
  for (let i = 0; i < 30 && b.snapshot().state !== "received"; i++) {
    time++;
    a.poll();
    b.poll();
    if (a.snapshot().state === "confirmation-ready") {
      if (a.snapshot().comparison !== b.snapshot().comparison)
        throw new Error("comparison");
      a.confirm();
    }
  }
  if (imported || b.snapshot().state !== "received")
    throw new Error("receiver-confirmation");
  b.confirm();
  b.poll();
  if (!imported || b.snapshot().state !== "completed")
    throw new Error("completion");
  print("PASS Entity offline pairing native providers");
}
