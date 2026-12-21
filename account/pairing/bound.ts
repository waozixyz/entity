import type { Request, Result } from "ziran/http/text";
import type { Transport } from "ziran/mesh/login";
import { nodeOrigin } from "ziran/mesh/origin";

function loopback(origin: string): boolean {
  const host = origin.slice(origin.indexOf("://") + 3);
  return (
    host === "localhost" ||
    host.startsWith("localhost:") ||
    host === "127.0.0.1" ||
    host.startsWith("127.0.0.1:") ||
    host === "[::1]" ||
    host.startsWith("[::1]:")
  );
}

/** The pairing relay transport for one exact node origin. It refuses every
 * other URL. A loopback node keeps the provider's local-only check; another
 * node is reached through the regular transport. */
export function boundTransport(origin: string, transport: Transport): Transport | undefined {
  if (origin === "" || nodeOrigin(origin) !== origin) {
    return undefined;
  }
  const prefix = origin + "/api/v1/link/";
  const local = loopback(origin);
  return {
    start: (request: Request): Result => {
      const url = request.url;
      if (typeof url !== "string" || url.slice(0, prefix.length) !== prefix) {
        return { state: "error", error: "request" } as Result;
      }
      return transport.start(local ? request : { ...request, localOnly: false });
    },
    poll: (id: number): Result => transport.poll(id),
    cancel: (id: number): Result => transport.cancel(id)
  };
}
