import { isHex } from "ziran/bytes/hex";
import type {
  DocumentVersion,
  DocumentWrite,
  RemovableDocuments
} from "ziran/storage/documents";
import { createKeys, validate } from "ziran/mesh/keys";
import type { AccountKeys, KeyProvider } from "ziran/mesh/keys";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import { profileStore } from "../profile/store";
import type { ProfileStore } from "../profile/store";
import {
  addJoin,
  addTemporary,
  forgetJoin,
  isTemporary,
  keepTemporary,
  pendingJoin,
  readTemporary
} from "./temporary";

export type AccountRead =
  | { ok: true; keys: AccountKeys | undefined; context: string }
  | { ok: false; error: string };
export type AccountChange = { ok: true; owner: string } | { ok: false; error: string };

export interface AccountOperation {
  poll: () => AccountChange | undefined;
}

type SelectionRead =
  | {
      ok: true;
      keys: AccountKeys | undefined;
      context: string;
      version: DocumentVersion;
    }
  | { ok: false; error: string };

interface ValidatedSelection {
  text: string;
  keys: AccountKeys;
  context: string;
}

function snapshot(selection: ValidatedSelection): SelectionRead {
  // Callers may edit their keys; never expose the cached validation result.
  return {
    ok: true,
    keys: {
      accountId: selection.keys.accountId,
      publicKey: selection.keys.publicKey,
      privateKey: selection.keys.privateKey
    },
    context: selection.context,
    version: { text: selection.text }
  };
}

export interface Selection {
  expectedOwner: string;
  keepProfile: boolean;
  created: boolean;
  recoveryNode?: string;
  context?: string;
  temporary?: boolean;
}

export interface AccountStore {
  ready: () => boolean;
  failed: () => boolean;
  read: () => AccountRead;
  profile: (owner: string) => ProfileStore;
  select: (keys: AccountKeys, choice: Selection) => AccountOperation;
  create: (expectedOwner: string, keepProfile: boolean) => AccountOperation;
  restore: (
    text: string,
    expectedOwner: string,
    keepProfile: boolean
  ) => AccountOperation;
  signOut: (expectedOwner: string) => AccountOperation;
  origin: (owner: string) => string;
  temporary: (owner: string) => boolean | undefined;
  join: (owner: string) => string;
  createTemporary: (expectedOwner: string) => AccountOperation;
  keep: (expectedOwner: string) => AccountOperation;
  joined: (owner: string, account: string) => boolean;
}

function originName(owner: string): string {
  return "account-origin." + owner + ".json";
}

export function rejectedAccount(error: string): AccountOperation {
  return { poll: () => ({ ok: false, error }) };
}

function persisted(
  write: DocumentWrite | undefined,
  owner: string
): AccountChange | undefined {
  if (write === undefined) {
    return { ok: false, error: "write" };
  }
  if (write.done()) {
    return { ok: true, owner };
  }
  if (write.conflict()) {
    return { ok: false, error: "changed" };
  }
  if (write.failed()) {
    return { ok: false, error: "write" };
  }
  return undefined;
}

// Entity owns the selection. Hosts supply private documents and key operations;
// importing this store does not bind a provider or start a network operation.
export function accountStore(
  storage: RemovableDocuments,
  provider: KeyProvider
): AccountStore {
  let validated: ValidatedSelection | undefined;

  function readSelection(): SelectionRead {
    const saved = storage.read("account.key");
    if (!saved.ok) {
      validated = undefined;
      return { ok: false, error: "read" };
    }
    if (saved.missing) {
      validated = undefined;
      return { ok: true, keys: undefined, context: "", version: { missing: true } };
    }
    // Always read shared storage, but validate unchanged key material only once.
    const cached = validated;
    if (cached !== undefined && cached.text === saved.text) {
      return snapshot(cached);
    }
    validated = undefined;
    const decoded = readRecovery(saved.text, provider);
    if (!decoded.ok) {
      return decoded;
    }
    const current = {
      text: saved.text,
      keys: decoded.recovery.keys,
      context: decoded.recovery.context
    };
    validated = current;
    return snapshot(current);
  }

  function read(): AccountRead {
    const selection = readSelection();
    return selection.ok
      ? { ok: true, keys: selection.keys, context: selection.context }
      : selection;
  }

  function profile(owner: string) {
    return profileStore(storage, owner);
  }

  function select(keys: AccountKeys, choice: Selection): AccountOperation {
    const next = validate(keys, provider);
    if (!next.ok) {
      return rejectedAccount(next.error);
    }
    const current = readSelection();
    if (!current.ok) {
      return rejectedAccount(current.error);
    }
    const previous = current.keys === undefined ? "" : current.keys.accountId;
    if (previous !== choice.expectedOwner) {
      return rejectedAccount("changed");
    }
    const owner = next.keys.accountId;
    const context =
      choice.context === undefined
        ? previous === owner
          ? current.context
          : ""
        : choice.context;
    const text = writeRecovery({ keys: next.keys, context });
    if (text === undefined) {
      return rejectedAccount("format");
    }
    const target = profile(owner),
      saved = target.read();
    if (!saved.ok) {
      return rejectedAccount("profile");
    }
    let profileWrite: DocumentWrite | undefined;
    if (previous !== owner && (saved.missing || choice.keepProfile)) {
      let value = saved.value;
      if (choice.keepProfile) {
        const local = profile(previous).read();
        if (!local.ok) {
          return rejectedAccount("profile");
        }
        value = local.value;
        value.owner_id = owner;
      } else if (saved.missing && choice.recoveryNode !== undefined) {
        // Bootstrap the first pull from the node that supplied the backup.
        // Leave nodes_changed at zero so the account's synced preference wins.
        value.nodes = [choice.recoveryNode];
        value.preferred = 0;
      }
      const write = target.write(value, saved.version);
      if (!write.ok) {
        return rejectedAccount(write.error === "invalid" ? "profile" : "write");
      }
      profileWrite = write.write;
    }
    const originRead = storage.read(originName(owner));
    if (!originRead.ok) {
      return rejectedAccount("write");
    }
    const originText = choice.created
      ? '{"version":1,"created":true}'
      : '{"version":1,"created":false}';
    let originWrite: DocumentWrite | undefined =
      !originRead.missing && originRead.text === originText
        ? undefined
        : storage.writeIf(
            originName(owner),
            originText,
            originRead.missing ? { missing: true } : { text: originRead.text }
          );
    if (
      originWrite === undefined &&
      (originRead.missing || originRead.text !== originText)
    ) {
      return rejectedAccount("write");
    }
    const marks = readTemporary(storage);
    if (marks === undefined) {
      return rejectedAccount("read");
    }
    const joining =
      previous !== "" && previous !== owner && isTemporary(marks, previous);
    let markWrite: DocumentWrite | undefined;
    if (choice.temporary === true || joining) {
      markWrite =
        choice.temporary === true
          ? addTemporary(storage, marks, owner)
          : addJoin(storage, marks, previous, owner);
      if (markWrite === undefined) {
        return rejectedAccount("write");
      }
    }
    // Publish the selection only after its profile and origin writes commit.
    const version = current.version;
    let keyWrite: DocumentWrite | undefined, result: AccountChange | undefined;
    return {
      poll: () => {
        if (result !== undefined) {
          return result;
        }
        if (profileWrite !== undefined) {
          const prepared = persisted(profileWrite, owner);
          if (prepared === undefined) {
            return undefined;
          }
          profileWrite = undefined;
          if (!prepared.ok) {
            result = prepared;
            return result;
          }
        }
        if (originWrite !== undefined) {
          const recorded = persisted(originWrite, owner);
          if (recorded === undefined) {
            return undefined;
          }
          originWrite = undefined;
          if (!recorded.ok) {
            result = recorded;
            return result;
          }
        }
        if (markWrite !== undefined) {
          const marked = persisted(markWrite, owner);
          if (marked === undefined) {
            return undefined;
          }
          markWrite = undefined;
          if (!marked.ok) {
            result = marked;
            return result;
          }
        }
        if (keyWrite === undefined) {
          keyWrite = storage.writeIf("account.key", text, version);
        }
        result = persisted(keyWrite, owner);
        return result;
      }
    };
  }

  function create(
    expectedOwner: string,
    keepProfile: boolean,
    temporary = false
  ): AccountOperation {
    const generated = createKeys(provider);
    return generated.ok
      ? select(generated.keys, { expectedOwner, keepProfile, created: true, temporary })
      : rejectedAccount(generated.error);
  }

  function createTemporary(expectedOwner: string): AccountOperation {
    return create(expectedOwner, true, true);
  }

  function temporary(owner: string): boolean | undefined {
    if (owner === "") {
      return false;
    }
    const marks = readTemporary(storage);
    return marks === undefined ? undefined : isTemporary(marks, owner);
  }

  function join(owner: string): string {
    const marks = readTemporary(storage);
    return marks === undefined ? "" : pendingJoin(marks, owner);
  }

  function keep(expectedOwner: string): AccountOperation {
    const current = readSelection();
    if (!current.ok) {
      return rejectedAccount(current.error);
    }
    const owner = current.keys === undefined ? "" : current.keys.accountId;
    const marks = readTemporary(storage);
    if (marks === undefined) {
      return rejectedAccount("read");
    }
    if (owner === "" || owner !== expectedOwner || !isTemporary(marks, owner)) {
      return rejectedAccount("changed");
    }
    const write = keepTemporary(storage, marks, owner);
    return { poll: () => persisted(write, owner) };
  }

  function joined(owner: string, account: string): boolean {
    const marks = readTemporary(storage);
    if (marks === undefined) {
      return false;
    }
    for (let i = 0; i < marks.joins.length; i++) {
      if (marks.joins[i].account === account && marks.joins[i].into === owner) {
        return forgetJoin(storage, marks, account, owner) !== undefined;
      }
    }
    return true;
  }

  function restore(
    text: string,
    expectedOwner: string,
    keepProfile: boolean
  ): AccountOperation {
    const decoded = readRecovery(text, provider);
    return decoded.ok
      ? select(decoded.recovery.keys, {
          expectedOwner,
          keepProfile,
          created: false,
          context: decoded.recovery.context
        })
      : rejectedAccount(decoded.error);
  }

  function signOut(expectedOwner: string): AccountOperation {
    const current = readSelection();
    if (!current.ok) {
      return rejectedAccount(current.error);
    }
    const owner = current.keys === undefined ? "" : current.keys.accountId;
    if (owner !== expectedOwner) {
      return rejectedAccount("changed");
    }
    const write = storage.removeIf("account.key", current.version);
    return { poll: () => persisted(write, "") };
  }

  function origin(owner: string): string {
    if (!isHex(owner, 64)) {
      return "pending";
    }
    const saved = storage.read(originName(owner));
    if (!saved.ok) {
      return "pending";
    }
    return !saved.missing && saved.text === '{"version":1,"created":true}'
      ? "created"
      : "existing";
  }

  return {
    ready: storage.ready,
    failed: storage.failed,
    read,
    profile,
    select,
    create,
    restore,
    signOut,
    origin,
    temporary,
    join,
    createTemporary,
    keep,
    joined
  };
}
