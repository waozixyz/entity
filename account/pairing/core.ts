// App-scoped Core invitations for devices that already share an Entity account.
// No discovery, account import or sync grant. The caller owns the listener,
// acceptance window, local opt-in, persistence and revocation.
import { entityRecordKey } from "../encrypted/entity";
import { encodeUtf8, decodeUtf8 } from "ziran/text/utf8";
import { encodeHex, decodeHex } from "ziran/bytes/hex";
import { encodeBase64Url, decodeBase64Url } from "ziran/bytes/base64url";
import { randomBytes } from "ziran/oqs/keys";
import { open, seal } from "ziran/crypto/xchacha20-poly1305";
import { hex, lanOrigin } from "./protocol";

export const corePrefix = "entity-core:1:";
export interface CoreLink {
  endpoint: string;
  id: string;
  expires: number;
  secret: string;
}
export interface CoreContext {
  accountId: string;
  privateKey: number[];
  app: string;
  device: string;
}

export function coreChallenge(): string {
  const bytes = randomBytes(32);
  if (!bytes) throw new Error("Random source unavailable");
  return encodeHex(bytes);
}

function encrypt(key: number[], data: number[], scope: string): string {
  const nonce = randomBytes(24);
  const body = nonce && seal(key, nonce, data, encodeUtf8(scope));
  const text = nonce && body && encodeBase64Url(nonce.concat(body));
  if (!text) throw new Error("Could not seal Core message");
  return text;
}
function decrypt(
  key: number[],
  text: string,
  scope: string,
): number[] | undefined {
  if (typeof text !== "string" || text.length > 90000) return undefined;
  const bytes = decodeBase64Url(text, 65576);
  if (!bytes || bytes.length <= 40) return undefined;
  return open(key, bytes.slice(0, 24), bytes.slice(24), encodeUtf8(scope));
}
function contextKey(context: CoreContext): number[] {
  const key = entityRecordKey(context.privateKey, "direct-core");
  if (
    !key ||
    !hex(context.accountId, 64) ||
    !hex(context.device, 64) ||
    !context.app ||
    context.app.indexOf(":") >= 0
  )
    throw new Error("Invalid Core context");
  return key;
}
function scope(context: CoreContext, purpose: string): string {
  return corePrefix + context.accountId + ":" + context.app + ":" + purpose;
}
export function newCoreLink(
  context: CoreContext,
  endpoint: string,
  now: number,
): CoreLink {
  if (!lanOrigin("http://" + endpoint) || !Number.isFinite(now) || now <= 0)
    throw new Error("Invalid Core address or clock");
  contextKey(context);
  return {
    endpoint,
    id: context.device,
    expires: now + 590,
    secret: coreChallenge(),
  };
}
export function coreInvitation(context: CoreContext, link: CoreLink): string {
  if (link.id !== context.device) throw new Error("Wrong Core");
  return (
    corePrefix +
    encrypt(
      contextKey(context),
      encodeUtf8(JSON.stringify(link)),
      scope(context, "invite"),
    )
  );
}
export function readCoreInvitation(
  context: CoreContext,
  code: string,
  now: number,
): CoreLink | undefined {
  if (
    !code.startsWith(corePrefix) ||
    code.length > 1024 ||
    !Number.isFinite(now) ||
    now <= 0
  )
    return undefined;
  const data = decrypt(
    contextKey(context),
    code.slice(corePrefix.length),
    scope(context, "invite"),
  );
  const text = data && decodeUtf8(data);
  if (!text) return undefined;
  try {
    const link = JSON.parse(text) as CoreLink;
    if (
      typeof link.endpoint !== "string" ||
      !lanOrigin("http://" + link.endpoint) ||
      typeof link.id !== "string" ||
      !hex(link.id, 64) ||
      link.id === context.device ||
      typeof link.secret !== "string" ||
      !hex(link.secret, 64) ||
      !Number.isFinite(link.expires) ||
      link.expires <= now ||
      link.expires > now + 590
    )
      return undefined;
    return link;
  } catch (_) {
    return undefined;
  }
}
// The local choice is separate from a QR invitation and bound to this device.
export function sealCoreChoice(context: CoreContext, choice: string): string {
  return encrypt(
    contextKey(context),
    encodeUtf8(choice),
    scope(context, "saved:" + context.device),
  );
}
export function openCoreChoice(
  context: CoreContext,
  choice: string,
): string | undefined {
  const plain = decrypt(
    contextKey(context),
    choice,
    scope(context, "saved:" + context.device),
  );
  return plain && decodeUtf8(plain);
}

// A connection starts with a fresh host challenge. The client contributes its
// own challenge before it accepts any acknowledgements or sends application data.
// Each direction consumes its own sequence, so a rejected frame never advances it.
export function coreFrames(
  link: CoreLink,
  host: boolean,
  challenge: string,
  client: string,
) {
  const key = decodeHex(link.secret);
  if (!key || key.length !== 32 || !hex(challenge, 64) || !hex(client, 64))
    throw new Error("Invalid Core session");
  const prefix = corePrefix + link.id + ":" + challenge + ":" + client + ":";
  let sent = 0,
    received = 0;
  return {
    send(data: number[]): string {
      if (!data.length || data.length > 65536)
        throw new Error("Invalid Core frame size");
      const text = encrypt(
        key,
        data,
        prefix + (host ? "host:" : "client:") + sent,
      );
      sent++;
      return text;
    },
    receive(text: string): number[] | undefined {
      const data = decrypt(
        key,
        text,
        prefix + (host ? "client:" : "host:") + received,
      );
      if (data) received++;
      return data;
    },
  };
}

// A temporary LAN capability for devices with independent local identities.
// Only use it to exchange the PIN and a fresh persistent link over coreFrames.
export const deviceInvitePrefix = "entity-device:1:";
export function deviceInvitation(
  ctx: CoreContext,
  endpoint: string,
  now: number,
) {
  const link = newCoreLink(ctx, endpoint, now);
  const code = deviceInvitePrefix + ctx.app + ":" + JSON.stringify(link);
  let pin = "";
  while (pin.length < 6) {
    const bytes = randomBytes(8);
    if (!bytes) throw new Error("Random source unavailable");
    for (const b of bytes) {
      if (b < 250 && pin.length < 6) pin += String(b % 10);
    }
  }
  let remaining = 5;
  return {
    link,
    code,
    pin,
    accept(candidate: string, time: number) {
      if (
        remaining <= 0 ||
        !Number.isFinite(time) ||
        time < now ||
        time >= link.expires
      )
        return false;
      remaining--;
      if (candidate !== pin) return false;
      remaining = 0;
      return true;
    },
    exhausted: () => remaining === 0,
  };
}
export function readDeviceInvitation(
  app: string,
  device: string,
  code: string,
  now: number,
): CoreLink | undefined {
  const prefix = deviceInvitePrefix + app + ":";
  if (
    !app ||
    app.includes(":") ||
    !code.startsWith(prefix) ||
    code.length > 512 ||
    !Number.isFinite(now) ||
    now <= 0
  )
    return undefined;
  try {
    const { endpoint, id, secret, expires } = JSON.parse(
      code.slice(prefix.length),
    ) as CoreLink;
    if (
      typeof endpoint !== "string" ||
      !lanOrigin("http://" + endpoint) ||
      typeof id !== "string" ||
      !hex(id, 64) ||
      id === device ||
      typeof secret !== "string" ||
      !hex(secret, 64) ||
      !Number.isFinite(expires) ||
      expires <= now ||
      expires > now + 590
    )
      return undefined;
    return { endpoint, id, secret, expires };
  } catch (_) {
    return undefined;
  }
}
