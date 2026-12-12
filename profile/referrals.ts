import { parseJson, signal } from "ziran";
import { start, poll, cancel } from "ziran/http/text";
import { startAccountRequest } from "ziran/mesh/account-request";
import type { AccountRequestOperation } from "ziran/mesh/account-request";
import { amount, DewNode, fields, text } from "./game-panels-model";
import type { ProfileSyncDeps, ProfileSyncScope } from "./sync";

const linkPrefix = "https://dew.waozi.xyz/invite/";
const route = "/api/v1/referrals/";
const digits = "0123456789";

function alphabet(value: string, chars: string, min: number, max: number): boolean {
  if (value.length < min || value.length > max) return false;
  for (let i = 0; i < value.length; i++) if (!chars.includes(value[i])) return false;
  return true;
}

function ownerId(value: string): boolean {
  return alphabet(value, digits + "abcdef", 64, 64);
}

export function invitationCode(input: string): string {
  let code = input.trim();
  if (code.startsWith(linkPrefix)) {
    code = code.slice(linkPrefix.length);
    const marker = code.indexOf("?");
    if (marker >= 0) code = code.slice(0, marker);
    const fragment = code.indexOf("#");
    if (fragment >= 0) code = code.slice(0, fragment);
  }
  if (code.length !== 32) return "";
  let normalized = "";
  for (let index = 0; index < code.length; index++) {
    const upper = "ABCDEF".indexOf(code[index]);
    normalized += upper >= 0 ? "abcdef"[upper] : code[index];
  }
  return alphabet(normalized, digits + "abcdef", 32, 32) ? normalized : "";
}

interface Summary {
  code: string;
  link: string;
  referrer: string;
  earned: number;
  reversed: number;
  offset: number;
}
interface Person {
  owner: string;
  name: string;
  date: string;
}
interface Page {
  people: Person[];
  cursor: string;
}

function summary(value: unknown, owner: string): Summary | undefined {
  const row = fields(value);
  const code = text(row.code),
    link = text(row.invite_url),
    referrer = text(row.referrer_id);
  const earned = amount(row.earned_units),
    reversed = amount(row.reversed_units),
    offset = amount(row.pending_offset_units);
  if (
    row.authority !== DewNode ||
    row.account_id !== owner ||
    !code ||
    invitationCode(code) !== code ||
    link !== linkPrefix + code ||
    (referrer !== "" && !ownerId(referrer)) ||
    amount(row.accepted_count) < 0 ||
    earned < 0 ||
    reversed < 0 ||
    offset < 0
  )
    return undefined;
  return { code, link, referrer, earned, reversed, offset };
}

function accepted(value: unknown): Page | undefined {
  const row = fields(value),
    people: Person[] = [];
  const cursor = text(row.next_cursor);
  if (
    typeof row.next_cursor !== "string" ||
    !alphabet(cursor, digits, 0, 23) ||
    !Array.isArray(row.accepted) ||
    row.accepted.length > 50
  )
    return undefined;
  for (let index = 0; index < row.accepted.length; index++) {
    const person = fields(row.accepted[index]);
    const owner = text(person.account_id),
      name = text(person.display_name),
      date = text(person.accepted_at);
    if (
      !ownerId(owner) ||
      name.length > 255 ||
      date.length < 10 ||
      date.length > 39 ||
      date[4] !== "-" ||
      date[7] !== "-" ||
      !alphabet(date.slice(0, 4) + date.slice(5, 7) + date.slice(8, 10), digits, 8, 8)
    )
      return undefined;
    people.push({ owner, name: name && name !== owner ? name : owner.slice(0, 12), date: date.slice(0, 10) });
  }
  return { people, cursor };
}

function receipt(value: unknown): boolean {
  const row = fields(value),
    id = text(row.welcome_receipt_id);
  return (
    (row.status === "bound" || row.status === "already_bound") &&
    ownerId(text(row.referrer_id)) &&
    id.length > 0 &&
    id.length < 256 &&
    amount(row.welcome_units) === 20000000
  );
}

type Kind = "me" | "accepted" | "claim";
interface Job {
  kind: Kind;
  operation: AccountRequestOperation;
  owner: string;
  origin: string;
  client: string;
  parameter: string;
}
let deps: ProfileSyncDeps | undefined, scope: ProfileSyncScope | undefined;
let job: Job | undefined,
  clientId = "",
  needSummary = false,
  needPage = false;
export const referralOwner = signal(""),
  referralOrigin = signal(""),
  referralScope = signal(0);
export const referralSummary = signal<Summary | undefined>(undefined),
  referralPage = signal<Page | undefined>(undefined);
export const referralGift = signal(false),
  referralError = signal(false),
  rejectedInvite = signal(""),
  referralBusy = signal(false);

export function connectReferrals(value: ProfileSyncDeps): void {
  deps = value;
}

function reset(): void {
  if (job !== undefined) job.operation.cancel();
  job = undefined;
  needSummary = false;
  needPage = false;
  referralSummary.value = undefined;
  referralPage.value = undefined;
  referralGift.value = false;
  rejectedInvite.value = "";
  referralError.value = false;
  referralBusy.value = false;
  referralScope.value++;
}

function request(kind: Kind, parameter = "", app = ""): boolean {
  const d = deps,
    s = scope;
  if (
    job !== undefined ||
    d === undefined ||
    s === undefined ||
    !s.current() ||
    s.origin !== DewNode ||
    !clientId
  )
    return false;
  const session = d.session.value;
  if (
    session === undefined ||
    session.origin !== s.origin ||
    session.accountId !== s.owner ||
    session.clientId !== clientId
  )
    return false;
  const path =
    route +
    kind +
    (kind === "accepted" ? "?cursor=" + (parameter || "0") + "&limit=50" : "");
  const operation = startAccountRequest(
    {
      origin: s.origin,
      identity: {
        accountId: s.owner,
        publicKey: s.keys.publicKey,
        clientId,
        restore: false
      },
      session,
      sign: (message) => {
        const result = d.keys.sign(s.keys.privateKey, message);
        return result.ok ? result.signature : undefined;
      },
      now: d.now,
      timeout: 15000,
      maxBytes: 65536
    },
    {
      method: kind === "claim" ? "POST" : "GET",
      path,
      body:
        kind === "claim"
          ? JSON.stringify({
              code: parameter,
              request_id: "referral-" + parameter,
              source_app_id: app
            })
          : ""
    },
    { start, poll, cancel }
  );
  job = { kind, operation, parameter, owner: s.owner, origin: s.origin, client: clientId };
  referralError.value = false;
  referralBusy.value = true;
  return true;
}

export function refreshReferrals(): void {
  needSummary = true;
  needPage = true;
}

export function nextReferrals(): void {
  const cursor = referralPage.value?.cursor;
  if (cursor) request("accepted", cursor);
}

export function claimReferral(
  owner: string,
  input: string,
  app: string,
  allowed: boolean
): boolean {
  const me = referralSummary.value,
    code = invitationCode(input);
  return (
    allowed &&
    owner === referralOwner.value &&
    me !== undefined &&
    !me.referrer &&
    !referralGift.value &&
    code !== "" && code !== me.code && code !== rejectedInvite.value &&
    request("claim", code, app)
  );
}

export function pumpReferrals(next: ProfileSyncScope | undefined): boolean {
  const current = next !== undefined && next.current() ? next : undefined;
  const device = current === undefined ? undefined : deps?.client();
  const client = device?.state === "ready" ? device.id : "";
  const owner = current?.owner || "",
    origin = current?.origin || "";
  const changed =
    owner !== referralOwner.value ||
    origin !== referralOrigin.value ||
    client !== clientId ||
    (scope !== undefined && !scope.current());
  if (changed) {
    reset();
    referralOwner.value = owner;
    referralOrigin.value = origin;
    clientId = client;
  }
  scope = current;
  if (job === undefined) {
    if (needSummary && request("me")) {
      needSummary = false;
      return true;
    }
    if (needPage && referralSummary.value !== undefined && request("accepted")) {
      needPage = false;
      return true;
    }
    return changed;
  }
  const active = job,
    reply = active.operation.poll();
  if (reply.state === "pending") return changed;
  job = undefined;
  referralBusy.value = false;
  if (
    scope === undefined ||
    !scope.current() ||
    reply.scope.accountId !== active.owner ||
    reply.scope.origin !== active.origin ||
    reply.scope.clientId !== active.client
  )
    return true;
  if (reply.state === "ready" && reply.status === 200) {
    const value = parseJson(reply.body);
    if (value.ok && active.kind === "me") {
      const result = summary(value.value, owner);
      if (result !== undefined) {
        referralSummary.value = result;
        return true;
      }
    } else if (value.ok && active.kind === "accepted") {
      const result = accepted(value.value);
      if (result !== undefined) {
        referralPage.value = result;
        return true;
      }
    } else if (value.ok && receipt(value.value)) {
      referralGift.value = true;
      refreshReferrals();
      return true;
    }
  }
  if (active.kind === "claim" && reply.state === "error" && reply.status === 409 && reply.body) {
    const problem = parseJson(reply.body);
    const reason = problem.ok ? text(fields(problem.value).error) : "";
    if (reason === "referral_cycle" || reason === "self_referral") {
      rejectedInvite.value = active.parameter;
      return true;
    }
  }
  referralError.value = true;
  return true;
}
