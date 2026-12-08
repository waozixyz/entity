import type { Resource } from "ziran";
import atlas from "./assets/pfp.png";
import abstractImage from "./assets/abstract.png";
import shoveyImage from "./assets/shovey.png";
import jungleImage from "./assets/jungle.png";
import wurmImage from "./assets/wurm.png";
import breezeImage from "./assets/breeze.png";
import werkImage from "./assets/werk.png";
import habitsImage from "./assets/habits.png";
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

interface SetSheet {
  name: string;
  image: Resource;
}

const setSheets: SetSheet[] = [
  { name: "werk", image: werkImage },
  { name: "shovey", image: shoveyImage },
  { name: "jungle", image: jungleImage },
  { name: "wurm", image: wurmImage },
  { name: "breeze", image: breezeImage },
  { name: "habits", image: habitsImage }
];

export function setSheetPicture(globalIndex: number): SheetPicture | undefined {
  if (Math.floor(globalIndex) !== globalIndex || globalIndex < 0) {
    return undefined;
  }
  for (let s = 0; s < pictureSets.length; s++) {
    const set = pictureSets[s];
    let index = -1;
    for (let p = 0; p < set.pictures.length; p++) {
      if (set.pictures[p] === globalIndex) {
        index = p;
      }
    }
    if (index < 0) {
      continue;
    }
    for (let i = 0; i < setSheets.length; i++) {
      if (setSheets[i].name === set.name) {
        const columns = set.columns;
        return {
          image: setSheets[i].image,
          x: (index % columns) * pictureCell,
          y: Math.floor(index / columns) * pictureCell,
          width: pictureCell,
          height: pictureCell
        };
      }
    }
    return undefined;
  }
  return undefined;
}
