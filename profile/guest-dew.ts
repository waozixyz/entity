import type { AccountKeys } from "ziran/mesh/keys";
import type { BoundSession } from "ziran/mesh/login";
import { sessionValid } from "ziran/mesh/session";
import {
  accountSession,
  guestDewOpened,
  syncScope
} from "../account/state";
import { accountTemporary, dewAccount } from "../account/temporary";
import { profile } from "./state";
import { profileSyncConnection } from "./sync";

// A guest buys and spends Dew with a key made on this device. Host apps see no
// account, so they ask here for what a Dew payment needs.

export interface GuestDew {
  owner: string;
  node: string;
}

/** The guest that holds Dew here, or undefined with an account or without one. */
export function guestDewScope(): GuestDew | undefined {
  const owner = dewAccount.value;
  const value = profile.value;
  const node = value.nodes[value.preferred];
  return owner === "" || !accountTemporary.value || value.owner_id !== owner || !node
    ? undefined
    : { owner, node };
}

/** The guest's signed session, once openGuestDew() has connected it. */
export function guestDewSession():
  | { keys: AccountKeys; session: BoundSession; current: () => boolean }
  | undefined {
  const guest = guestDewScope();
  const scope = guest === undefined ? undefined : syncScope();
  const connection = profileSyncConnection();
  const session = connection?.session.value;
  const account = accountSession();
  if (
    scope === undefined ||
    connection === undefined ||
    session === undefined ||
    account === undefined ||
    session.accountId !== scope.owner ||
    session.origin !== scope.origin ||
    !sessionValid(session.value, connection.now())
  ) {
    return undefined;
  }
  return { keys: scope.keys, session, current: account.current };
}

/** Dew was opened, so the guest signs in to its node. */
export function guestDewConnected(): boolean {
  return guestDewOpened() && guestDewScope() !== undefined;
}
