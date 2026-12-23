// Declaration metadata only; record APIs remain the wire authority.
export interface CollectionKind {
  name: string;
  schema: string;
  keyId: string;
  doc: string;
}
export interface Collection extends CollectionKind {
  collection: string;
}
function segment(value: string): boolean {
  if (value.length < 1 || value.length > 64) return false;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_:-";
  for (let i = 0; i < value.length; i++) {
    if (alphabet.indexOf(value[i]) < 0) return false;
  }
  return true;
}
function versionSegment(value: string): boolean {
  if (value.length < 2 || value.length > 5 || value[0] !== "v" ||
      "123456789".indexOf(value[1]) < 0) return false;
  for (let i = 2; i < value.length; i++) {
    if ("0123456789".indexOf(value[i]) < 0) return false;
  }
  return true;
}
// Port of wire.ValidEncryptedHierarchyCollection and wire.TrimSpace.
// Go's whitespace includes NEL and excludes JavaScript's BOM whitespace.
export function validEncryptedHierarchyCollection(collection: string): boolean {
  const whitespace = " \t\n\r\v\f\u0085\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000";
  let start = 0, end = collection.length;
  while (start < end && whitespace.indexOf(collection[start]) >= 0) start++;
  while (end > start && whitespace.indexOf(collection[end - 1]) >= 0) end--;
  const parts = collection.slice(start, end).split(".");
  if (parts[0] === "account") {
    return parts.length === 3 && versionSegment(parts[1]) && segment(parts[2]);
  }
  if (parts[0] !== "private" && parts[0] !== "shared" &&
      parts[0] !== "friends" && parts[0] !== "public") return false;
  if (parts.length < 4 || !segment(parts[1]) || !versionSegment(parts[2])) return false;
  for (let i = 3; i < parts.length; i++) {
    if (!segment(parts[i])) return false;
  }
  return true;
}
export function defineCollections(options: {
  app: string;
  version: number;
  kinds: readonly CollectionKind[];
}): readonly Readonly<Collection>[] {
  if (!segment(options.app) || !versionSegment("v" + options.version)) {
    throw new Error("Invalid collection app or version");
  }
  const result: Readonly<Collection>[] = [];
  for (let i = 0; i < options.kinds.length; i++) {
    const kind = options.kinds[i];
    const collection = "private." + options.app + ".v" + options.version + "." + kind.name;
    if (!validEncryptedHierarchyCollection(collection)) {
      throw new Error("Invalid collection: " + collection);
    }
    for (let j = 0; j < result.length; j++) {
      if (result[j].collection === collection) throw new Error("Duplicate collection: " + collection);
    }
    result.push(Object.freeze({
      name: kind.name, schema: kind.schema, keyId: kind.keyId, doc: kind.doc, collection
    }));
  }
  return Object.freeze(result);
}
// Profile also carries appearance and picture-unlock schemas, game-progress the best
// moves (see sync.ts).
export const entityCollections = defineCollections({
  app: "entity",
  version: 1,
  kinds: [
    { name: "profile", schema: "entity.profile.v1", keyId: "entity-v1", doc: "Account details, appearance and picture unlocks." },
    { name: "game-progress", schema: "entity.game-progress.v1", keyId: "entity-v1", doc: "Account progress per game." },
    { name: "levels", schema: "entity.levels.v1", keyId: "entity-v1", doc: "Shared level collections and editor drafts." },
    { name: "photos", schema: "entity.photo.v1", keyId: "entity-v1", doc: "Shared photos keyed by original content hash." },
    { name: "albums", schema: "entity.album.v1", keyId: "entity-v1", doc: "Shared ordered photo albums." }
  ]
});
