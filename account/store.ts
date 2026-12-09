import type {
  DocumentVersion,
  DocumentWrite,
  RemovableDocuments
} from "../../../../modules/storage/documents";
import { createKeys, validate } from "../../../../modules/mesh/keys";
import type { AccountKeys, KeyProvider } from "../../../../modules/mesh/keys";
import { readRecovery, writeRecovery } from "../../../../modules/mesh/recovery";
import { profileStore } from "../profile/store";
import type { ProfileStore } from "../profile/store";
import { initialPicture } from "../pictures/choice";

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

export interface Selection {
  expectedOwner: string;
  keepProfile: boolean;
  created: boolean;
  context?: string;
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
  return write.failed() ? { ok: false, error: "write" } : undefined;
}

// Entity owns the selection. Hosts supply private documents and key operations;
// importing this store does not bind a provider or start a network operation.
export function accountStore(
  storage: RemovableDocuments,
  provider: KeyProvider
): AccountStore {
  function readSelection(): SelectionRead {
    const saved = storage.read("account.key");
    if (!saved.ok) {
      return { ok: false, error: "read" };
    }
    if (saved.missing) {
      return { ok: true, keys: undefined, context: "", version: { missing: true } };
    }
    const decoded = readRecovery(saved.text, provider);
    return decoded.ok
      ? {
          ok: true,
          keys: decoded.recovery.keys,
          context: decoded.recovery.context,
          version: { text: saved.text }
        }
      : decoded;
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
      }
      if (choice.created) {
        value.picture_kind = 0;
        value.picture = initialPicture(owner, value.pictures);
      }
      const write = target.write(value, saved.version);
      if (!write.ok) {
        return rejectedAccount(write.error === "invalid" ? "profile" : "write");
      }
      profileWrite = write.write;
    }
    // Publish the selection only after its profile write commits.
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
        if (keyWrite === undefined) {
          keyWrite = storage.writeIf("account.key", text, version);
        }
        result = persisted(keyWrite, owner);
        return result;
      }
    };
  }

  function create(expectedOwner: string, keepProfile: boolean): AccountOperation {
    const generated = createKeys(provider);
    return generated.ok
      ? select(generated.keys, { expectedOwner, keepProfile, created: true })
      : rejectedAccount(generated.error);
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

  return {
    ready: storage.ready,
    failed: storage.failed,
    read,
    profile,
    select,
    create,
    restore,
    signOut
  };
}
