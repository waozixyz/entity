import { accountSigner, createKeys, readKeys, writeKeys } from "ziran/mesh/keys";
import type { BoundSession } from "ziran/mesh/login";
import { sessionValid } from "ziran/mesh/session";
import type { DocumentWrite } from "ziran/storage/documents";
import { defaultNode } from "./model";
import type { ProfileSyncDeps } from "./sync";

// A device-local identity for the node's daily allowance. Never select it as
// the profile, publish it to the browser hub, or start account synchronization.
const file = "lumi-guest.json";
let cached: BoundSession | undefined;

export function forgetGuest(session: BoundSession) {
  if (cached === session) cached = undefined;
}

export function guestLogin(connection: ProfileSyncDeps) {
  const { storage, keys, now } = connection;
  let saving: DocumentWrite | undefined;
  let login: ReturnType<ProfileSyncDeps["login"]> | undefined;
  const deadline = Date.now() + 30000;
  function poll(): BoundSession | "pending" | "failed" {
    if (Date.now() > deadline || storage.failed()) return "failed";
    if (!storage.ready()) return "pending";
    const client = connection.client();
    if (client.state !== "ready") return client.state === "pending" ? "pending" : "failed";
    if (login) {
      const result = login.poll();
      if (result.state === "pending") return "pending";
      if (result.state !== "ready" || result.session.clientId !== client.id) return "failed";
      cached = result.session;
      return cached;
    }
    if (cached && cached.clientId === client.id && sessionValid(cached.value, now())) return cached;
    if (saving) {
      if (saving.failed()) return "failed";
      if (!saving.done() && !saving.conflict()) return "pending";
      saving = undefined;
    }
    const stored = storage.read(file);
    if (!stored.ok) return "failed";
    if (stored.missing) {
      const created = createKeys(keys);
      if (!created.ok) return "failed";
      const text = writeKeys(created.keys);
      if (!text) return "failed";
      // Concurrent tabs must use the durable winner, even on first use.
      saving = storage.writeIf(file, text, { missing: true });
      return saving ? "pending" : "failed";
    }
    const saved = readKeys(stored.text, keys);
    if (!saved.ok) return "failed";
    const { accountId, publicKey } = saved.keys;
    login = connection.login({
      origin: defaultNode,
      identity: { accountId, publicKey, clientId: client.id, restore: false },
      sign: accountSigner(saved.keys, keys),
      now
    });
    return "pending";
  }
  return { poll, cancel: () => login?.cancel() };
}
