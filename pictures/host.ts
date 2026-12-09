import {
  abstractFromPublicIcon,
  classicFromPublicIcon,
  defaultPicture,
  withPublicIcon,
  withSetPicture,
  type PictureChoice
} from "./choice";
import { abstractCount, setImages } from "./sets";

// The released entity.profile service returns public icon numbers or one of
// its original collection asset paths. Unknown replies leave the image empty.
export function pictureFromHost(value: string | undefined): PictureChoice | undefined {
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  let icon = 0;
  let numeric = value.length <= 18;
  for (let i = 0; numeric && i < value.length; i++) {
    const digit = value.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) {
      numeric = false;
    } else {
      icon = icon * 10 + digit;
      if (icon >= 127 + abstractCount) {
        numeric = false;
      }
    }
  }
  if (
    numeric &&
    icon > 0 &&
    (classicFromPublicIcon(icon) >= 0 || abstractFromPublicIcon(icon) >= 0)
  ) {
    return withPublicIcon(defaultPicture(), icon);
  }
  for (let i = 0; i < 48; i++) {
    const name = setImages[i];
    const slash = name.indexOf("/");
    const path =
      i === 11
        ? "assets/entity/flowers.webp"
        : "assets/entity/" +
          (slash < 0 ? name : name.slice(0, slash) + "-" + name.slice(slash + 1)) +
          ".png";
    if (value === path) {
      return withSetPicture(defaultPicture(), i);
    }
  }
  return undefined;
}
