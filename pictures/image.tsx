import type { PictureChoice } from "./choice";
import "./image.css";
import { validPicture } from "./choice";
import { classicPictures } from "./catalog";
import {
  classicAtlas,
  abstractPicture,
  setSheetPicture,
  type SheetPicture
} from "./images";

function crop(sheet: SheetPicture, round: boolean) {
  return {
    image: sheet.image,
    x: sheet.x,
    y: sheet.y,
    width: sheet.width,
    height: sheet.height,
    round
  };
}

export function pictureImage(choice: PictureChoice | undefined) {
  if (choice === undefined || !validPicture(choice)) {
    return undefined;
  }
  if (choice.picture_kind === 1) {
    return crop(abstractPicture(choice.abstract_picture), true);
  }
  if (choice.picture_kind === 3) {
    const sheet = setSheetPicture(choice.set_picture);
    return sheet ? crop(sheet, true) : undefined;
  }
  // Entity renders this Classic selection with its detailed flower artwork.
  if (choice.picture === 9) {
    const sheet = setSheetPicture(11);
    return sheet ? crop(sheet, false) : undefined;
  }
  const cropRect = classicPictures[choice.picture];
  return {
    image: classicAtlas,
    x: cropRect.x,
    y: cropRect.y,
    width: cropRect.width,
    height: cropRect.height,
    round: false
  };
}

export function ProfilePicture(props: {
  choice: () => PictureChoice | undefined;
  size?: number;
  label: () => string;
  avatar?: boolean;
}) {
  return (
    <img
      className="entity-picture-image"
      when={pictureImage(props.choice()) !== undefined}
      src={pictureImage(props.choice())!.image}
      srcX={pictureImage(props.choice())!.x}
      srcY={pictureImage(props.choice())!.y}
      srcWidth={pictureImage(props.choice())!.width}
      srcHeight={pictureImage(props.choice())!.height}
      width={props.size ?? 64}
      height={props.size ?? 64}
      alt={props.label()}
      style={`border-radius:${props.avatar === true || pictureImage(props.choice())!.round ? Math.floor((props.size ?? 64) / 2) : 0}px`}
    />
  );
}
