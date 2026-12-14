import { eventUrl, parseRemoteEvent } from "ziran/mesh/events";
import type { BoundSession } from "ziran/mesh/login";
import { sessionValid } from "ziran/mesh/session";

export interface ProfileEvents {
  open: (url: string, token: string) => number;
  read: (id: number, receive: (text: string) => void) => boolean;
  close: (id: number) => boolean;
}

// Events are hints only. The signed, encrypted sync transaction owns the cursor
// and is the only path that can update the profile.
export function profileEvents(transport: ProfileEvents) {
  let socket = 0,
    next = 0,
    backoff = 1000,
    version = 0;
  let bound = "";
  const closing: { id: number; sent: boolean }[] = [];
  function reset() {
    if (socket) {
      closing.push({ id: socket, sent: transport.close(socket) });
    }
    socket = 0;
    bound = "";
    next = 0;
    version = 0;
    backoff = 1000;
  }
  function poll(
    session: BoundSession | undefined,
    time: number,
    now: () => number,
    failed: boolean
  ) {
    if (bound !== "" && bound !== session?.value.token) {
      reset();
    }
    if (time < next && next - time <= 30000) {
      return false;
    }
    next = time + 150;
    // The host completes a close asynchronously, even after sign-out.
    for (let i = closing.length - 1; i >= 0; i--) {
      const item = closing[i];
      if (!transport.read(item.id, () => {})) {
        closing.splice(i, 1);
      } else if (!item.sent) {
        // Android and browser sockets cannot close until the handshake completes.
        item.sent = transport.close(item.id);
      }
    }
    if (!session || !sessionValid(session.value, now())) {
      if (socket) {
        reset();
      }
      return false;
    }
    let ready = false;
    if (!socket) {
      bound = session.value.token;
      const url = eventUrl(session.origin);
      if (url !== undefined) {
        socket = transport.open(url, session.value.token);
      }
    }
    if (
      !socket ||
      !transport.read(socket, (text) => {
        if (text.length > 4095) {
          return;
        }
        const event = parseRemoteEvent(text, session.accountId);
        if (event.kind === "invalid") {
          return;
        }
        backoff = 1000;
        if (event.kind === "ready") {
          ready = true;
        }
        version = Math.max(version, event.serverVersion);
      })
    ) {
      socket = 0;
      next = time + backoff;
      backoff = Math.min(30000, backoff * 2);
    }
    return ready && failed;
  }
  function changed(since: number) {
    const newer = version > since;
    version = 0;
    return newer;
  }
  return { poll, reset, changed };
}
