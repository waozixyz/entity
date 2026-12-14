import { native } from "ziran";

export const validId: (id: string) => boolean = native("entity.inbeValidId");

export const validCursor: (cursor: string, since: number) => boolean =
  native("entity.inbeValidCursor");
