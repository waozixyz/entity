import { randomId, readData, writeData } from "ziran";
import {
  accountIndex,
  copyPicture,
  withSetPicture,
  type PictureChoice
} from "./choice";
import { pictureSets } from "./sets";

interface SavedDefault {
  app: string;
  owner: string;
  picture: number;
}

const savedDefaults: SavedDefault[] = [];

function includes(choices: number[], picture: number): boolean {
  for (let i = 0; i < choices.length; i++) {
    if (choices[i] === picture) {
      return true;
    }
  }
  return false;
}

function randomIndex(count: number): number {
  const digits = "0123456789abcdef";
  const limit = Math.floor(256 / count) * count;
  while (true) {
    const entropy = randomId();
    for (let i = 0; i < entropy.length; i += 2) {
      const byte =
        digits.indexOf(entropy.charAt(i)) * 16 + digits.indexOf(entropy.charAt(i + 1));
      if (byte < limit) {
        return byte % count;
      }
    }
  }
}

// Keep the app's default separate from the user's shared appearance.
export function appDefaultPicture(
  app: string,
  owner: string,
  current: PictureChoice,
  allowed: number
): PictureChoice | undefined {
  let choices: number[] = [];
  if (app === "entity") {
    for (let i = 0; i < 28; i++) {
      if ((allowed & (1 << i)) !== 0) {
        choices.push(i);
      }
    }
  } else {
    for (let i = 0; i < pictureSets.length; i++) {
      if (pictureSets[i].app === app) {
        choices = pictureSets[i].pictures;
        break;
      }
    }
  }
  if (choices.length === 0) {
    return undefined;
  }

  let saved: SavedDefault | undefined;
  for (let i = 0; i < savedDefaults.length; i++) {
    const entry = savedDefaults[i];
    if (entry.app === app && entry.owner === owner) {
      saved = entry;
      break;
    }
  }
  let picture = saved === undefined ? -1 : saved.picture;
  if (!includes(choices, picture)) {
    const key =
      owner === "" ? "profile-picture-default" : "profile-picture-default-" + owner;
    picture = readData<number>(app, key, -1);
    if (!includes(choices, picture)) {
      // An account shows the same picture on a new device. Without one, it is random.
      picture =
        choices[
          owner === ""
            ? randomIndex(choices.length)
            : accountIndex(owner, choices.length)
        ];
      writeData(app, key, picture);
    }
    if (saved === undefined) {
      savedDefaults.push({ app, owner, picture });
    } else {
      saved.picture = picture;
    }
  }
  if (app !== "entity") {
    return withSetPicture(current, picture);
  }
  const choice = copyPicture(current);
  choice.picture = picture;
  return choice;
}
