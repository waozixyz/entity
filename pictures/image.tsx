import type { PictureChoice } from "./choice";
import "./image.css";
import { copyPicture, validPicture } from "./choice";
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
  // Bindings read independently. Snapshot the scalar fields so in-place
  // choice edits also invalidate the cached crop.
  let previous: PictureChoice | undefined,
    resolved = pictureImage(undefined);
  function current() {
    const choice = props.choice();
    if (choice === undefined) {
      return undefined;
    }
    if (
      previous === undefined ||
      previous.picture_kind !== choice.picture_kind ||
      previous.picture !== choice.picture ||
      previous.abstract_picture !== choice.abstract_picture ||
      previous.set_picture !== choice.set_picture
    ) {
      previous = copyPicture(choice);
      resolved = pictureImage(choice);
    }
    return resolved;
  }
  return (
    <img
      className="entity-picture-image"
      when={current() !== undefined}
      src={current()?.image}
      srcX={current()?.x}
      srcY={current()?.y}
      srcWidth={current()?.width}
      srcHeight={current()?.height}
      width={props.size ?? 64}
      height={props.size ?? 64}
      alt={props.label()}
      style={`border-radius:${props.avatar === true || current()?.round ? Math.floor((props.size ?? 64) / 2) : 0}px`}
    />
  );
}
