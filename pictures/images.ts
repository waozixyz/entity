import type { Resource } from "ziran";
import atlas from "./assets/pfp.webp";
import abstractImage from "./assets/abstract.webp";
import shoveyImage from "./assets/shovey.webp";
import jungleImage from "./assets/jungle.webp";
import wurmImage from "./assets/wurm.webp";
import breezeImage from "./assets/breeze.webp";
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

interface SetSheet {
  name: string;
  image: Resource;
  cell: number;
}

const setSheets: SetSheet[] = [
  { name: "werk", image: werkImage, cell: pictureCell },
  { name: "shovey", image: shoveyImage, cell: pictureCell },
  { name: "jungle", image: jungleImage, cell: pictureCell },
  { name: "wurm", image: wurmImage, cell: pictureCell },
  { name: "breeze", image: breezeImage, cell: pictureCell },
  { name: "habits", image: habitsImage, cell: 336 }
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
        const columns = set.columns,
          cell = setSheets[i].cell;
        return {
          image: setSheets[i].image,
          x: (index % columns) * cell,
          y: Math.floor(index / columns) * cell,
          width: cell,
          height: cell
        };
      }
    }
    return undefined;
  }
  return undefined;
}
