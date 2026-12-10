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
import { connectAccounts, pollAccounts } from "./state";
import {
  startOnlineBackupOpen,
  startOnlineBackupSave,
  startOnlineBackupStatus,
  startOnlineBackupRemoval
} from "ziran/mesh-module/backup-online";
import type { BoundSession } from "ziran/mesh-module/login";
import { clientIdentity } from "ziran/mesh-module/client-id";
import {
  start as startHttp,
  poll as pollHttp,
  cancel as cancelHttp
} from "ziran/http/text";
import { now } from "ziran/time/time";

// Drive the returned function on each host frame, including while storage opens.
export function startStandaloneAccounts(
  storage: RemovableDocuments = documents("entity")
): () => boolean {
  const keys = { generate, publicKey, sign, verify };
  const transport = { start: startHttp, poll: pollHttp, cancel: cancelHttp },
    derivation = { start, poll, cancel },
    client = clientIdentity(storage, randomId);
  const session: { value?: BoundSession } = {};
  connectAccounts(accountStore(storage, keys));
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
        session
      };
      return method === "GET"
        ? startOnlineBackupStatus(options, transport)
        : startOnlineBackupRemoval(options, transport);
    },
    clearSession: () => {
      session.value = undefined;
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
            session
          },
          transport
        )
    }
  });
  return pollAccounts;
}
