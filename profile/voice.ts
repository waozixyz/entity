import { parseJson } from "ziran";
import { start, poll, cancel } from "ziran/http/text";
import { isObject } from "ziran/json/json";
import { sessionValid } from "ziran/mesh/session";
import { accountSession } from "../account/state";
import { profile, profileStatus } from "./state";
import { profileSyncConnection, profileSyncStatus } from "./sync";

// Only send to the already connected account node. A change of owner, node
// or client invalidates the response even if it arrives in the same frame.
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
    profileSyncStatus.value === "failed" ||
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

export function canTranscribeVoice() {
  return connected() !== undefined;
}

type Transcript =
  { state: "pending" } | { state: "done"; text: string } | { state: "failed" };

export function transcribeVoice(audio: string) {
  const account = accountSession();
  const session = connected();
  const request =
    session && audio.length > 0 && audio.length <= 2560060
      ? start({
          method: "POST",
          url: session.origin + "/api/v1/lumi/transcribe",
          headers: [
            { name: "Authorization", value: "Bearer " + session.value.token },
            { name: "Content-Type", value: "application/json" }
          ],
          body: JSON.stringify({ audio }),
          timeout: 75000,
          maxBytes: 65536
        })
      : undefined;
  let id = request?.state === "started" ? request.id : -1;
  function stop() {
    if (id >= 0) {
      cancel(id);
    }
    id = -1;
  }
  function read(): Transcript {
    if (id < 0 || !account?.current() || connected() !== session) {
      stop();
      return { state: "failed" };
    }
    const response = poll(id);
    if (response.state === "pending") {
      return { state: "pending" };
    }
    id = -1;
    if (response.state === "done" && response.status === 200) {
      const value = parseJson(response.body).value;
      if (isObject(value) && typeof value.text === "string" && value.text.length > 0) {
        return { state: "done", text: value.text };
      }
    }
    return { state: "failed" };
  }
  return { poll: read, cancel: stop };
}
