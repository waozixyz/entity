import { native } from "ziran";

export const deriveEntityMasterKey: (masterSeed: number[]) => number[] | undefined =
  native("entity.deriveEntityMasterKey");
export const deriveEntityRecordKeyFromMaster: (
  entityMaster: number[],
  kind: string
) => number[] | undefined = native("entity.deriveEntityRecordKeyFromMaster");
export const deriveAppKey: (
  masterSeed: number[],
  appId: string,
  purpose: string
) => number[] | undefined = native("entity.deriveAppKey");
export const deriveDeviceSeed: (
  masterSeed: number[],
  deviceId: string
) => number[] | undefined = native("entity.deriveDeviceSeed");
