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

// Drive the returned function on each host frame, including while storage opens.
export function startStandaloneAccounts(): () => boolean {
  const keys = { generate, publicKey, sign, verify };
  connectAccounts(accountStore(documents("entity"), keys));
  connectRecovery({
    derivation: { start, poll, cancel },
    keys,
    random: randomId,
    files: { openText, saveText, poll: pollFile, cancel: cancelFile }
  });
  return pollAccounts;
}
