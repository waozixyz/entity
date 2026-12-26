import { setStyleHost } from "../profile/local-style";
import type { ProfileEvents } from "../profile/live";
import { native, randomId } from "ziran";
import { start, poll, cancel } from "ziran/argon2id/derive";
import {
  openText,
  saveText,
  poll as pollFile,
  cancel as cancelFile
} from "ziran/files/text";
import { documents } from "ziran/storage/documents";
import type { RemovableDocuments } from "ziran/storage/documents";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { accountStore } from "./store";
import { deviceKey } from "./device-key";
import {
  accountOwner,
  accountsDue,
  connectAccounts,
  observeAccounts,
  pollAccounts
} from "./state";
import { connectServer, followServer, pollServer, serverPumping } from "./server";
import { connectKnownAccounts, followKnownAccount } from "./known";
import type { BoundSession } from "ziran/mesh/login";
import { clientIdentity } from "ziran/mesh/client-id";
import {
  start as startHttp,
  poll as pollHttp,
  cancel as cancelHttp
} from "ziran/http/text";
import { now } from "ziran/time/time";
import { accountLogin } from "./deleted";
import { sync } from "ziran/mesh/sync-http";
import { connectProfileSync } from "../profile/sync";
import { recordPictureAppUse } from "../profile/state";
import { sharedBrowserAccounts } from "./shared-browser";

let due: () => number = () => 0;

/**
 * When the function from startStandaloneAccounts() has work again, in Date.now()
 * milliseconds. 0 asks for the next frame. Until then a frame handler can sleep
 * with nextFrame: a changed account document wakes the window.
 */
export function standaloneAccountsDue(): number {
  return due();
}

/** Drive the returned function on each host frame until standaloneAccountsDue().
 * Use "explicit" to offer the browser hub's default-node account only after
 * its profile arrives. The guest must confirm before the app selects it. */
export function startStandaloneAccounts(
  storage: RemovableDocuments = documents("entity"),
  pictureApp?: string,
  events?: ProfileEvents,
  styleHost = pictureApp ?? "entity",
  sharedSignIn: "automatic" | "explicit" = "automatic"
): () => boolean {
  setStyleHost(styleHost);
  const keys = { generate, publicKey, sign, verify };
  const transport = { start: startHttp, poll: pollHttp, cancel: cancelHttp },
    derivation = { start, poll, cancel },
    client = clientIdentity(storage, randomId);
  const session: { value?: BoundSession } = {};
  connectKnownAccounts(storage);
  const vault = deviceKey();
  const accounts = accountStore(storage, keys, vault);
  // A set PIN needs the device key to unlock; otherwise wait until it is used.
  let pinChecked = false;
  connectAccounts(accounts);
  const pumpSharedAccounts = sharedBrowserAccounts(accounts, keys, undefined, undefined, sharedSignIn);
  observeAccounts((owner, status) => {
    if (status !== "ok" || session.value?.accountId !== owner) {
      session.value = undefined;
    }
    followKnownAccount(owner);
    followServer(status === "ok" ? owner : "");
  });
  connectProfileSync({
    events,
    storage,
    client: client.poll,
    session,
    login: (options) => accountLogin(options, transport),
    sync: (options) => sync(options, null),
    keys,
    device: keys,
    now
  });
  connectServer({
    keyReminderOnCreationOnly: styleHost === "breeze",
    storage,
    transport,
    derivation,
    fileDerivation: derivation,
    keys,
    random: randomId,
    client: client.poll,
    session,
    now,
    files: { openText, saveText, poll: pollFile, cancel: cancelFile },
    download: native("entity.downloadKey"),
    vault
  });
  due = () => {
    if (!pinChecked || vault.state() === "pending" || serverPumping()) {
      return 0;
    }
    return Math.min(accountsDue(), pumpSharedAccounts.due());
  };
  return () => {
    if (!pinChecked && storage.ready()) {
      pinChecked = true;
      const pinned = storage.read("account-pin.json");
      if (pinned.ok && !pinned.missing) {
        vault.want();
      }
    }
    const keystore = vault.poll();
    // The keystore answers on a later frame; only then can a PIN be offered.
    if (keystore) {
      followServer(accountOwner.value);
    }
    const changed = pollAccounts();
    const managed = pollServer();
    const used = pictureApp !== undefined && recordPictureAppUse(pictureApp);
    const shared = pumpSharedAccounts.frame();
    return keystore || changed || managed || used || shared;
  };
}
