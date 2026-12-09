import { randomId } from "ziran";
import { start, poll, cancel } from "../../../../modules/argon2id/derive";
import {
  openText,
  saveText,
  poll as pollFile,
  cancel as cancelFile
} from "../../../../modules/files/text";
import { connectRecovery } from "./recovery-state";
import { documents } from "../../../../modules/storage/documents";
import { generate, publicKey, sign, verify } from "../../../../modules/mldsa44/keys";
import { accountStore } from "./store";
import { connectAccounts, pollAccounts } from "./state";
import {
  startOnlineBackupOpen,
  startOnlineBackupSave
} from "../../../../modules/mesh/backup-online";
import { clientIdentity } from "../../../../modules/mesh/client-id";
import {
  start as startHttp,
  poll as pollHttp,
  cancel as cancelHttp
} from "../../../../modules/http/text";
import { now } from "../../../../modules/time/time";

// Drive the returned function on each host frame, including while storage opens.
export function startStandaloneAccounts(): () => boolean {
  const keys = { generate, publicKey, sign, verify };
  const storage = documents("entity"),
    transport = { start: startHttp, poll: pollHttp, cancel: cancelHttp },
    derivation = { start, poll, cancel },
    client = clientIdentity(storage, randomId);
  connectAccounts(accountStore(storage, keys));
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
            twoFactor
          },
          transport
        )
    }
  });
  return pollAccounts;
}
