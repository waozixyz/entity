import { parseJson } from "ziran";
import { objectMembers, memberText } from "ziran/json/members";
import { byteLength } from "ziran/text/utf8";
import { nodeOrigin } from "ziran/mesh/origin";
import { knownLanguage, nodeLimit } from "./model";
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
    theme_changed: value.theme_changed,
    theme: value.theme,
    accent: value.accent,
    text_scale: value.text_scale,
    theme_flags: value.theme_flags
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
  let changed = false;
  const identity = clock(field("identity_changed")),
    name = field("name"),
    intention = field("intention");
  if (
    identity >= 0 &&
    text(name, 64) &&
    text(intention, 128) &&
    better(current.identity_changed, identity)
  ) {
    current.name = name as string;
    current.intention = intention as string;
    current.identity_changed = identity;
    changed = true;
  }
  // The portrait has its own record. A theme update must never move its clock
  // or overwrite a newer language, account name, or node preference.
  const themeClock = clock(field("theme_changed"));
  if (themeClock > current.theme_changed) {
    const theme = clock(field("theme")),
      accent = clock(field("accent")),
      scale = clock(field("text_scale")),
      flags = clock(field("theme_flags"));
    if (
      theme >= 0 &&
      theme <= 2 &&
      accent >= 0 &&
      accent <= 15 &&
      scale >= 85 &&
      scale <= 130 &&
      flags >= 0 &&
      flags <= 3
    ) {
      current.theme = theme;
      current.accent = accent;
      current.text_scale = scale;
      current.theme_flags = flags;
      current.theme_changed = themeClock;
      changed = true;
    }
  }
  const nodesClock = clock(field("nodes_changed")),
    nodes = field("nodes"),
    preferred = clock(field("preferred"));
  if (
    nodesClock >= 0 &&
    better(current.nodes_changed, nodesClock) &&
    Array.isArray(nodes) &&
    nodes.length >= 1 &&
    nodes.length <= nodeLimit &&
    preferred >= 0 &&
    preferred < nodes.length
  ) {
    const origins: string[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const origin = typeof nodes[i] === "string" ? nodeOrigin(nodes[i]) : undefined;
      if (!origin) {
        return changed;
      }
      for (let j = 0; j < origins.length; j++) {
        if (origins[j] === origin) {
          return changed;
        }
      }
      origins.push(origin);
    }
    current.nodes = origins;
    current.preferred = preferred;
    current.nodes_changed = nodesClock;
    changed = true;
  }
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
    changed = true;
  }
  return changed;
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
