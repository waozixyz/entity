import { parseJson } from "ziran";
import { requestInstalledContract } from "../../../../modules/app/installed";
import { validPicture, type PictureChoice } from "../pictures/choice";
import { pictureImage } from "../pictures/image";

const entity = { id: "entity", api: 1 };
const contract = "entity.profile";

export function entityPicture(app: string) {
  const reply = requestInstalledContract(entity, contract, 1, "picture:" + app);
  if (reply === undefined) {
    return undefined;
  }
  const parsed = parseJson(reply);
  if (!parsed.ok || parsed.value === null || typeof parsed.value !== "object") {
    return undefined;
  }
  const picture = parsed.value as PictureChoice;
  return validPicture(picture) ? pictureImage(picture) : undefined;
}

export function openEntityProfile(app: string): boolean {
  return (
    requestInstalledContract(entity, contract, 1, "open:" + app, true) ===
    '{"status":"ok"}'
  );
}
