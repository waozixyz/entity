import { print, randomId } from "ziran";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { createKeys } from "ziran/mesh/keys";
import { collection } from "ziran/mesh/authorization";
import { newBackupPassword, validPasswordText } from "./account/encrypted/passphrase";
import {
  recoveryKeys,
  sealBackup,
  parseBackup,
  openBackup
} from "./account/encrypted/backup";
import { start, poll, cancel } from "ziran/argon2id/derive";
import * as transport from "ziran/http/text";
import { startOnlineBackupStatus } from "./account/encrypted/backup-online";
import type { BackupOperation } from "./account/encrypted/backup-operation";
import {
  failedBackup,
  startSealBackup,
  startOpenBackup
} from "./account/encrypted/backup-operation";

// Argon2id runs in the background: wait by time, generously, so a busy
// machine slows the test down instead of failing it.
function finish(operation: BackupOperation) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const result = operation.poll();
    if (result.state !== "pending") return result;
  }
  operation.cancel();
  throw new Error("backup timeout after 60 s");
}

export function main() {
  if (
    newBackupPassword("short") ||
    !validPasswordText("short") ||
    newBackupPassword("ABCDEFG1") ||
    newBackupPassword("abcdefg😀") ||
    !newBackupPassword("abcde😀f1") ||
    newBackupPassword("abcde😀1")
  ) {
    throw new Error("password policy");
  }
  if (
    collection("account.keys.v1.data") ||
    collection("private.inbe.v1.data") ||
    !collection("private.other.v1.data")
  )
    throw new Error("collection restrictions");
  const operation = failedBackup("password-policy");
  if (operation.poll().state !== "error" || operation.cancel().state !== "error") {
    throw new Error("terminal failure");
  }
  const bytes: number[] = [];
  for (let i = 0; i < 64; i++) bytes.push(i);
  const derived = recoveryKeys(bytes);
  if (
    !derived ||
    derived.proof !==
      "15e98ebd125513272b06a7c72113579f2f3536a709a8e633617480129e408032" ||
    derived.verifier !==
      "4fab5d8e679d36a9bfccce1df2ef9e1bd6ef5cd3f7c47f49f2a84b7e9f34dd6f"
  ) {
    throw new Error("v3 login proof");
  }
  const provider = { generate, publicKey, sign, verify };
  const account = createKeys(provider);
  if (!account.ok) throw new Error("account generation");
  const recovery = { keys: account.keys, context: "test ñ" };
  const salt = "000102030405060708090a0b0c0d0e0f";
  const nonce = "00112233445566778899aabb";
  const text = sealBackup(recovery, derived, salt, nonce);
  if (!text) throw new Error("seal");
  const parsed = parseBackup(text);
  if (
    !parsed ||
    parsed.authenticated !==
      "waozi-account-backup-v3\nalgorithm=ML-DSA-44\nkdf=Argon2id\nmemory_kib=65536\npasses=3\nlanes=1\nsalt=" +
        salt +
        "\nnonce=" +
        nonce
  ) {
    throw new Error("v3 authenticated header");
  }
  const opened = openBackup(parsed, derived, provider);
  if (
    !opened.ok ||
    opened.recovery.context !== recovery.context ||
    opened.recovery.keys.accountId !== account.keys.accountId
  )
    throw new Error("restore");
  derived.seal[0] = 1;
  if (openBackup(parsed, derived, provider).ok) throw new Error("wrong key accepted");
  const kdf = { start, poll, cancel };
  const password = "test password 42";
  const sealed = finish(startSealBackup(recovery, password, kdf, randomId, true));
  if (sealed.state !== "sealed" || !sealed.verifier) throw new Error("seal operation");
  const restored = finish(startOpenBackup(sealed.text, password, kdf, provider));
  if (restored.state !== "opened" || restored.recovery.context !== recovery.context)
    throw new Error("open operation");
  const status = startOnlineBackupStatus(
    {
      origin: "",
      keys: account.keys,
      provider,
      client: () => ({ state: "ready", id: randomId() }),
      now: () => 0,
      current: () => true,
      twoFactor: ""
    },
    transport
  );
  if (
    status.poll().state !== "error" ||
    status.cancel().state !== "error" ||
    status.poll().state !== "error"
  )
    throw new Error("unconfigured node");
  print("PASS Entity backup v3");
}
