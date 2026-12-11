# Picture unlocks

Abstract and Classic are always available. An embedded app's own collection
is available while using that app, including as a guest. When a signed-in
account uses an app that passes its ID to `startStandaloneAccounts`, Entity
records that app for the selected account. `profileView` does the same for
its supplied host app. The account keeps its unlocked collections across
restarts and devices. Opening standalone Entity, signing in on a shared
device, and having a collection bundled grant no account unlock by themselves.

The selected account's profile caches unlocked sets in `picture_unlocks`.
Each bit uses the stable order in `sets.ts`. Sync merges them by union.
Existing accounts regain previously synced unlocks through a one-time pull
from the beginning of the node's record history. The released records keep
kind `profile`, schema `entity.picture-unlock.v1`, the ID from `sets.ts`, and
document `{"version":1,"app":"<app>"}`. The record must be authenticated
for the selected account and its ID must match the app.

The first port of synced profile details used the same record ID as Jungle's
released unlock. Entity still reads old details at that ID by schema. It
writes details at ID `00000000000000000000000000000008` and waits for the
node to accept them before writing a pending Jungle unlock at its original ID.
