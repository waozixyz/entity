// One device of a direct LAN pairing: real document storage, account store, key
// providers, listener and WebSocket. lan-pairing.py starts it in a private
// network namespace, lan-pairing-phone.tsx on a phone. Synthetic accounts only.
import { print } from "ziran";
import { documents } from "ziran/storage/documents";
import * as provider from "ziran/mldsa44/keys";
import * as server from "ziran/server/server";
import * as socket from "ziran/websocket/websocket";
import { now } from "ziran/time/time";
import { accountStore } from "../account/store";
import type { AccountStore } from "../account/store";
import {
  lanPairingAddresses,
  readLanPairingCode,
  startLanPairing,
} from "../account/pairing/lan";

function check(value: boolean, label: string): void {
  if (!value) throw new Error(label);
}
function selected(store: AccountStore): string {
  const read = store.read();
  check(read.ok, "account readable");
  return read.ok && read.keys !== undefined ? read.keys.accountId : "";
}
/** Does what control.json asks for. Call the result until it returns true. */
export function device(say: (line: string) => void): () => boolean {
  const storage = documents("lan-pairing-test");
  let step: (() => boolean) | undefined;
  return () => {
    if (step !== undefined) return step();
    check(!storage.failed(), "storage");
    if (!storage.ready()) return false;
    const file = storage.read("control.json");
    if (!file.ok || file.missing) throw new Error("control");
    step = begin(JSON.parse(file.text), accountStore(storage, provider), say);
    return false;
  };
}
function begin(
  control: any,
  store: AccountStore,
  say: (line: string) => void,
): () => boolean {
  if (control.mode === "create") {
    const creating = store.create("", false);
    return () => {
      const done = creating.poll();
      if (done === undefined) return false;
      check(done.ok, "account saved");
      say(JSON.stringify({ account: selected(store) }));
      return true;
    };
  }
  if (control.mode === "read") {
    const account = selected(store);
    say(JSON.stringify({ account, local: account !== "" && store.local(account) }));
    return () => true;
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
  return () => {
    if (Date.now() < next) return false;
    next = Date.now() + 50;
    const view = pairing.poll();
    const text = JSON.stringify({
      ...view,
      account: selected(store),
      addresses,
    });
    if (text !== shown) {
      shown = text;
      say(text);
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
    return (final && !view.open) || Date.now() >= end;
  };
}
export function main(): void {
  const step = device(print);
  while (!step());
}
