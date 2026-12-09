import { parseJson } from "ziran";
import { byteLength } from "../../../modules/text/utf8";
import { objectMembers, memberText } from "../../../modules/json/members";
import { defaultPicture, validPicture } from "./pictures/choice";
import type { PictureChoice } from "./pictures/choice";
import { setImages, abstractCount } from "./pictures/sets";

export interface Appearance extends PictureChoice {
  appearance_changed: number;
}

export const appearanceKind = "profile";
export const appearanceId = "00000000000000000000000000000001";
export const appearanceSchema = "entity.profile-appearance.v1";
export const appearanceGet =
  '{"operation":"get","kind":"profile","id":"00000000000000000000000000000001"}';

export function defaultAppearance(): Appearance {
  return withTime(defaultPicture(), 0);
}

function withTime(choice: PictureChoice, changed: number): Appearance {
  return {
    picture_kind: choice.picture_kind,
    picture: choice.picture,
    abstract_picture: choice.abstract_picture,
    set_picture: choice.set_picture,
    appearance_changed: changed
  };
}

function integer(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === "number" &&
    Math.floor(value) === value &&
    value >= min &&
    value <= max
  );
}

function valid(value: Appearance): boolean {
  return validPicture(value) && integer(value.appearance_changed, 0, 9007199254740991);
}

export function appearanceDiffers(
  previous: PictureChoice,
  next: PictureChoice
): boolean {
  return (
    previous.picture_kind !== next.picture_kind ||
    previous.picture !== next.picture ||
    previous.abstract_picture !== next.abstract_picture ||
    previous.set_picture !== next.set_picture
  );
}

export function stampAppearance(
  previous: Appearance,
  next: PictureChoice,
  now: number,
  explicit = false
): Appearance | undefined {
  if (!valid(previous) || !validPicture(next)) {
    return undefined;
  }
  if (!explicit && !appearanceDiffers(previous, next)) {
    return withTime(next, previous.appearance_changed);
  }
  if (!integer(now, 0, 9007199254740991)) {
    return undefined;
  }
  const changed =
    now > previous.appearance_changed ? now : previous.appearance_changed + 1;
  return integer(changed, 0, 9007199254740991) ? withTime(next, changed) : undefined;
}

export function refreshAppearance(
  current: Appearance,
  incoming: Appearance,
  owner: string,
  incomingOwner: string
): Appearance | undefined {
  if (
    owner !== incomingOwner ||
    !valid(current) ||
    !valid(incoming) ||
    incoming.appearance_changed < current.appearance_changed ||
    (incoming.appearance_changed === current.appearance_changed &&
      current.appearance_changed > 0)
  ) {
    return undefined;
  }
  if (
    !appearanceDiffers(current, incoming) &&
    incoming.appearance_changed === current.appearance_changed
  ) {
    return undefined;
  }
  return withTime(incoming, incoming.appearance_changed);
}

export function readAppearance(
  document: string,
  current: Appearance,
  pictures = 268435455
): Appearance | undefined {
  if (byteLength(document) < 2 || byteLength(document) > 2048) {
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
  const v = {
    version: field("version"),
    picture_kind: field("picture_kind"),
    picture: field("picture"),
    abstract_picture: field("abstract_picture"),
    set_picture: field("set_picture"),
    appearance_changed: field("appearance_changed")
  };
  if (
    v.version !== 1 ||
    !integer(v.picture_kind, 0, 3) ||
    !integer(v.picture, 0, 27) ||
    !integer(v.abstract_picture, 0, abstractCount - 1)
  ) {
    return undefined;
  }
  if (v.picture_kind === 3 && v.set_picture === undefined) {
    return undefined;
  }
  const set = v.set_picture === undefined ? 0 : v.set_picture;
  const changed = v.appearance_changed === undefined ? 0 : v.appearance_changed;
  if (
    !integer(set, 0, setImages.length - 1) ||
    !integer(changed, 0, 9007199254740991)
  ) {
    return undefined;
  }
  const picture = v.picture as number;
  return {
    picture_kind: v.picture_kind === 2 ? 0 : (v.picture_kind as number),
    picture: (pictures & (1 << picture)) !== 0 ? picture : current.picture,
    abstract_picture: v.abstract_picture as number,
    set_picture: set as number,
    appearance_changed: changed as number
  };
}

export function writeAppearance(value: Appearance): string | undefined {
  if (!valid(value)) {
    return undefined;
  }
  return JSON.stringify({
    version: 1,
    picture_kind: value.picture_kind,
    picture: value.picture,
    abstract_picture: value.abstract_picture,
    set_picture: value.set_picture,
    appearance_changed: value.appearance_changed
  });
}

export function appearancePut(value: Appearance): string | undefined {
  const document = writeAppearance(value);
  return document === undefined
    ? undefined
    : '{"operation":"put","kind":"' +
        appearanceKind +
        '","id":"' +
        appearanceId +
        '","schema":"' +
        appearanceSchema +
        '","document":' +
        document +
        "}";
}

export function applyAppearanceReply(
  reply: string,
  current: Appearance,
  pictures = 268435455
): Appearance | undefined {
  const members = objectMembers(reply);
  if (!members || memberText(members, "status") !== '"done"') {
    return undefined;
  }
  const document = memberText(members, "document");
  return document === undefined
    ? undefined
    : readAppearance(document, current, pictures);
}

export function mergeAppearanceReply(
  reply: string,
  current: Appearance,
  shared: boolean,
  pictures = 268435455
): Appearance | undefined {
  const incoming = applyAppearanceReply(reply, current, pictures);
  if (
    !incoming ||
    ((shared || current.appearance_changed > 0) &&
      incoming.appearance_changed <= current.appearance_changed)
  ) {
    return undefined;
  }
  return incoming;
}
