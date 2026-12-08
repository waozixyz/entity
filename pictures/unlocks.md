# Picture unlocks

Original persistence and sync for the app-unlocked profile picture sets
(`sets.ts`), ported from Entity's `src/native_host.zi` at revision 11a54acb
(`EntityHostLocalPictureSet`, `EntityHostPictureSetOwned`) with the record
formats of `src/entity_records.zi`. `pictureUnlockStore(host)` answers
ProfileScreen's verified `unlocked(app)` predicate; the host supplies every
outside dependency, so creating the store binds no provider and sends no
request.

## Original identities and formats

- Account record: kind `"profile"`, schema `"entity.picture-unlock.v1"`, one
  record per set with its `unlockId` from `sets.ts` (32 lowercase hex digits,
  Jungle's original id kept), document `{"version":1,"app":"<app>"}`.
- Get request `{"operation":"get","kind":"profile","id":"<unlockId>"}`
  answered `{"status":"done","id","schema","updated_at","document":{…}}` or
  `{"status":"missing"}`; put request
  `{"operation":"put","kind":"profile","id":"<unlockId>","schema":"entity.picture-unlock.v1","document":{"version":1,"app":"<app>"}}`
  answered `{"status":"done","id","updated_at"}`. Ownership needs the schema
  and the document's app; the document version is not checked, like the
  original.
- First-use marker: `<data root>/picture-unlocks/<app>`, content exactly the
  app name, written once the owning app is used here or its desktop entry
  (`desktopId`) is installed; the host persist hook runs after.

## Behavior

- A set is unlocked when the device marker or the account record says so;
  bundled art and unknown apps never unlock anything.
- Per set the device state is sticky for the session, and both the marker
  probe and the record refresh retry after 2000 ms.
- The record cache is keyed by account owner and records revision: the
  records service is asked again when either changes. Signed out, the device
  marker alone decides.
- A missing record is put only for a real local unlock; rejected or malformed
  replies change nothing. Nothing here opens a network connection; the
  records transport syncs its own device copy in the background.

## Host contract

`pictureUnlockStore(host)` needs:

- `now()` milliseconds and `revision()`, the device records copy version
  bumped on every applied sync (the original `records_revision`).
- `account()` returning the signed-in owner's public id, or undefined before
  the account is ready.
- `records(request)`, the original `EntityRecordsAnswer` for kind
  `"profile"`: answers at once from this device's copy and syncs in the
  background. It is the only path to the account's records.
- `game()` and `applicationId()`, the original picture app context
  (`arcade` maps to `shovey`, `inbe` to `breeze`).
- `installed(desktopId)`, the original desktop-entry check, false without
  desktop entries.
- `markers` storage and the optional `persist()` hook. `markers.base()` is
  the data root for markers, the original `NativeRoot` with the account
  folder as its fallback; `markers.directory(path)` is the original
  `NativeDirectory` (Kryon `AppPrivateDirectory`): the path must exist as
  this user's private folder, created when the host can, false when it
  cannot be provided; `read` answers undefined for a missing or empty
  file, like `NativeRead`; `write` replaces one file atomically, like
  `NativeWrite`.

Wire `owned` as ProfileScreen's `unlocked` predicate.
