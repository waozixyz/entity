import { parseJson } from "ziran";
import { objectMembers, memberText } from "ziran/json/members";
import { byteLength } from "ziran/text/utf8";
import { nodeOrigin } from "ziran/mesh/origin";
import { fieldTimes, joinNodes, validTimes } from "./field-times";
import { knownLanguage, nodeLimit, profileRecordClock as recordClock } from "./model";
import type { Profile } from "./model";
import { readAppearance, refreshAppearance, writeAppearance } from "../appearance";

export const profileKind = "profile";
// The initial profile port used the same ID as the released Jungle unlock.
// Read the old profile schema there, and write details under their own ID.
export const previousProfileRecordId = "00000000000000000000000000000002";
export const profileRecordId = "00000000000000000000000000000008";
export const profileSchema = "entity.profile.v1";

const clockLimit = 9007199254740991;

function clock(value: unknown): number {
  return typeof value === "number" &&
    Math.floor(value) === value &&
    value >= 0 &&
    value <= clockLimit
    ? value
    : -1;
}

function text(value: unknown, capacity: number): boolean {
  return (
    typeof value === "string" &&
    value.indexOf("\u0000") < 0 &&
    byteLength(value) < capacity
  );
}

export function writeProfileRecord(value: Profile): string {
  return JSON.stringify({
    version: 1,
    name: value.name,
    intention: value.intention,
    identity_changed: value.identity_changed,
    nodes: value.nodes,
    preferred: value.preferred,
    nodes_changed: value.nodes_changed,
    language: value.language,
    language_changed: value.language_changed,
    field_times: value.field_times,
    profile_changed: value.profile_changed
  });
}

function better(local: number, incoming: number): boolean {
  return incoming > local;
}

export function mergeProfileRecord(current: Profile, document: string): boolean {
  if (byteLength(document) > 8192) {
    return false;
  }
  const members = objectMembers(document);
  if (!members) {
    return false;
  }
  const field = (name: string): unknown => {
    const raw = memberText(members, name);
    return raw === undefined ? undefined : parseJson(raw).value;
  };
  if (field("version") !== 1) {
    return false;
  }
  const before = writeProfileRecord(current);
  const identity = clock(field("identity_changed"));
  const name = field("name"), intention = field("intention");
  const nodesClock = clock(field("nodes_changed"));
  const nodes = field("nodes"), preferred = clock(field("preferred"));
  const origins: string[] = [];
  if (Array.isArray(nodes) && nodes.length <= nodeLimit) {
    for (const value of nodes) {
      const origin = typeof value === "string" && byteLength(value) < 256 ? nodeOrigin(value) : undefined;
      if (!origin || origins.includes(origin)) return false;
      origins.push(origin);
    }
  }
  const incoming = field("field_times");
  if (incoming !== undefined && !validTimes(incoming, identity, origins, nodesClock)) return false;
  const local = fieldTimes(current);
  if ((incoming || identity > current.identity_changed) && text(name, 64) && text(intention, 128)) {
    const nameTime = incoming?.name ?? identity;
    const intentionTime = incoming?.intention ?? identity;
    if (nameTime > local.name) {
      current.name = name as string;
      local.name = nameTime;
    }
    if (intentionTime > local.intention) {
      current.intention = intention as string;
      local.intention = intentionTime;
    }
    current.identity_changed = Math.max(current.identity_changed, identity);
  }
  if (nodesClock >= 0 && preferred >= 0 && preferred < origins.length) {
    if (incoming && nodesClock > 0 && current.nodes_changed > 0) {
      joinNodes(current, local, origins, preferred, incoming, nodeLimit);
    } else if (nodesClock > current.nodes_changed) {
      // A v1 snapshot has no per-server deletion history. Keep its group semantics.
      current.nodes = origins;
      current.preferred = preferred;
      local.added = incoming?.added ?? origins.map(() => nodesClock);
      local.preferred = incoming?.preferred ?? nodesClock;
      local.removed = incoming?.removed ?? [];
    }
    current.nodes_changed = Math.max(current.nodes_changed, nodesClock);
  }
  if (current.field_times || incoming) current.field_times = local;
  const languageClock = clock(field("language_changed")),
    language = field("language");
  if (
    languageClock >= 0 &&
    better(current.language_changed, languageClock) &&
    typeof language === "string" &&
    (language === "" || knownLanguage(language))
  ) {
    current.language = language;
    current.language_changed = languageClock;
  }
  const revision = clock(field("profile_changed"));
  const peer = Math.max(identity, nodesClock, languageClock, revision);
  if (revision > (current.profile_changed ?? 0)) current.profile_changed = revision;
  // A combined record must outrank both snapshots. Otherwise acknowledging the
  // previous upload may conceal the other device's independent change forever.
  const merged = writeProfileRecord(current);
  const newest = Math.max(peer, recordClock(current));
  if (merged !== before && merged !== document && newest < clockLimit) {
    current.profile_changed = newest + 1;
  }
  return before !== writeProfileRecord(current);
}

export function writeAppearanceRecord(value: Profile): string | undefined {
  return writeAppearance(value);
}

export function mergeAppearanceRecord(current: Profile, document: string): boolean {
  const incoming = readAppearance(document, current, current.pictures);
  if (incoming === undefined) {
    return false;
  }
  const next = refreshAppearance(current, incoming, current.owner_id, current.owner_id);
  if (next === undefined) {
    return false;
  }
  current.picture_kind = next.picture_kind;
  current.picture = next.picture;
  current.abstract_picture = next.abstract_picture;
  current.set_picture = next.set_picture;
  current.appearance_changed = next.appearance_changed;
  current.app_picture_default = undefined;
  return true;
}

export { profileRecordClock } from "./model";
