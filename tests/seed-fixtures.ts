import { deriveEntityMasterKey, deriveEntityRecordKeyFromMaster, deriveAppKey, deriveDeviceSeed } from "../account/encrypted/seed";
import { encodeHex } from "ziran/bytes/hex";
export function main() {
 const seed = Array.from({length:32}, (_, i) => i);
 if (encodeHex(deriveEntityMasterKey(seed)!) !== "1654f01bdef9cdd2cde6507cb6fd61ad3d8e389bbded540da8f1c83b55ae2bab") throw new Error("released seed bytes");
 if (encodeHex(deriveEntityRecordKeyFromMaster(deriveEntityMasterKey(seed)!, "notes")!) !== "845726395e11ee66b5e084de31d831324349ef39b3729c52c1620182829999d3") throw new Error("released seed bytes");
 if (encodeHex(deriveAppKey(seed, "sdk.notes", "records")!) !== "7cc1c49427153cf87b8a810b1db10989fb1d554218bce972677d339b10fc074a") throw new Error("released seed bytes");
 if (encodeHex(deriveDeviceSeed(seed, "sdk-device")!) !== "2f801af4c6e38b631f75eb6dfceb8191afe1d7fe12b632a94466abfd6e5e70f6") throw new Error("released seed bytes");
 if (deriveEntityMasterKey([]) !== undefined || deriveAppKey(seed, "bad/name", "records") !== undefined) throw new Error("malformed seed input");
}
