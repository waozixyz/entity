import { encodeUtf8 } from "../../../../modules/text/utf8";
import { setImages, abstractCount } from "./sets";

export interface PictureChoice {
  picture_kind: number;
  picture: number;
  abstract_picture: number;
  set_picture: number;
}

export function defaultPicture(): PictureChoice {
  return { picture_kind: 0, picture: 0, abstract_picture: 0, set_picture: 0 };
}

export function copyPicture(choice: PictureChoice): PictureChoice {
  return {
    picture_kind: choice.picture_kind,
    picture: choice.picture,
    abstract_picture: choice.abstract_picture,
    set_picture: choice.set_picture
  };
}

function integer(value: number, min: number, max: number): boolean {
  return Math.floor(value) === value && value >= min && value <= max;
}

export function validPicture(choice: PictureChoice): boolean {
  return (
    (choice.picture_kind === 0 ||
      choice.picture_kind === 1 ||
      choice.picture_kind === 3) &&
    integer(choice.picture, 0, 27) &&
    integer(choice.abstract_picture, 0, abstractCount - 1) &&
    integer(choice.set_picture, 0, setImages.length - 1)
  );
}

export function classicFromPublicIcon(icon: number): number {
  if (Math.floor(icon) !== icon) {
    return -1;
  }
  if (icon >= 41 && icon <= 65) {
    return icon - 41;
  }
  if (icon >= 124 && icon <= 126) {
    return icon - 124 + 25;
  }
  const legacy = [-1, 1, 2, 5, 12, 13, 14, 21, 22, 23, 24, 24];
  return icon >= 0 && icon < legacy.length ? legacy[icon] : -1;
}

export function abstractFromPublicIcon(icon: number): number {
  return integer(icon, 127, 127 + abstractCount - 1) ? icon - 127 : -1;
}

export function publicIcon(choice: PictureChoice): number {
  if (!validPicture(choice) || choice.picture_kind === 3) {
    return 0;
  }
  if (choice.picture_kind === 1) {
    return 127 + choice.abstract_picture;
  }
  return choice.picture < 25 ? 41 + choice.picture : 124 + choice.picture - 25;
}

export function publicIconChosen(icon: number): boolean {
  return integer(icon, 41, 65) || integer(icon, 124, 127 + abstractCount - 1);
}

export function withPublicIcon(choice: PictureChoice, icon: number): PictureChoice {
  const abstract = abstractFromPublicIcon(icon),
    classic = classicFromPublicIcon(icon);
  const result = copyPicture(choice);
  if (abstract >= 0) {
    result.picture_kind = 1;
    result.abstract_picture = abstract;
  } else if (classic >= 0) {
    result.picture_kind = 0;
    result.picture = classic;
  }
  return result;
}

export function withSetPicture(choice: PictureChoice, index: number): PictureChoice {
  const result = copyPicture(choice);
  if (integer(index, 0, setImages.length - 1)) {
    result.picture_kind = 3;
    result.set_picture = index;
  }
  return result;
}

export function pictureFromNode(icon: number): number {
  if (!integer(icon, 0, 1000)) {
    return 0;
  }
  if (abstractFromPublicIcon(icon) >= 0) {
    return icon;
  }
  const picture = classicFromPublicIcon(icon);
  const choice = defaultPicture();
  choice.picture = picture;
  return picture >= 0 ? publicIcon(choice) : 0;
}

export function adoptNodePicture(
  node: number,
  current: number,
  pending: boolean
): number {
  return pending || node === current || !publicIconChosen(node) ? 0 : node;
}

export function friendIcon(icon: number, id: string): number {
  const current = pictureFromNode(icon);
  if (current !== 0) {
    return current;
  }
  const bytes = encodeUtf8(id);
  let abstract = 0;
  for (let i = 0; i < bytes.length; i++) {
    abstract = (abstract + bytes[i]) % abstractCount;
  }
  return 127 + abstract;
}

export function initialPicture(owner: string, allowed: number): number {
  const bytes = encodeUtf8(owner);
  let count = 0;
  for (let i = 0; i < 28; i++) {
    if ((allowed & (1 << i)) !== 0) {
      count++;
    }
  }
  if (count === 0 || bytes.length !== 64) {
    return 0;
  }
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    const value = hash ^ bytes[i];
    // Exact 32-bit FNV-1a multiplication without floating-point rounding.
    hash =
      (value +
        (value << 1) +
        (value << 4) +
        (value << 7) +
        (value << 8) +
        (value << 24)) >>>
      0;
  }
  let choice = hash % count;
  for (let i = 0; i < 28; i++) {
    if ((allowed & (1 << i)) !== 0) {
      if (choice === 0) {
        return i;
      }
      choice--;
    }
  }
  return 0;
}
