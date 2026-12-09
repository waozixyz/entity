import {
  startSealBackup,
  startOpenBackup
} from "../../../../modules/mesh/backup-operation";
import type {
  BackupOperation,
  Derivation
} from "../../../../modules/mesh/backup-operation";
import type { Recovery } from "../../../../modules/mesh/recovery";
import type { KeyProvider } from "../../../../modules/mesh/keys";
import { rejectedAccount } from "./store";
import type { AccountChange, AccountOperation, AccountStore } from "./store";

export type AccountBackupResult =
  | { state: "pending" }
  | { state: "ready"; owner: string; name: string; text: string }
  | { state: "cancelled" }
  | { state: "error"; error: string };
export type AccountRestoreResult =
  | { state: "pending" }
  | { state: "ready"; owner: string }
  | { state: "restored"; owner: string }
  | { state: "cancelled" }
  | { state: "error"; error: string };

export interface AccountBackup {
  poll: () => AccountBackupResult;
  cancel: () => AccountBackupResult;
}

export interface AccountRestore {
  poll: () => AccountRestoreResult;
  commit: (keepProfile?: boolean) => AccountOperation;
  cancel: () => AccountRestoreResult;
}

function failure(error: string): AccountBackupResult {
  return { state: "error", error };
}

// File export is a separate user action after preparation, so browser saves
// retain user activation. Only the sealed text is exposed to the caller.
export function prepareAccountBackup(
  store: AccountStore,
  owner: string,
  password: string,
  repeat: string,
  derivation: Derivation,
  random: () => string,
  current: () => boolean
): AccountBackup {
  let final: AccountBackupResult | undefined, operation: BackupOperation | undefined;
  const selected = store.read();
  let context = "",
    privateKey = "";
  if (!current()) {
    final = failure("changed");
  } else if (!selected.ok) {
    final = failure(selected.error);
  } else if (selected.keys === undefined || selected.keys.accountId !== owner) {
    final = failure("changed");
  } else if (password !== repeat) {
    final = failure("password-mismatch");
  } else {
    context = selected.context;
    privateKey = selected.keys.privateKey;
    operation = startSealBackup(
      { keys: selected.keys, context },
      password,
      derivation,
      random
    );
  }
  function cancel(): AccountBackupResult {
    if (final !== undefined && final.state !== "ready") {
      return final;
    }
    if (operation !== undefined) {
      operation.cancel();
    }
    operation = undefined;
    privateKey = "";
    final = { state: "cancelled" };
    return final;
  }
  function poll(): AccountBackupResult {
    if (!current() && (final === undefined || final.state === "ready")) {
      cancel();
      final = failure("changed");
      return final;
    }
    if (final !== undefined) {
      return final;
    }
    if (operation === undefined) {
      final = failure("unavailable");
      return final;
    }
    const result = operation.poll();
    if (result.state === "pending") {
      return { state: "pending" };
    }
    operation = undefined;
    function finish(value: AccountBackupResult): AccountBackupResult {
      privateKey = "";
      final = value;
      return value;
    }
    if (result.state === "sealed") {
      const latest = store.read();
      if (!current()) {
        return finish(failure("changed"));
      }
      if (!latest.ok) {
        return finish(failure(latest.error));
      }
      if (
        latest.keys === undefined ||
        latest.keys.accountId !== owner ||
        latest.keys.privateKey !== privateKey ||
        latest.context !== context
      ) {
        return finish(failure("changed"));
      }
      return finish({ state: "ready", owner, name: owner + ".key", text: result.text });
    }
    return finish(result.state === "opened" ? failure("protocol") : result);
  }
  return { poll, cancel };
}

// Decryption and account selection are separate. The view confirms the recovered
// identity before commit; failed writes can retry without another derivation.
export function prepareAccountRestore(
  store: AccountStore,
  expectedOwner: string,
  text: string,
  password: string,
  derivation: Derivation,
  keys: KeyProvider,
  current: () => boolean
): AccountRestore {
  let operation: BackupOperation | undefined;
  const startOwner = expectedOwner;
  let result: AccountRestoreResult = { state: "pending" },
    recovered: Recovery | undefined;
  let committing: AccountOperation | undefined;
  const selected = store.read();
  if (!current()) {
    result = { state: "error", error: "changed" };
  } else if (!selected.ok) {
    result = { state: "error", error: selected.error };
  } else if (
    (selected.keys === undefined ? "" : selected.keys.accountId) !== expectedOwner
  ) {
    result = { state: "error", error: "changed" };
  } else {
    operation = startOpenBackup(text, password, derivation, keys);
  }
  function invalidate(): boolean {
    if (current()) {
      return false;
    }
    if (operation !== undefined) {
      operation.cancel();
    }
    operation = undefined;
    recovered = undefined;
    result = { state: "error", error: "changed" };
    return true;
  }
  function poll(): AccountRestoreResult {
    if (
      committing !== undefined ||
      result.state === "cancelled" ||
      result.state === "error"
    ) {
      return result;
    }
    if (invalidate()) {
      return result;
    }
    if (operation === undefined) {
      return result;
    }
    const reply = operation.poll();
    if (reply.state === "pending") {
      return result;
    }
    operation = undefined;
    if (invalidate()) {
      return result;
    }
    if (reply.state === "opened") {
      recovered = reply.recovery;
      result = { state: "ready", owner: reply.recovery.keys.accountId };
    } else {
      result = reply.state === "sealed" ? { state: "error", error: "protocol" } : reply;
    }
    return result;
  }
  function commit(keepProfile = false): AccountOperation {
    if (committing !== undefined) {
      return committing;
    }
    if (invalidate()) {
      return rejectedAccount("changed");
    }
    if (recovered === undefined || result.state !== "ready") {
      return rejectedAccount("not-ready");
    }
    const change = store.select(recovered.keys, {
      expectedOwner: startOwner,
      keepProfile,
      created: false,
      context: recovered.context
    });
    let final: AccountChange | undefined;
    committing = {
      poll: () => {
        if (final !== undefined) {
          return final;
        }
        final = change.poll();
        if (final === undefined) {
          return undefined;
        }
        if (final.ok) {
          recovered = undefined;
          result = { state: "restored", owner: final.owner };
        } else {
          committing = undefined;
          if (final.error === "changed") {
            recovered = undefined;
            result = { state: "error", error: "changed" };
          }
        }
        return final;
      }
    };
    return committing;
  }
  function cancel(): AccountRestoreResult {
    if (
      committing !== undefined ||
      result.state === "cancelled" ||
      result.state === "error"
    ) {
      return result;
    }
    if (operation !== undefined) {
      operation.cancel();
    }
    operation = undefined;
    recovered = undefined;
    result = { state: "cancelled" };
    return result;
  }
  return { poll, commit, cancel };
}
