// The device key and PIN on the host's real keystore: Linux Secret Service or
// Android Keystore. Run only with a private D-Bus session and a throwaway
// keyring (tests/device-key.sh), never the owner's. No network, no accounts.
import { print, randomId } from "ziran";
import * as provider from "ziran/mldsa44/keys";
import type { RemovableDocuments } from "ziran/storage/documents";
import { deviceKey } from "../account/device-key";
import { accountStore } from "../account/store";
import type { AccountOperation } from "../account/store";

function check(value: boolean, message: string): void {
  if (!value) {
    throw new Error(message);
  }
}

function memory(): RemovableDocuments & { files: { [name: string]: string } } {
  const files: { [name: string]: string } = {};
  const settled = { done: () => true, failed: () => false, conflict: () => false };
  const conflicted = { done: () => false, failed: () => false, conflict: () => true };
  function matches(name: string, expected: { missing?: boolean; text?: string }) {
    const present = Object.prototype.hasOwnProperty.call(files, name);
    return expected.missing === true ? !present : present && files[name] === expected.text;
  }
  return {
    files,
    ready: () => true,
    failed: () => false,
    read: (name: string) =>
      Object.prototype.hasOwnProperty.call(files, name)
        ? { ok: true, missing: false, text: files[name] }
        : { ok: true, missing: true, text: "" },
    write: (name: string, text: string) => {
      files[name] = text;
      return settled;
    },
    remove: (name: string) => {
      delete files[name];
      return settled;
    },
    writeIf: (name: string, text: string, expected: { missing?: boolean; text?: string }) => {
      if (!matches(name, expected)) {
        return conflicted;
      }
      files[name] = text;
      return settled;
    },
    removeIf: (name: string, expected: { missing?: boolean; text?: string }) => {
      if (!matches(name, expected)) {
        return conflicted;
      }
      delete files[name];
      return settled;
    }
  };
}

function finish(operation: AccountOperation) {
  for (let i = 0; i < 1000; i++) {
    const result = operation.poll();
    if (result !== undefined) {
      return result;
    }
  }
  throw new Error("operation did not finish");
}

function ready(key: ReturnType<typeof deviceKey>): string {
  key.want();
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    key.poll();
    const state = key.state();
    if (state === "ready" || state === "unavailable") {
      return state;
    }
  }
  return key.state();
}

export function main(): void {
  const first = deviceKey();
  check(ready(first) === "ready", "device key from the keystore: " + first.state());
  const sealed = first.seal("secret 🌱 " + randomId()) as string;
  check(sealed !== undefined && first.open(sealed) !== undefined, "seal round-trip");
  // A second process gets the same keystore key.
  const second = deviceKey();
  check(ready(second) === "ready", "same key again");
  check(second.open(sealed) === first.open(sealed), "same device key across restarts");
  // PIN: the key is sealed on disk and opens only after the PIN.
  const storage = memory();
  const store = accountStore(storage, provider, first);
  const created = finish(store.create("", true));
  check(created.ok, "identity");
  const owner = created.ok ? created.owner : "";
  check(finish(store.setPin(owner, "4826")).ok, "PIN set");
  const text = storage.files["account.key"];
  check(text.startsWith("entity-account-locked-v1\n") && text.indexOf("private_key=") < 0, "sealed");
  const restarted = accountStore(storage, provider, second);
  const locked = restarted.read();
  check(locked.ok && locked.keys === undefined && locked.locked === owner, "locked after restart");
  check(!finish(restarted.unlock("0000")).ok && restarted.pin().failures === 1, "wrong PIN");
  check(finish(restarted.unlock("4826")).ok, "unlocked");
  const open = restarted.read();
  check(open.ok && open.keys !== undefined && open.keys.accountId === owner, "key after unlock");
  check(finish(restarted.disablePin("4826")).ok, "PIN off");
  check(storage.files["account.key"].indexOf("private_key=") > 0, "plain again");
  print("PASS Entity device key and PIN on the host keystore");
}
