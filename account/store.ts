import { isHex } from "ziran/bytes/hex";
import type {
  DocumentVersion,
  DocumentWrite,
  RemovableDocuments
} from "ziran/storage/documents";
import { createKeys, validate } from "ziran/mesh/keys";
import type { AccountKeys, KeyProvider } from "ziran/mesh/keys";
import { readRecovery, writeRecovery } from "ziran/mesh/recovery";
import type { Recovery } from "ziran/mesh/recovery";
import { chooseNode, copyProfile, stampProfile } from "../profile/model";
import { profileFile, profileStore } from "../profile/store";
import { readRetained, retainedKey, retainedOwners, writeRetained } from "./retained";
import type { PinRecord } from "./pin";
import {
  lockText,
  lockedOwner,
  pinFile,
  pinMatches,
  pinText,
  readPin,
  unlockText,
  validPin,
  withFailures
} from "./pin";
import type { KeyVault } from "./retained";
import type { ProfileStore } from "../profile/store";
import {
  addJoin,
  addTemporary,
  carriesDew,
  endLocal,
  forgetJoin,
  forgetTemporary,
  hasMarks,
  isTemporary,
  keepTemporary,
  markDew,
  pendingJoin,
  readTemporary,
  temporaryFile
} from "./temporary";

// `locked` is the owner of a PIN-locked selection whose key is not unlocked
// in this process; `keys` is then undefined and nothing can sign or sync.
export type AccountRead =
  | { ok: true; keys: AccountKeys | undefined; context: string; locked: string }
  | { ok: false; error: string };

export interface PinState {
  /** The identity the device PIN protects, or "" when no PIN is set. */
  owner: string;
  failures: number;
  limit: number;
  /** True when this process has the PIN-protected key unlocked. */
  unlocked: boolean;
  /** False until the device keystore answers; no PIN without it. */
  available: boolean;
}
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
      locked: string;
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
    version: { text: selection.text },
    locked: lockedOwner(selection.text) ?? ""
  };
}

export interface Selection {
  expectedOwner: string;
  keepProfile: boolean;
  created: boolean;
  recoveryNode?: string;
  /** A direct key transfer does not authorize contacting a node. */
  localOnly?: boolean;
  /** The node that the account was opened on: written with it, so no other is asked. */
  node?: string;
  context?: string;
  temporary?: boolean;
}

export interface AccountStore {
  ready: () => boolean;
  failed: () => boolean;
  read: () => AccountRead;
  profile: (owner: string) => ProfileStore;
  /** Differs after the selection or this owner's profile changed; undefined is unknown. */
  version: (owner: string) => string | undefined;
  /** Grows after any account document changed; undefined is not watched. */
  changes: () => number | undefined;
  select: (keys: AccountKeys, choice: Selection) => AccountOperation;
  create: (expectedOwner: string, keepProfile: boolean) => AccountOperation;
  restore: (
    text: string,
    expectedOwner: string,
    keepProfile: boolean
  ) => AccountOperation;
  signOut: (expectedOwner: string) => AccountOperation;
  /** Removes a deleted account's key, PIN, profile and marks, and the named documents.
   * With `replace` the next account made here takes over its records and stays local. */
  forget: (
    expectedOwner: string,
    documents: string[],
    replace: boolean
  ) => AccountOperation;
  /** This device has no permission to sync the selected account. */
  local: (owner: string) => boolean;
  origin: (owner: string) => string;
  temporary: (owner: string) => boolean | undefined;
  /** Whether the account is temporary, and the deleted one it takes over. */
  standing: (owner: string) => { temporary: boolean; join: string };
  /** Makes a guest, or takes back the one on this device that carries Dew. */
  createTemporary: (expectedOwner: string) => AccountOperation;
  /** Keeps this guest's key through a later sign-in. False when it cannot. */
  carryDew: (owner: string) => boolean;
  /** Whether this guest went to buy Dew. */
  carriesDew: (owner: string) => boolean;
  keep: (expectedOwner: string) => AccountOperation;
  joined: (owner: string, account: string) => boolean;
  /** A signed-out or switched-away key kept on this device, if any. */
  retained: (owner: string) => Recovery | undefined;
  pin: () => PinState;
  /** Sets the device PIN for the selected, unlocked identity. */
  setPin: (expectedOwner: string, pin: string, limit?: number) => AccountOperation;
  /** Checks the PIN and applies the device’s optional recovery limit. */
  unlock: (pin: string) => AccountOperation;
  changePin: (current: string, next: string, limit?: number) => AccountOperation;
  disablePin: (pin: string) => AccountOperation;
  /** Forgotten PIN: the owner's key file replaces the protected key. */
  recoverPin: (recovery: Recovery) => AccountOperation;
  /** Forgets the unlocked key in this process. */
  lock: () => void;
}

const localOrigin = '{"version":1,"created":false,"localOnly":true}';

function originName(owner: string): string {
  return "account-origin." + owner + ".json";
}

export function rejectedAccount(error: string): AccountOperation {
  return { poll: () => ({ ok: false, error }) };
}

// Runs writes in order; each starts after the previous one commits.
function sequence(
  owner: string,
  steps: (() => DocumentWrite | undefined)[],
  done?: () => AccountChange
): AccountOperation {
  let index = 0,
    active: DocumentWrite | undefined,
    result: AccountChange | undefined;
  return {
    poll: () => {
      while (result === undefined) {
        if (index >= steps.length) {
          result = done !== undefined ? done() : { ok: true, owner };
          break;
        }
        if (active === undefined) {
          active = steps[index]();
          if (active === undefined) {
            result = { ok: false, error: "write" };
            break;
          }
        }
        const settled = persisted(active, owner);
        if (settled === undefined) {
          return undefined;
        }
        if (!settled.ok) {
          result = settled;
          break;
        }
        active = undefined;
        index++;
      }
      return result;
    }
  };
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
  provider: KeyProvider,
  vault?: KeyVault
): AccountStore {
  let validated: ValidatedSelection | undefined;
  // The PIN-unlocked selection, kept only in this process's memory.
  let unlocked: ValidatedSelection | undefined;
  let verified = "";

  function readSelection(): SelectionRead {
    const saved = storage.read("account.key");
    if (!saved.ok) {
      validated = undefined;
      return { ok: false, error: "read" };
    }
    if (saved.missing) {
      validated = undefined;
      return {
        ok: true,
        keys: undefined,
        context: "",
        version: { missing: true },
        locked: ""
      };
    }
    // Always read shared storage, but validate unchanged key material only once.
    const cached = validated;
    if (cached !== undefined && cached.text === saved.text) {
      return snapshot(cached);
    }
    validated = undefined;
    const owner = lockedOwner(saved.text);
    if (owner !== undefined) {
      const open = unlocked;
      if (open !== undefined && open.text === saved.text) {
        return snapshot(open);
      }
      if (verified === owner && vault !== undefined) {
        const recovery = unlockText(saved.text, vault, provider);
        if (recovery !== undefined) {
          const current = { text: saved.text, keys: recovery.keys, context: recovery.context };
          unlocked = current;
          return snapshot(current);
        }
      }
      return {
        ok: true,
        keys: undefined,
        context: "",
        version: { text: saved.text },
        locked: owner
      };
    }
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
      ? {
          ok: true,
          keys: selection.keys,
          context: selection.context,
          locked: selection.keys === undefined ? selection.locked : ""
        }
      : selection;
  }

  function version(owner: string): string | undefined {
    return storage.version === undefined
      ? undefined
      : storage.version(["account.key", temporaryFile, profileFile(owner), originName(owner)]);
  }

  function changes(): number | undefined {
    return storage.changes === undefined ? undefined : storage.changes();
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
    if (current.keys === undefined && current.locked !== "") {
      return rejectedAccount("locked");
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
    const pinned = readPin(storage, vault);
    if (pinned === undefined) {
      return rejectedAccount("read");
    }
    // The device PIN keeps protecting its identity when it is selected again
    // after an unlock. A key file proves ownership on its own: it replaces a
    // PIN that was not entered, as for a forgotten PIN.
    const protect = pinned.owner === owner && verified === owner && vault !== undefined;
    const dropPin = pinned.owner === owner && !protect;
    const text = protect
      ? lockText({ keys: next.keys, context }, vault as KeyVault)
      : writeRecovery({ keys: next.keys, context });
    if (text === undefined) {
      return rejectedAccount(protect ? "device" : "format");
    }
    const pinVersion = pinned.version;
    const target = profile(owner),
      saved = target.read();
    if (!saved.ok) {
      return rejectedAccount("profile");
    }
    let profileWrite: DocumentWrite | undefined;
    const moves =
      choice.node !== undefined &&
      saved.value.nodes[saved.value.preferred] !== choice.node;
    if (previous !== owner && (saved.missing || choice.keepProfile || moves)) {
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
      if (choice.node !== undefined) {
        const before = copyProfile(value);
        if (!chooseNode(value, choice.node, saved.missing)) {
          return rejectedAccount("write");
        }
        // A profile that is not known here yet leaves the clock to the account's own.
        if (!saved.missing || choice.created) {
          stampProfile(before, value, Date.now());
        }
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
    const originText = choice.localOnly
      ? localOrigin
      : choice.created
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
    // Keep a switched-away key in the inactive slot, and take the selected
    // key out of it. Temporary keys join the new account instead, unless they
    // carry Dew: only that key can spend it.
    const kept = readRetained(storage, provider, vault);
    if (kept === undefined) {
      return rejectedAccount("read");
    }
    const retaining = writeRetained(
      storage,
      kept,
      previous !== "" &&
        previous !== owner &&
        (!joining || carriesDew(marks, previous)) &&
        current.keys !== undefined
        ? { keys: current.keys, context: current.context }
        : undefined,
      owner,
      vault
    );
    if (retaining === null) {
      return rejectedAccount("write");
    }
    let retainWrite: DocumentWrite | undefined = retaining;
    let markWrite: DocumentWrite | undefined;
    if (choice.temporary === true || joining) {
      markWrite =
        choice.temporary === true
          ? addTemporary(storage, marks, owner)
          : addJoin(storage, marks, previous, owner);
      if (markWrite === undefined) {
        return rejectedAccount("write");
      }
    } else if (marks.local) {
      markWrite = endLocal(storage, marks);
      if (markWrite === undefined) {
        return rejectedAccount("write");
      }
    }
    // Publish the selection only after its profile and origin writes commit.
    const version = current.version;
    let keyWrite: DocumentWrite | undefined,
      pinWrite: DocumentWrite | undefined,
      result: AccountChange | undefined;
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
        if (retainWrite !== undefined) {
          const retained = persisted(retainWrite, owner);
          if (retained === undefined) {
            return undefined;
          }
          retainWrite = undefined;
          if (!retained.ok) {
            result = retained;
            return result;
          }
        }
        if (keyWrite === undefined) {
          keyWrite = storage.writeIf("account.key", text, version);
        }
        const selected = persisted(keyWrite, owner);
        if (selected === undefined || !selected.ok || !dropPin) {
          result = selected;
          return result;
        }
        if (pinWrite === undefined) {
          pinWrite = storage.removeIf(pinFile, pinVersion);
        }
        result = persisted(pinWrite, owner);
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
    const marks = readTemporary(storage);
    const kept = readRetained(storage, provider, vault);
    if (marks !== undefined && kept !== undefined && !marks.local) {
      for (let i = marks.dew.length - 1; i >= 0; i--) {
        const guest = retainedKey(kept, marks.dew[i]);
        if (guest !== undefined) {
          return select(guest.keys, {
            expectedOwner,
            keepProfile: false,
            created: true,
            context: guest.context,
            temporary: true
          });
        }
      }
    }
    return create(expectedOwner, true, true);
  }

  function carryDew(owner: string): boolean {
    const marks = readTemporary(storage);
    return (
      marks !== undefined &&
      isTemporary(marks, owner) &&
      (carriesDew(marks, owner) || markDew(storage, marks, owner) !== undefined)
    );
  }

  function temporary(owner: string): boolean | undefined {
    if (owner === "") {
      return false;
    }
    const marks = readTemporary(storage);
    return marks === undefined ? undefined : isTemporary(marks, owner);
  }

  function standing(owner: string): { temporary: boolean; join: string } {
    const marks = readTemporary(storage);
    return marks === undefined
      ? { temporary: false, join: "" }
      : { temporary: isTemporary(marks, owner), join: pendingJoin(marks, owner) };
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
    if (current.keys === undefined && current.locked !== "") {
      return rejectedAccount("locked");
    }
    const owner = current.keys === undefined ? "" : current.keys.accountId;
    if (owner !== expectedOwner || current.keys === undefined) {
      return rejectedAccount("changed");
    }
    // Sign-out keeps the key in the inactive slot before clearing the selection.
    const kept = readRetained(storage, provider, vault);
    if (kept === undefined) {
      return rejectedAccount("read");
    }
    const retaining = writeRetained(
      storage,
      kept,
      { keys: current.keys, context: current.context },
      "",
      vault
    );
    if (retaining === null) {
      return rejectedAccount("write");
    }
    let retainWrite: DocumentWrite | undefined = retaining;
    const version = current.version;
    let removal: DocumentWrite | undefined;
    return {
      poll: () => {
        if (retainWrite !== undefined) {
          const retained = persisted(retainWrite, "");
          if (retained === undefined || !retained.ok) {
            if (retained !== undefined) {
              retainWrite = undefined;
              return retained;
            }
            return undefined;
          }
          retainWrite = undefined;
        }
        if (removal === undefined) {
          removal = storage.removeIf("account.key", version);
        }
        return persisted(removal, "");
      }
    };
  }

  function local(owner: string): boolean {
    const marks = readTemporary(storage);
    if (marks === undefined || (marks.local && isTemporary(marks, owner))) return true;
    const origin = storage.read(originName(owner));
    return !origin.ok || (!origin.missing && origin.text === localOrigin);
  }

  function forget(
    expectedOwner: string,
    documents: string[],
    replace: boolean
  ): AccountOperation {
    const current = readSelection();
    if (!current.ok) {
      return rejectedAccount(current.error);
    }
    if (current.keys === undefined || current.keys.accountId !== expectedOwner) {
      return rejectedAccount("changed");
    }
    const owner = expectedOwner;
    const kept = readRetained(storage, provider, vault),
      pinned = readPin(storage, vault),
      marks = readTemporary(storage);
    if (kept === undefined || pinned === undefined || marks === undefined) {
      return rejectedAccount("read");
    }
    // The key goes after the documents, so a failed step can be tried again.
    const steps: (() => DocumentWrite | undefined)[] = [];
    const names = documents.concat([originName(owner), profileFile(owner)]);
    for (let i = 0; i < names.length; i++) {
      const name = names[i],
        saved = storage.read(name);
      if (!saved.ok) {
        return rejectedAccount("read");
      }
      if (!saved.missing) {
        const text = saved.text;
        steps.push(() => storage.removeIf(name, { text }));
      }
    }
    if (retainedOwners(kept).indexOf(owner) >= 0) {
      steps.push(() => writeRetained(storage, kept, undefined, owner, vault) ?? undefined);
    }
    const version = current.version;
    steps.push(() => storage.removeIf("account.key", version));
    if (pinned.owner === owner) {
      steps.push(() => storage.removeIf(pinFile, pinned.version));
    }
    if (replace || hasMarks(marks, owner)) {
      steps.push(() => forgetTemporary(storage, marks, owner, replace));
    }
    return sequence("", steps, () => {
      verified = "";
      unlocked = undefined;
      return { ok: true, owner: "" };
    });
  }

  function retained(owner: string): Recovery | undefined {
    const pinned = readPin(storage, vault);
    if (pinned === undefined || (pinned.owner === owner && verified !== owner)) {
      return undefined;
    }
    const kept = readRetained(storage, provider, vault);
    return kept === undefined ? undefined : retainedKey(kept, owner);
  }

  function pin(): PinState {
    const pinned = readPin(storage, vault);
    const owner = pinned === undefined ? "" : pinned.owner;
    return {
      owner,
      failures: pinned === undefined ? 0 : pinned.failures,
      limit: pinned?.limit ?? 0,
      unlocked: owner !== "" && verified === owner,
      available: vault !== undefined && vault.ready()
    };
  }

  function setPin(expectedOwner: string, next: string, limit = 0): AccountOperation {
    const current = readSelection();
    if (!current.ok) {
      return rejectedAccount(current.error);
    }
    if (current.keys === undefined || current.keys.accountId !== expectedOwner) {
      return rejectedAccount("changed");
    }
    const pinned = readPin(storage, vault);
    if (pinned === undefined) {
      return rejectedAccount("read");
    }
    if (vault === undefined || !validPin(next) || (pinned.owner !== "" && pinned.owner !== expectedOwner)) {
      return rejectedAccount(validPin(next) ? "device" : "pin-format");
    }
    const record = pinText(expectedOwner, next, limit, vault);
    const locked = lockText({ keys: current.keys, context: current.context }, vault);
    if (record === undefined || locked === undefined) {
      return rejectedAccount("device");
    }
    const keyVersion = current.version;
    return sequence(
      expectedOwner,
      [
        () => storage.writeIf(pinFile, record, pinned.version),
        () => {
          // The sealed text can be read before its write reports back. It is open
          // from the start, or a look in between would find a locked account.
          unlocked = { text: locked, keys: current.keys as AccountKeys, context: current.context };
          return storage.writeIf("account.key", locked, keyVersion);
        }
      ],
      () => {
        verified = expectedOwner;
        return { ok: true, owner: expectedOwner };
      }
    );
  }

  // A wrong PIN whose raised count is already stored. The last allowed
  // failure removes the protected key; profiles and records stay.
  function wrongPin(counted: PinRecord): AccountOperation {
    const owner = counted.owner;
    verified = "";
    unlocked = undefined;
    if (!counted.limit || counted.failures < counted.limit) {
      return { poll: () => ({ ok: false, error: "pin" }) };
    }
    const steps: (() => DocumentWrite | undefined)[] = [];
    const saved = storage.read("account.key");
    if (saved.ok && !saved.missing && lockedOwner(saved.text) === owner) {
      const text = saved.text;
      steps.push(() => storage.removeIf("account.key", { text }));
    }
    const kept = readRetained(storage, provider, vault);
    if (kept !== undefined) {
      const removal = writeRetained(storage, kept, undefined, owner, vault);
      if (removal !== undefined && removal !== null) {
        steps.push(() => removal);
      }
    }
    steps.push(() => storage.removeIf(pinFile, counted.version));
    return sequence(owner, steps, () => ({ ok: false, error: "pin-locked" }));
  }

  // Every PIN entry first stores its raised failure count, conditional on the
  // record it read, and only then compares. Quitting mid-check never returns
  // an attempt, and two entries at once cannot share one. A record already at
  // the limit, from an entry interrupted before its comparison, locks out.
  function attempt(
    pinned: PinRecord,
    entered: string,
    matched: (counted: PinRecord) => AccountOperation
  ): AccountOperation {
    if (pinned.limit && pinned.failures >= pinned.limit) {
      return wrongPin(pinned);
    }
    const failures = pinned.failures + 1;
    const reserved = withFailures(pinned, failures);
    const counting = sequence(pinned.owner, [
      () => storage.writeIf(pinFile, reserved, pinned.version)
    ]);
    let next: AccountOperation | undefined;
    return {
      poll: () => {
        if (next === undefined) {
          const counted = counting.poll();
          if (counted === undefined) {
            return undefined;
          }
          if (!counted.ok) {
            verified = "";
            return { ok: false, error: counted.error === "changed" ? "changed" : "pin-attempt" };
          }
          const record = { ...pinned, failures, version: { text: reserved } };
          next = pinMatches(pinned, entered) ? matched(record) : wrongPin(record);
        }
        return next.poll();
      }
    };
  }

  function unlock(entered: string): AccountOperation {
    const pinned = readPin(storage, vault);
    if (pinned === undefined) {
      return rejectedAccount("read");
    }
    if (pinned.owner === "") {
      return rejectedAccount("changed");
    }
    if (pinned.hash === "") {
      return rejectedAccount("device");
    }
    return attempt(pinned, entered, (counted) =>
      sequence(
        counted.owner,
        [() => storage.writeIf(pinFile, withFailures(counted, 0), counted.version)],
        () => {
          verified = counted.owner;
          return { ok: true, owner: counted.owner };
        }
      )
    );
  }

  function changePin(entered: string, next: string, limit?: number): AccountOperation {
    const pinned = readPin(storage, vault);
    if (pinned === undefined) {
      return rejectedAccount("read");
    }
    if (pinned.owner === "" || vault === undefined || pinned.hash === "") {
      return rejectedAccount("device");
    }
    if (!validPin(next)) {
      return rejectedAccount("pin-format");
    }
    const record = pinText(pinned.owner, next, limit ?? pinned.limit, vault);
    if (record === undefined) {
      return rejectedAccount("device");
    }
    return attempt(pinned, entered, (counted) =>
      sequence(counted.owner, [() => storage.writeIf(pinFile, record, counted.version)], () => {
        verified = counted.owner;
        return { ok: true, owner: counted.owner };
      })
    );
  }

  // Turning the PIN off stores the selected key as a plain recovery document
  // again, or simply forgets the PIN of a signed-out identity.
  function disablePin(entered: string): AccountOperation {
    const pinned = readPin(storage, vault);
    if (pinned === undefined) {
      return rejectedAccount("read");
    }
    if (pinned.owner === "" || pinned.hash === "") {
      return rejectedAccount("device");
    }
    return attempt(pinned, entered, (counted) => {
      // The selected key opens only after the PIN matched.
      verified = counted.owner;
      const current = readSelection();
      if (!current.ok) {
        return rejectedAccount(current.error);
      }
      const steps: (() => DocumentWrite | undefined)[] = [];
      if (current.keys !== undefined && current.keys.accountId === counted.owner) {
        const plain = writeRecovery({ keys: current.keys, context: current.context });
        if (plain === undefined) {
          return rejectedAccount("format");
        }
        const keyVersion = current.version;
        steps.push(() => storage.writeIf("account.key", plain, keyVersion));
      }
      steps.push(() => storage.removeIf(pinFile, counted.version));
      return sequence(counted.owner, steps, () => {
        verified = "";
        unlocked = undefined;
        return { ok: true, owner: counted.owner };
      });
    });
  }

  function recoverPin(recovery: Recovery): AccountOperation {
    const pinned = readPin(storage, vault);
    if (pinned === undefined) {
      return rejectedAccount("read");
    }
    const checked = validate(recovery.keys, provider);
    if (!checked.ok) {
      return rejectedAccount(checked.error);
    }
    if (pinned.owner === "" || checked.keys.accountId !== pinned.owner) {
      return rejectedAccount("wrong-key");
    }
    const saved = storage.read("account.key");
    if (!saved.ok) {
      return rejectedAccount("read");
    }
    const plain = writeRecovery({ keys: checked.keys, context: recovery.context });
    if (plain === undefined) {
      return rejectedAccount("format");
    }
    const steps: (() => DocumentWrite | undefined)[] = [];
    if (!saved.missing && lockedOwner(saved.text) === pinned.owner) {
      const text = saved.text;
      steps.push(() => storage.writeIf("account.key", plain, { text }));
    }
    steps.push(() => storage.removeIf(pinFile, pinned.version));
    return sequence(pinned.owner, steps, () => {
      verified = "";
      unlocked = undefined;
      return { ok: true, owner: pinned.owner };
    });
  }

  function lock() {
    verified = "";
    unlocked = undefined;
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
    version,
    changes,
    select,
    create,
    restore,
    signOut,
    forget,
    local,
    origin,
    temporary,
    standing,
    createTemporary,
    carryDew,
    carriesDew: (owner) => {
      const marks = owner === "" ? undefined : readTemporary(storage);
      return marks !== undefined && carriesDew(marks, owner);
    },
    keep,
    joined,
    retained,
    pin,
    setPin,
    unlock,
    changePin,
    disablePin,
    recoverPin,
    lock
  };
}
