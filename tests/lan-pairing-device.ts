// One headless device of a direct LAN pairing: real document storage, account
// store, key providers, listener and WebSocket. Started by lan-pairing.py in a
// private network namespace. Synthetic accounts only.
import { print } from "ziran";
import { documents } from "ziran/storage/documents";
import * as provider from "ziran/mldsa44/keys";
import * as server from "ziran/server/server";
import * as socket from "ziran/websocket/websocket";
import { now } from "ziran/time/time";
import { accountStore } from "../account/store";
import type { AccountOperation, AccountStore } from "../account/store";
import {
  lanPairingAddresses,
  readLanPairingCode,
  startLanPairing,
} from "../account/pairing/lan";

function check(value: boolean, label: string): void {
  if (!value) throw new Error(label);
}
function finish(operation: AccountOperation): void {
  const deadline = Date.now() + 10000;
  for (;;) {
    const done = operation.poll();
    if (done !== undefined) {
      check(done.ok, "account saved");
      return;
    }
    check(Date.now() < deadline, "account saved in time");
  }
}
function selected(store: AccountStore): string {
  const read = store.read();
  check(read.ok, "account readable");
  return read.ok && read.keys !== undefined ? read.keys.accountId : "";
}
export function main(): void {
  const storage = documents("lan-pairing-test");
  const ready = Date.now() + 10000;
  while (!storage.ready())
    check(!storage.failed() && Date.now() < ready, "storage ready");
  const file = storage.read("control.json");
  check(file.ok && !file.missing, "control");
  const control = JSON.parse(file.ok ? file.text : "{}");
  const store = accountStore(storage, provider);
  if (control.mode === "create") {
    finish(store.create("", false));
    print(JSON.stringify({ account: selected(store) }));
    return;
  }
  if (control.mode === "read") {
    const account = selected(store);
    print(JSON.stringify({ account, local: account !== "" && store.local(account) }));
    return;
  }
  const scanning = control.mode === "scan";
  if (scanning) check(readLanPairingCode(control.code) !== undefined, "LAN code");
  const pairing = startLanPairing(
    {
      mode: scanning ? "scan" : "show",
      code: control.code,
      address: control.address,
      store,
      keys: provider,
      now,
      current: () => true,
    },
    { server, socket },
  );
  const addresses = scanning ? [] : lanPairingAddresses(server);
  // The person: looks at the digits for a moment, then confirms or cancels.
  let acts = 0,
    shown = "",
    next = 0;
  const end = Date.now() + control.seconds * 1000;
  for (;;) {
    if (Date.now() < next) continue;
    next = Date.now() + 50;
    const view = pairing.poll();
    const text = JSON.stringify({
      ...view,
      account: selected(store),
      addresses,
    });
    if (text !== shown) {
      shown = text;
      print(text);
    }
    if (view.state === "confirmation-ready" || view.state === "received") {
      if (acts === 0) acts = Date.now() + 1000;
      else if (Date.now() >= acts) {
        acts = 0;
        if (control.answer === "confirm") pairing.confirm();
        else if (control.answer === "cancel") pairing.cancel();
        else if (control.answer === "dispose") pairing.dispose();
      }
    }
    const final =
      view.state === "completed" ||
      view.state === "cancelled" ||
      view.state === "error";
    if ((final && !view.open) || Date.now() >= end) return;
  }
}
