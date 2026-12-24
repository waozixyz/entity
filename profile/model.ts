import { stampFields, validTimes, type FieldTimes } from "./field-times";
import { parseJson } from "ziran";
import { objectMembers, memberText } from "ziran/json/members";
import { byteLength } from "ziran/text/utf8";
import { nodeOrigin } from "ziran/mesh/origin";
import { languageCodes } from "ziran/i18n/languages";
import { appearanceDiffers, defaultAppearance } from "../appearance";
import { abstractCount, setImages } from "../pictures/sets";
import type { Appearance } from "../appearance";
import { pictureUnlockMask } from "../pictures/unlocks";

export interface Extension {
  id: string;
  label: string;
  summary: string;
  badge: string;
  icon: string;
}

export interface Profile extends Appearance {
  app_picture_default?: true;
  owner_id: string;
  name: string;
  intention: string;
  language: string;
  identity_changed: number;
  field_times?: FieldTimes;
  profile_changed?: number;
  nodes_changed: number;
  language_changed: number;
  pictures: number;
  picture_unlocks: number;
  theme: number;
  accent: number;
  text_scale: number;
  theme_flags: number;
  theme_changed: number;
  material: boolean;
  host_navigation: boolean;
  controls: number;
  profile_sections: number;
  show_storage: boolean;
  preferred: number;
  nodes: string[];
  extensions: Extension[];
}

export const defaultNode = "https://api.waozi.xyz";
export const nodeLimit = 8;
export const nodesControl = 32;

/**
 * Makes `origin` the node of an account. An account that is new on this device
 * takes only nodes that somebody chose, never the preset.
 */
export function chooseNode(value: Profile, origin: string, fresh: boolean): boolean {
  const at = value.nodes.indexOf(origin);
  if (at >= 0) {
    value.preferred = at;
    return true;
  }
  if (fresh && (value.nodes_changed === 0 || value.nodes.length >= nodeLimit)) {
    value.nodes = [origin];
    value.preferred = 0;
    return true;
  }
  if (value.nodes.length >= nodeLimit) {
    return false;
  }
  value.nodes.push(origin);
  value.preferred = value.nodes.length - 1;
  return true;
}

export function defaultProfile(): Profile {
  const picture = defaultAppearance();
  return {
    owner_id: "",
    name: "",
    intention: "",
    language: "",
    identity_changed: 0,
    nodes_changed: 0,
    language_changed: 0,
    picture_kind: picture.picture_kind,
    picture: picture.picture,
    abstract_picture: picture.abstract_picture,
    set_picture: picture.set_picture,
    appearance_changed: 0,
    app_picture_default: true,
    pictures: 268435455,
    picture_unlocks: 0,
    theme: 0,
    accent: 0,
    text_scale: 100,
    theme_flags: 0,
    theme_changed: 0,
    material: true,
    host_navigation: false,
    controls: 1 | nodesControl,
    profile_sections: 31,
    show_storage: true,
    preferred: 0,
    nodes: [defaultNode],
    extensions: []
  };
}

function integer(value: unknown, min: number, max: number): number {
  return typeof value === "number" &&
    Math.floor(value) === value &&
    value >= min &&
    value <= max
    ? value
    : -1;
}

function text(value: unknown, capacity: number, required = false): value is string {
  return (
    typeof value === "string" &&
    value.indexOf("\u0000") < 0 &&
    byteLength(value) < capacity &&
    (!required || value.length > 0)
  );
}

export function knownLanguage(code: string): boolean {
  for (let i = 0; i < languageCodes.length; i++) {
    if (languageCodes[i] === code) {
      return true;
    }
  }
  return false;
}

export function readProfile(document: string): Profile | undefined {
  if (!document.length || byteLength(document) > 16384) {
    return undefined;
  }
  const members = objectMembers(document);
  if (!members) {
    return undefined;
  }
  const field = (name: string): unknown => {
    const raw = memberText(members, name);
    return raw === undefined ? undefined : parseJson(raw).value;
  };
  const number = (name: string, min: number, max: number, initial = -1): number => {
    const value = field(name);
    return value === undefined ? initial : integer(value, min, max);
  };
  if (field("version") !== 1) {
    return undefined;
  }
  const result = defaultProfile();
  const owner = field("owner_id"),
    name = field("name"),
    intention = field("intention");
  if (
    (owner !== undefined && !text(owner, 65)) ||
    !text(name, 64) ||
    !text(intention, 128)
  ) {
    return undefined;
  }
  result.owner_id = owner === undefined ? "" : (owner as string);
  result.name = name;
  result.intention = intention;
  const language = field("language");
  if (language !== undefined) {
    if (typeof language !== "string" || !knownLanguage(language)) {
      return undefined;
    }
    result.language = language;
  }
  if (result.owner_id !== "") {
    if (result.owner_id.length !== 64) {
      return undefined;
    }
    for (let i = 0; i < 64; i++) {
      const c = result.owner_id.charAt(i);
      if (!((c >= "0" && c <= "9") || (c >= "a" && c <= "f"))) {
        return undefined;
      }
    }
  }
  result.picture = number("picture", 0, 27);
  result.picture_kind = number("picture_kind", 0, 3, 0);
  result.abstract_picture = number("abstract_picture", 0, abstractCount - 1, 0);
  result.set_picture = number("set_picture", 0, setImages.length - 1, 0);
  result.appearance_changed = number("appearance_changed", 0, 9007199254740991, 0);
  result.identity_changed = number("identity_changed", 0, 9007199254740991, 0);
  result.nodes_changed = number("nodes_changed", 0, 9007199254740991, 0);
  result.language_changed = number("language_changed", 0, 9007199254740991, 0);
  const appDefault = field("app_picture_default");
  if (appDefault !== undefined && appDefault !== true) {
    return undefined;
  }
  result.app_picture_default =
    appDefault === true &&
    result.appearance_changed === 0 &&
    !appearanceDiffers(result, defaultAppearance())
      ? true
      : undefined;
  result.pictures = number("pictures", 1, 268435455, 268435455);
  result.picture_unlocks = number("picture_unlocks", 0, pictureUnlockMask, 0);
  result.theme = number("theme", 0, 2);
  result.accent = number("accent", 0, 15);
  result.text_scale = number("text_scale", 85, 130, 100);
  result.theme_flags = number("theme_flags", 0, 3, 0);
  result.theme_changed = number("theme_changed", 0, 9007199254740991, 0);
  result.controls = number("controls", 0, 63);
  result.preferred = number("preferred", 0, nodeLimit - 1);
  result.profile_sections = number("profile_sections", 0, 31, 31);
  const navigation = number("host_navigation", 0, 1, 0),
    storage = number("show_storage", 0, 1, 1),
    material = number("material", 0, 1);
  if (
    result.picture < 0 ||
    result.picture_kind < 0 ||
    result.abstract_picture < 0 ||
    result.set_picture < 0 ||
    result.appearance_changed < 0 ||
    result.identity_changed < 0 ||
    result.nodes_changed < 0 ||
    result.language_changed < 0 ||
    result.pictures < 1 ||
    result.picture_unlocks < 0 ||
    !(result.pictures & (1 << result.picture)) ||
    result.theme < 0 ||
    result.accent < 0 ||
    result.text_scale < 0 ||
    result.theme_flags < 0 ||
    result.theme_changed < 0 ||
    result.controls < 0 ||
    result.preferred < 0 ||
    result.profile_sections < 0 ||
    navigation < 0 ||
    storage < 0 ||
    material < 0
  ) {
    return undefined;
  }
  if (result.picture_kind === 2) {
    result.picture_kind = 0;
  }
  result.host_navigation = navigation === 1;
  result.show_storage = storage === 1;
  result.material = material === 1;
  const nodes = field("nodes"),
    extensions = field("extensions");
  if (
    !Array.isArray(nodes) ||
    nodes.length < 1 ||
    nodes.length > nodeLimit ||
    result.preferred >= nodes.length ||
    !Array.isArray(extensions) ||
    extensions.length > 8
  ) {
    return undefined;
  }
  result.nodes = [];
  result.extensions = [];
  for (let i = 0; i < nodes.length; i++) {
    if (!text(nodes[i], 256, true)) {
      return undefined;
    }
    const origin = nodeOrigin(nodes[i]);
    if (!origin) {
      return undefined;
    }
    for (let j = 0; j < result.nodes.length; j++) {
      if (result.nodes[j] === origin) {
        return undefined;
      }
    }
    result.nodes.push(origin);
  }
  const fields = field("field_times");
  if (fields !== undefined) {
    if (!validTimes(fields, result.identity_changed, result.nodes, result.nodes_changed)) return undefined;
    result.field_times = fields;
  }
  const revision = number("profile_changed", 0, 9007199254740991, 0);
  if (revision < 0) return undefined;
  if (revision) result.profile_changed = revision;
  for (let i = 0; i < extensions.length; i++) {
    const value = extensions[i];
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return undefined;
    }
    if (
      !text(value.id, 40, true) ||
      !text(value.label, 128, true) ||
      (value.summary !== undefined && !text(value.summary, 256)) ||
      (value.badge !== undefined && !text(value.badge, 64)) ||
      (value.icon !== undefined && !text(value.icon, 32))
    ) {
      return undefined;
    }
    for (let j = 0; j < result.extensions.length; j++) {
      if (result.extensions[j].id === value.id) {
        return undefined;
      }
    }
    result.extensions.push({
      id: value.id,
      label: value.label,
      summary: value.summary ?? "",
      badge: value.badge ?? "",
      icon: value.icon ?? ""
    });
  }
  return result;
}

function quote(value: string): string {
  let result = '"';
  for (let i = 0; i < value.length; i++) {
    const c = value.charAt(i);
    if (c === '"' || c === "\\") {
      result += "\\" + c;
    } else if (c === "\n") {
      result += "\\n";
    } else if (c === "\r") {
      result += "\\r";
    } else if (c === "\t") {
      result += "\\t";
    } else if (value.charCodeAt(i) >= 32) {
      result += c;
    }
  }
  return result + '"';
}

function clock(name: string, value: number): string {
  return value > 0 ? ',"' + name + '":' + value : "";
}

function sameNodes(a: Profile, b: Profile): boolean {
  if (a.preferred !== b.preferred || a.nodes.length !== b.nodes.length) {
    return false;
  }
  for (let i = 0; i < a.nodes.length; i++) {
    if (a.nodes[i] !== b.nodes[i]) {
      return false;
    }
  }
  return true;
}

function later(previous: number, now: number): number {
  return now > previous ? now : previous + 1;
}

// These fields merge independently but share one record on the node. Every
// local edit must advance the record, even after a clock correction.
export function profileRecordClock(value: Profile): number {
  return Math.max(value.identity_changed, value.nodes_changed, value.language_changed, value.profile_changed ?? 0);
}

export function stampProfile(previous: Profile, next: Profile, now: number) {
  const changed = later(profileRecordClock(previous), now);
  if (next.name !== previous.name || next.intention !== previous.intention || !sameNodes(previous, next)) {
    stampFields(previous, next, changed);
  }
  if (
    next.identity_changed === previous.identity_changed &&
    (next.name !== previous.name || next.intention !== previous.intention)
  ) {
    next.identity_changed = changed;
  }
  if (next.nodes_changed === previous.nodes_changed && !sameNodes(previous, next)) {
    next.nodes_changed = changed;
  }
  if (
    next.language_changed === previous.language_changed &&
    next.language !== previous.language
  ) {
    next.language_changed = changed;
  }
}

export function copyProfile(value: Profile): Profile {
  const copy = readProfile(writeProfile(value) ?? "");
  return copy === undefined ? value : copy;
}

export function writeProfile(value: Profile): string | undefined {
  let nodes = "",
    extensions = "";
  for (let i = 0; i < value.nodes.length; i++) {
    nodes += (i ? "," : "") + quote(value.nodes[i]);
  }
  for (let i = 0; i < value.extensions.length; i++) {
    const e = value.extensions[i];
    extensions +=
      (i ? "," : "") +
      '{"id":' +
      quote(e.id) +
      ',"label":' +
      quote(e.label) +
      ',"summary":' +
      quote(e.summary) +
      ',"badge":' +
      quote(e.badge) +
      ',"icon":' +
      quote(e.icon) +
      "}";
  }
  const document =
    '{"version":1,"owner_id":' +
    quote(value.owner_id) +
    ',"name":' +
    quote(value.name) +
    ',"intention":' +
    quote(value.intention) +
    (value.language !== "" ? ',"language":' + quote(value.language) : "") +
    ',"picture_kind":' +
    value.picture_kind +
    ',"abstract_picture":' +
    value.abstract_picture +
    (value.picture_kind === 3 ? ',"set_picture":' + value.set_picture : "") +
    ',"appearance_changed":' +
    value.appearance_changed +
    clock("identity_changed", value.identity_changed) +
    clock("profile_changed", value.profile_changed ?? 0) +
    (value.field_times ? ',"field_times":' + JSON.stringify(value.field_times) : "") +
    clock("nodes_changed", value.nodes_changed) +
    clock("language_changed", value.language_changed) +
    clock("theme_changed", value.theme_changed) +
    (value.text_scale !== 100 ? ',"text_scale":' + value.text_scale : "") +
    (value.theme_flags !== 0 ? ',"theme_flags":' + value.theme_flags : "") +
    (value.app_picture_default === true ? ',"app_picture_default":true' : "") +
    ',"host_navigation":' +
    (value.host_navigation ? 1 : 0) +
    ',"profile_sections":' +
    value.profile_sections +
    ',"show_storage":' +
    (value.show_storage ? 1 : 0) +
    ',"picture":' +
    value.picture +
    ',"pictures":' +
    value.pictures +
    (value.picture_unlocks !== 0 ? ',"picture_unlocks":' + value.picture_unlocks : "") +
    ',"theme":' +
    value.theme +
    ',"accent":' +
    value.accent +
    ',"material":' +
    (value.material ? 1 : 0) +
    ',"controls":' +
    value.controls +
    ',"preferred":' +
    value.preferred +
    ',"nodes":[' +
    nodes +
    '],"extensions":[' +
    extensions +
    "]}";
  return readProfile(document) === undefined ? undefined : document;
}
