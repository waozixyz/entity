// The mailbox of one direct pairing, in the memory of the device that shows the
// code. It follows the node's /api/v1/link/{put,get,close}: every message is
// written once, and a closed link stays closed. The other device reaches only
// this link, writes only its own message and reads only the other one.
import { hex } from "./protocol";

export type LinkAction = "put" | "get" | "close";
export interface LinkReply {
  status: number;
  body: string;
}
export interface LinkMailbox {
  /** Lets the other device in, once the code exists. */
  open: (id: string, sends: boolean) => void;
  own: (action: LinkAction, body: string) => LinkReply;
  /** No reply means that the message did not come from a device with the code. */
  peer: (action: LinkAction, body: string) => LinkReply | undefined;
  /** Whether the other device read the message that was left for it. */
  collected: () => boolean;
  /** Whether the other device left its own message. */
  written: () => boolean;
  endedBy: () => "" | "own" | "peer";
  /** Forgets the messages and ends the link. */
  end: () => void;
}

const MESSAGE = 16384;
const REQUEST = 17408;

export function linkAction(text: string): LinkAction | undefined {
  if (text === "put") return "put";
  if (text === "get") return "get";
  return text === "close" ? "close" : undefined;
}

export function linkMailbox(): LinkMailbox {
  let id = "",
    peerWrites = "",
    request = "",
    response = "",
    collected = false,
    written = false;
  let ended: "" | "own" | "peer" = "";

  function reply(status: number, data?: string): LinkReply {
    return {
      status,
      body: data === undefined ? "{}" : JSON.stringify({ data }),
    };
  }
  function read(slot: string): LinkReply {
    const data = slot === "request" ? request : response;
    return data === "" ? reply(404) : reply(200, data);
  }
  function write(slot: string, data: string): LinkReply {
    if (ended !== "" || (slot === "request" ? request : response) !== "")
      return reply(409);
    if (slot === "request") request = data;
    else response = data;
    return reply(200);
  }
  function finish(by: "own" | "peer"): void {
    if (ended === "") ended = by;
    request = "";
    response = "";
  }
  function fields(
    body: string,
  ): { id: string; slot: string; data: string } | undefined {
    if (body.length > REQUEST) return undefined;
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch (_) {
      return undefined;
    }
    if (value === null || typeof value !== "object") return undefined;
    const input = value as { id?: unknown; slot?: unknown; data?: unknown };
    return {
      id: typeof input.id === "string" ? input.id : "",
      slot: typeof input.slot === "string" ? input.slot : "",
      data: typeof input.data === "string" ? input.data : "",
    };
  }
  /** Takes the same time for every wrong ID. */
  function known(value: string): boolean {
    if (id === "" || value.length !== id.length) return false;
    let difference = 0;
    for (let i = 0; i < id.length; i++)
      difference += value.charCodeAt(i) === id.charCodeAt(i) ? 0 : 1;
    return difference === 0;
  }

  return {
    open: (value: string, sends: boolean) => {
      id = value;
      peerWrites = sends ? "request" : "response";
    },
    own: (action: LinkAction, body: string) => {
      if (action === "close") {
        finish("own");
        return reply(200);
      }
      const input = fields(body);
      if (input === undefined) return reply(400);
      return action === "put"
        ? write(input.slot, input.data)
        : read(input.slot);
    },
    peer: (action: LinkAction, body: string) => {
      const input = fields(body);
      if (input === undefined || !known(input.id)) return undefined;
      if (action === "close") {
        finish("peer");
        return reply(200);
      }
      if (input.slot !== "request" && input.slot !== "response")
        return reply(400);
      if ((action === "put") !== (input.slot === peerWrites)) return reply(403);
      if (action === "put") {
        const size = input.data.length;
        if (size === 0 || size > MESSAGE || !hex(input.data, size))
          return reply(400);
        const answer = write(input.slot, input.data);
        if (answer.status === 200) written = true;
        return answer;
      }
      const answer = read(input.slot);
      if (answer.status === 200) collected = true;
      return answer;
    },
    collected: () => collected,
    written: () => written,
    endedBy: () => ended,
    end: () => finish("own"),
  };
}
