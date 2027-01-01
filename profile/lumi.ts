import { parseJson } from "ziran";
import { start, poll, cancel } from "ziran/http/text";
import { isObject } from "ziran/json/json";
import { sessionValid } from "ziran/mesh/session";
import { hostSession as accountSession } from "../account/state";
import { accountLocal } from "../account/temporary";
import { guestLogin, forgetGuest } from "./lumi-guest";
import { profile, profileStatus } from "./state";
import { profileSyncConnection } from "./sync";

// Only send to the already connected account node. A change of owner, node
// or client invalidates the response even if it arrives in the same frame.
// A profile write can fail while the account session remains usable.
function connected() {
  const connection = profileSyncConnection();
  const account = accountSession();
  const current = profile.value;
  const session = connection?.session.value;
  if (
    !connection ||
    !account ||
    !account.owner ||
    !session ||
    profileStatus.value !== "ok" ||
    current.owner_id !== account.owner ||
    session.accountId !== account.owner ||
    session.origin !== current.nodes[current.preferred] ||
    !sessionValid(session.value, connection.now())
  ) {
    return undefined;
  }
  const client = connection.client();
  return client.state === "ready" && client.id === session.clientId
    ? session
    : undefined;
}

function guestAvailable() {
  return accountSession()?.owner === "" && !accountLocal.value && !!profileSyncConnection();
}

export function canUseLumi() {
  return guestAvailable() || connected() !== undefined;
}

export const canTranscribeVoice = canUseLumi;

type Transcript =
  { state: "pending" } | { state: "done"; text: string } | { state: "failed" };

function requestText(
  path: string,
  body: string,
  decode: (value: unknown) => unknown,
  timeout: number,
) {
  const account = accountSession();
  const connection = profileSyncConnection();
  let session = connected();
  const guest = connection && guestAvailable() && body.length > 0 ? guestLogin(connection) : undefined;
  let id = -1;
  let stopped = false;
  function send() {
    if (!session || !body) return;
    const request = start({
      method: "POST",
      url: session.origin + path,
      headers: [
        { name: "Authorization", value: "Bearer " + session.value.token },
        { name: "Content-Type", value: "application/json" },
      ],
      body, timeout, maxBytes: 65536,
    });
    if (request.state === "started") id = request.id;
  }
  if (!guest) send();
  function stop() {
    if (stopped) return;
    stopped = true;
    if (!session) guest?.cancel();
    if (id >= 0) cancel(id);
    id = -1;
  }
  function read(): Transcript {
    if (stopped || !account?.current() || (guest
      ? !guestAvailable() || connection !== profileSyncConnection()
      : connected() !== session)) {
      stop();
      return { state: "failed" };
    }
    if (guest && !session) {
      const result = guest.poll();
      if (result === "pending") return { state: "pending" };
      if (result === "failed") {
        stop();
        return { state: "failed" };
      }
      session = result;
      send();
    }
    if (id < 0 || !session) return { state: "failed" };
    const response = poll(id);
    if (response.state === "pending") {
      return { state: "pending" };
    }
    id = -1;
    if (guest && response.state === "done" && response.status === 401) forgetGuest(session);
    if (response.state === "done" && response.status === 200) {
      const text = decode(parseJson(response.body).value);
      if (typeof text === "string" && text.length > 0) {
        return { state: "done", text };
      }
    }
    return { state: "failed" };
  }
  return { poll: read, cancel: stop };
}

export function transcribeVoice(audio: string) {
  return requestText(
    "/api/v1/lumi/transcribe",
    audio.length > 0 && audio.length <= 2560060
      ? JSON.stringify({ audio })
      : "",
    (value) => (isObject(value) ? value.text : undefined),
    75000,
  );
}

export function askLumi(messages: { role: string; content: string }[]) {
  return requestText(
    "/api/v1/chat/completions",
    JSON.stringify({ messages }),
    (value) =>
      isObject(value) && isObject(value.message)
        ? value.message.content
        : undefined,
    60000,
  );
}

// Keep tool continuations on the account connection. Only the app knows which
// tools were approved and how to interpret their arguments.
export function lumiTurn(messages: unknown[], tools: unknown[], context: object) {
  return requestText(
    "/api/v1/chat/completions",
    JSON.stringify({ messages, tools, context }),
    (value) => isObject(value) && isObject(value.message)
      ? JSON.stringify(value.message) : undefined,
    60000,
  );
}

export function sendFeedback(report: {
  id: string;
  app_id: string;
  title: string;
  message: string;
  context: string;
}) {
  return requestText(
    "/api/v1/feedback",
    JSON.stringify(report),
    (value) => value === report.id ? value : undefined,
    30000,
  );
}
