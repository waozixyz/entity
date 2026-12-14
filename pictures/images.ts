import type { Resource } from "ziran";
import atlas from "./assets/pfp.webp";
import abstractImage from "./assets/abstract.webp";
import shoveyImage from "./assets/shovey.webp";
import jungleImage from "./assets/jungle.webp";
import wurmImage from "./assets/wurm.webp";
import practiceImage from "./assets/practice.webp";
import werkImage from "./assets/werk.webp";
import habitsImage from "./assets/habits.webp";
import { pictureSets } from "./sets";

export const classicAtlas = atlas;

export interface SheetPicture {
  image: Resource;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const pictureCell = 128;

export function abstractPicture(index: number): SheetPicture {
  return {
    image: abstractImage,
    x: pictureCell * index,
    y: 0,
    width: pictureCell,
    height: pictureCell
  };
}

// Only a reachable sheet lookup should pull its artwork into a linked app.
function sheetImage(name: string): Resource | undefined {
  if (name === "werk") {
    return werkImage;
  }
  if (name === "shovey") {
    return shoveyImage;
  }
  if (name === "jungle") {
    return jungleImage;
  }
  if (name === "wurm") {
    return wurmImage;
  }
  if (name === "practice") {
    return practiceImage;
  }
  if (name === "habits") {
    return habitsImage;
  }
  return undefined;
}

export function setSheetPicture(globalIndex: number): SheetPicture | undefined {
  if (Math.floor(globalIndex) !== globalIndex || globalIndex < 0) {
    return undefined;
  }
  for (let s = 0; s < pictureSets.length; s++) {
    const set = pictureSets[s];
    for (let index = 0; index < set.pictures.length; index++) {
      if (set.pictures[index] !== globalIndex) {
        continue;
      }
      const image = sheetImage(set.name),
        cell = set.name === "habits" ? 336 : pictureCell;
      if (image === undefined) {
        return undefined;
      }
      return {
        image,
        x: (index % set.columns) * cell,
        y: Math.floor(index / set.columns) * cell,
        width: cell,
        height: cell
      };
    }
  }
  return undefined;
}
