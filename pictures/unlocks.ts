import { parseJson } from "ziran";
import { isObject } from "ziran/json/json";
import { pictureSets } from "./sets";

export const pictureUnlockSchema = "entity.picture-unlock.v1";
export const pictureUnlockMask = (1 << pictureSets.length) - 1;

export function pictureAppId(app: string): string {
  return app === "arcade" ? "shovey" : app === "inbe" ? "breeze" : app;
}

export function pictureUnlockBit(app: string): number {
  const id = pictureAppId(app);
  for (let index = 0; index < pictureSets.length; index++) {
    if (pictureSets[index].app === id) {
      return 1 << index;
    }
  }
  return 0;
}

export function pictureUnlockDocument(app: string): string {
  return JSON.stringify({ version: 1, app });
}

export function pictureUnlockSet(id: string): number {
  for (let index = 0; index < pictureSets.length; index++) {
    if (pictureSets[index].unlockId === id) {
      return index;
    }
  }
  return -1;
}

export function readPictureUnlock(id: string, document: string): number {
  const parsed = parseJson(document);
  if (!parsed.ok || !isObject(parsed.value)) {
    return 0;
  }
  const set = pictureUnlockSet(id);
  return set >= 0 && pictureSets[set].app === parsed.value.app ? 1 << set : 0;
}
