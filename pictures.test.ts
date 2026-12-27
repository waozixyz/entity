// The picture of someone who hasn't chosen one. Run:
//   ../../ziran/ziran/tools/private-app ../../ziran/ziran/ziran run pictures.test.ts
import { print } from "ziran";
import { encodeHex } from "ziran/bytes/hex";
import { digestSha256 } from "ziran/crypto/sha256";
import { encodeUtf8 } from "ziran/text/utf8";
import { accountIndex, defaultPicture } from "./pictures/choice";
import { appDefaultPicture } from "./pictures/defaults";
import { pictureSets } from "./pictures/sets";

const all = (1 << 28) - 1;

function check(ok: boolean, what: string) {
  if (!ok) {
    throw new Error(what);
  }
}

export function main(): void {
  const seen: number[] = [];
  for (let i = 0; i < 60; i++) {
    const owner = encodeHex(digestSha256(encodeUtf8("account " + i)) as number[]);
    const index = accountIndex(owner, 28);
    const shown = appDefaultPicture("entity", owner, defaultPicture(), all);
    check(shown !== undefined && shown.picture === index, "Entity follows the account");
    if (seen.indexOf(index) < 0) {
      seen.push(index);
    }
    for (const set of pictureSets) {
      const other = appDefaultPicture(set.app, owner, defaultPicture(), all);
      check(
        other !== undefined &&
          other.set_picture === set.pictures[accountIndex(owner, set.pictures.length)],
        set.app + " follows the account"
      );
    }
  }
  check(seen.length > 15, "accounts differ: " + seen.length);
  // Fixed, so that a later version shows the same picture as this one.
  check(accountIndex("ab".repeat(32), 28) === 25, "the choice stays the same");
  const guest = appDefaultPicture("entity", "", defaultPicture(), all);
  const again = appDefaultPicture("entity", "", defaultPicture(), all);
  check(
    guest !== undefined && guest.picture === again!.picture,
    "a guest keeps theirs"
  );
  print("PASS starting pictures");
}
