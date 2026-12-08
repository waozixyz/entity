# Entity

Entity is a separate application, ported from
[`11a54acb`](https://git.waozi.xyz/waozi/entity/commit/11a54acb9fd80cb3de0db680bc85d0199e8edafd).
The full Entity port is in progress. This folder is an independent Git repository
with the original Entity history, not a Ziran submodule. Entity does not import
Habits and remains outside Ziran's execution core. Habits imports Entity's
controlled profile screen and navigation interface.

Run from the Ziran checkout:

```sh
npm run check:entity
./ziran run apps/entity/app.tsx
./ziran build apps/entity/app.tsx --target native -o build/entity
```

`app.tsx` starts the standalone app and can be previewed directly in the editor.
`entity.tsx` reexports that entry. `screens/profile.tsx` is the same screen Habits
uses. Its host supplies navigation, language and verified app unlocks. All ten Habits
languages are available. The UI currently edits the local profile's name,
intention and picture; it does not sign into an account.
The controlled screen imports Ziran's optional Material CSS module so its form
controls and primary Save action share the same theme when embedded in Habits
or run independently.

`profile/model.ts` reads and writes the original version-1 public profile format,
including node origins, extension declarations, host capabilities and appearance
preferences. It contains no keys. `profile/store.ts` accepts host-scoped document
storage, rereads before changing a picture, preserves other profile fields and
updates UI state only after a successful write. Corrupt documents are reported
and are not overwritten. The default native document is
`$XDG_DATA_HOME/ziran/entity/entity.json`; this does not migrate an original Entity
store or provide account isolation or cross-process compare-and-swap.
Node-origin validation lives in Ziran's optional `modules/mesh/origin.ts` so
profile editing and account transport use the same origin contract. Moving that
validator does not enable sign-in or network activity in the profile screen.

`pictures/choice.ts` keeps the original public profile numbers, older node
numbers, deterministic initial choices, and pending-choice adoption rules.
`pictures/sets.ts` declares the six original app collections, all 48 persisted
image indices, desktop identities and account unlock record IDs. Rendering a
saved choice does not require the collection to remain unlocked.

`pictures/image.tsx` exports `ProfilePicture`, including the original detailed
flower image, 28 Classic choices, eight abstract pictures, and 48 collection
pictures. Every collection and the abstract selection are bundled as a single
cell-128 PNG sprite sheet with a crop manifest (`<sheet>.json`) in the same
format as the Classic atlas. Rounded portraits use the optional image host;
they do not require Cairo. The Classic sheet and its crop manifest belong
here, separately from UI icons.

`pictures/picker.tsx` exports a controlled `PicturePicker`. Callers provide its
current choice, change action, translated Classic/Abstract labels, column count
and app-unlock predicate. Bundled assets alone grant no unlock. Collections
expand independently in the original order. This component does not discover
installed apps or persist or synchronize unlocks.

`appearance.ts` implements the original `entity.profile-appearance.v1` get/put
protocol, validation, disabled-Classic selection handling, monotonic timestamps,
owner isolation and local/shared tie rules. It does not write documents or start
network activity. Hosts supply account-scoped storage and authenticated record
transport. Reading original appearance documents retains their persisted fields;
unknown or malformed selections are rejected without changing the caller's state.

Still required for the complete port: the remaining profile/account screens and preferences,
native key storage, account creation/recovery and switching, authenticated Mesh
transport, picture-unlock storage/sync, records and the original extension flows.
The picture and appearance modules alone do not establish account or app parity.
