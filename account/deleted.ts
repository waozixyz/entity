import { parseJson, signal } from "ziran";
import { isObject } from "ziran/json/json";
import { startLogin } from "ziran/mesh/login";
import type { LoginOptions, LoginResult, Transport } from "ziran/mesh/login";

/** The account that its server reported as deleted, "" for none. For 30 days only
 * a login that asks to restore it brings it back, and only the person may ask. */
export const deletedAccount = signal("");

/** The error that a server's reply names, "" for none. */
export function replyError(body: string): string {
  const parsed = parseJson(body);
  return parsed.ok && isObject(parsed.value) && typeof parsed.value.error === "string"
    ? parsed.value.error
    : "";
}

/** A transport that keeps the last reply, which names the reason of a refusal. */
export function keepReply(
  transport: Transport
): Transport & { status: () => number; error: () => string } {
  let status = 0,
    body = "";
  return {
    start: (request) => {
      status = 0;
      body = "";
      return transport.start(request);
    },
    poll: (id) => {
      const reply = transport.poll(id);
      if (reply.state === "done") {
        status = reply.status;
        body = reply.body;
      }
      return reply;
    },
    cancel: (id) => transport.cancel(id),
    status: () => status,
    error: () => replyError(body)
  };
}

/** A login that notices the answer for a deleted account. */
export function accountLogin(
  options: LoginOptions,
  transport: Transport
): { poll: () => LoginResult; cancel: () => LoginResult } {
  const kept = keepReply(transport);
  const login = startLogin(options, kept);
  return {
    poll: () => {
      const result = login.poll();
      if (
        result.state === "error" &&
        kept.status() === 403 &&
        kept.error() === "account deleted"
      ) {
        deletedAccount.value = options.identity.accountId;
      }
      return result;
    },
    cancel: login.cancel
  };
}
