import { native } from "ziran";

export const validPasswordText: (text: string) => boolean = native(
  "entity.validPasswordText"
);
export const newBackupPassword: (text: string) => boolean = native(
  "entity.newBackupPassword"
);
