import { parseJson, randomId, service } from "ziran";
import { decodeHex, encodeHex } from "ziran/bytes/hex";
import { blake2b } from "ziran/crypto/blake2b";
import { open, seal } from "ziran/crypto/xchacha20-poly1305";
import { isObject } from "ziran/json/json";
import { decodeUtf8, encodeUtf8 } from "ziran/text/utf8";
import type { KeyVault } from "./retained";

// The device key: 32 random bytes held by the Linux Secret Service or wrapped
// by the Android Keystore through `ziran/device-secret`. It seals the account
// key while a PIN is set and every key kept in the inactive slot. Platforms
// without a verified keystore have no device key, and Entity offers no PIN there.

let secrets: ((message: string) => string | undefined) | undefined;

// The keystore is contacted only once the device key is wanted.
function request(fields: { [key: string]: unknown }): { [key: string]: unknown } | undefined {
  if (secrets === undefined) {
    secrets = service("device-secret");
  }
  const reply = secrets(JSON.stringify(fields));
  if (reply === undefined) {
    return undefined;
  }
  const decoded = parseJson(reply);
  return decoded.ok && isObject(decoded.value) ? decoded.value : undefined;
}

export interface DeviceKey extends KeyVault {
  /** "idle" until wanted, "pending" while the keystore answers, then
   * "ready" or "unavailable". */
  state: () => string;
  /** Starts the keystore lookup, creating the device key when it is missing. */
  want: () => void;
  poll: () => boolean;
}

export function deviceKey(): DeviceKey {
  let key: number[] | undefined;
  let state = "idle";
  let wanted = false;
  let host = "";

  function handle(reply: { [key: string]: unknown } | undefined) {
    if (reply !== undefined && reply.state === "done" && typeof reply.value === "string") {
      const bytes = decodeHex(reply.value);
      if (bytes !== undefined && bytes.length === 32) {
        key = bytes;
        state = "ready";
        return;
      }
    }
    state = reply !== undefined && reply.state === "pending" ? "pending" : "unavailable";
  }

  function begin() {
    const kind = request({ op: "kind" });
    host = kind !== undefined && typeof kind.value === "string" ? kind.value : "";
    if (host === "android") {
      handle(
        request({ op: "local", alias: "entity_device_key_v1", file: ".entity-device-key", create: true })
      );
      return;
    }
    if (host !== "linux") {
      state = "unavailable";
      return;
    }
    // One keyring item per data folder ($XDG_DATA_HOME/ziran holds Entity's
    // documents), so separate profiles stay apart.
    const root = request({ op: "root", override: "ENTITY_DATA", directory: "ziran" });
    const input =
      root !== undefined && typeof root.value === "string"
        ? encodeUtf8("entity-device-scope-1\n" + root.value)
        : undefined;
    const digest = input !== undefined && input.length < 1056 ? blake2b(input, 16) : undefined;
    if (digest === undefined) {
      state = "unavailable";
      return;
    }
    handle(
      request({
        op: "local",
        schema: "xyz.waozi.entity.DeviceKey",
        attribute: "scope",
        scope: encodeHex(digest),
        label: "Entity device key",
        create: true
      })
    );
  }

  // begin() and handle() move `state`; read it afresh after each call.
  function settled(): boolean {
    return state !== "pending";
  }

  function poll(): boolean {
    if (state === "idle" && wanted) {
      begin();
      return settled();
    }
    if (state === "pending") {
      handle(request({ op: "local-poll" }));
      return settled();
    }
    return false;
  }

  function sealText(text: string): string | undefined {
    if (key === undefined) {
      return undefined;
    }
    const nonce = decodeHex(randomNonce());
    const plain = encodeUtf8(text);
    const sealed = nonce === undefined ? undefined : seal(key, nonce, plain, label);
    for (let i = 0; i < plain.length; i++) {
      plain[i] = 0;
    }
    return nonce === undefined || sealed === undefined
      ? undefined
      : encodeHex(nonce) + encodeHex(sealed);
  }

  function openText(text: string): string | undefined {
    const bytes = key === undefined ? undefined : decodeHex(text);
    if (key === undefined || bytes === undefined || bytes.length <= 40) {
      return undefined;
    }
    const plain = open(key, bytes.slice(0, 24), bytes.slice(24), label);
    if (plain === undefined) {
      return undefined;
    }
    const decoded = decodeUtf8(plain);
    for (let i = 0; i < plain.length; i++) {
      plain[i] = 0;
    }
    return decoded;
  }

  return {
    state: () => state,
    ready: () => state === "ready",
    want: () => {
      wanted = true;
    },
    poll,
    seal: sealText,
    open: openText
  };
}

const label = encodeUtf8("entity-device-seal-v1");

function randomNonce(): string {
  return (randomId() + randomId()).slice(0, 48);
}
