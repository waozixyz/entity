import { setStyleHost } from "../profile/local-style";
import type { ProfileEvents } from "../profile/live";
import { randomId } from "ziran";
import { start, poll, cancel } from "ziran/argon2id/derive";
import {
  openText,
  saveText,
  poll as pollFile,
  cancel as cancelFile
} from "ziran/files/text";
import { connectRecovery } from "./recovery-state";
import { connectBackupManagement } from "./backup-management";
import { documents } from "ziran/storage/documents";
import type { RemovableDocuments } from "ziran/storage/documents";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { accountStore } from "./store";
import { connectAccounts, observeAccounts, pollAccounts } from "./state";
import { connectKnownAccounts, followKnownAccount } from "./known";
import {
  startOnlineBackupOpen,
  startOnlineBackupSave,
  startOnlineBackupStatus,
  startOnlineBackupRemoval
} from "./encrypted/backup-online";
import type { BoundSession } from "ziran/mesh/login";
import { clientIdentity } from "ziran/mesh/client-id";
import {
  start as startHttp,
  poll as pollHttp,
  cancel as cancelHttp
} from "ziran/http/text";
import { now } from "ziran/time/time";
import { login } from "ziran/mesh/http";
import { sync } from "ziran/mesh/sync-http";
import { connectProfileSync } from "../profile/sync";
import { recordPictureAppUse } from "../profile/state";
import { sharedBrowserAccounts } from "./shared-browser";

// Drive the returned function on each host frame, including while storage opens.
export function startStandaloneAccounts(
  storage: RemovableDocuments = documents("entity"),
  pictureApp?: string,
  events?: ProfileEvents,
  styleHost = pictureApp ?? "entity"
): () => boolean {
  setStyleHost(styleHost);
  const keys = { generate, publicKey, sign, verify };
  const transport = { start: startHttp, poll: pollHttp, cancel: cancelHttp },
    derivation = { start, poll, cancel },
    client = clientIdentity(storage, randomId);
  const session: { value?: BoundSession } = {};
  // Closing Profile resets the backup dialog. Its session must not own the
  // live subscription that keeps the home screen and embedded tools in sync.
  const backupSession: { value?: BoundSession } = {};
  connectKnownAccounts(storage);
  const accounts = accountStore(storage, keys);
  connectAccounts(accounts);
  const pumpSharedAccounts = sharedBrowserAccounts(accounts, keys);
  observeAccounts((owner, status) => {
    if (status !== "ok" || session.value?.accountId !== owner) {
      session.value = undefined;
    }
    followKnownAccount(owner);
  });
  connectProfileSync({
    events,
    storage,
    client: client.poll,
    session,
    login,
    sync: (options) => sync(options, null),
    keys,
    device: keys,
    now
  });
  connectBackupManagement({
    request: (method, origin, account, twoFactor, current) => {
      const options = {
        origin,
        keys: account,
        provider: keys,
        client: client.poll,
        now,
        current,
        twoFactor,
        session: backupSession
      };
      return method === "GET"
        ? startOnlineBackupStatus(options, transport)
        : startOnlineBackupRemoval(options, transport);
    },
    clearSession: () => {
      backupSession.value = undefined;
    }
  });
  connectRecovery({
    derivation,
    keys,
    random: randomId,
    files: { openText, saveText, poll: pollFile, cancel: cancelFile },
    online: {
      open: (origin, account, password) =>
        startOnlineBackupOpen(
          { origin, account, password, derivation, keys },
          transport
        ),
      save: (origin, account, text, verifier, twoFactor, current) =>
        startOnlineBackupSave(
          {
            origin,
            keys: account,
            provider: keys,
            client: client.poll,
            now,
            current,
            text,
            verifier,
            twoFactor,
            session: backupSession
          },
          transport
        )
    }
  });
  return () => {
    const changed = pollAccounts();
    const used = pictureApp !== undefined && recordPictureAppUse(pictureApp);
    const shared = pumpSharedAccounts();
    return changed || used || shared;
  };
}
