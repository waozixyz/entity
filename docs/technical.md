# Entity: usage and development

[Back to Entity](../README.md)

## Lumi requests

`askLumi(messages)` and `transcribeVoice(audio)` use the connected account node
and its existing session. Signed-out users get a separate device-local guest identity on their first request to the default node. It never selects a profile or enables sync. `canUseLumi()` reports whether that connection is
ready. Requests expose cancellable `poll()` results and discard responses after
an owner, node or client change. Chat posts to `/api/v1/chat/completions`; voice
posts to `/api/v1/lumi/transcribe`. Both share the same request controller.

## Profile and appearance

Entity is a separate application, ported from
[`11a54acb`](https://git.waozi.xyz/waozi/entity/commit/11a54acb9fd80cb3de0db680bc85d0199e8edafd).
Entity is an independent Waozi application. It owns
its profile screen and account state. Habits and Jungle embed the same C
profile screen and its account controller through `waozi/entity/profile`.

The shared profile has a full-width toolbar with the localized title, an optional
back arrow and the nodes button. On wide screens a centered two-column layout
places the avatar and account identity beside the settings. At 720 pixels and
below the identity moves above the form. The picture chooser fits its available
collections and uses larger previews on desktop. Escape dismisses the current
dialog. The username opens the account QR code. Save appears when the name changes.
Appearance and app actions follow the language selector. Guests can create an account or sign
in, while signed-in users can back up their account or sign out.

Hosts that use `profileTheme()` from `waozi/entity/profile` share a single
Material theme controller with the profile. Bind `className()` and `style()`
to the app root and call `frame(time)` in its frame handler. Read the resolved
mode and motion settings from `result.value` for artwork. Hosts that supply
fixed colors keep their own styling and omit the Appearance control.

Profile → Appearance offers system, light and dark modes, device colors or
15 accents, text size, high contrast and reduced motion. Reset theme clears
the overrides. Device contrast and motion protections remain active. These
preferences stay on this device, separately for each app and account. The
signed-out profile has its own settings. The fourth `startStandaloneAccounts`
argument identifies the host when it differs from the picture app ID.
Use `appearanceOptions` on `ProfileScreen` to add host layout settings and
`onAppearanceReset` to restore their defaults. A host can pass a theme
customizer to `profileTheme` to style all embedded views consistently. Pass
`customAccent` to let the palette clear the host color when a swatch is chosen.

Hosts can pass optional `actions` TSX to `ProfileScreen` or `AccountSection`.
`ProfileAction` supplies the shared settings-row appearance and consumes one
button activation. The host supplies translated text, icons, visibility, and
navigation; Entity contains no host-specific behavior:

```tsx
import {
  accountOwner,
  ProfileAction,
  ProfileScreen
} from "waozi/entity/profile";

<ProfileScreen
  active={() => screen.value === "profile"}
  locale={locale}
  pictureApp="my-app"
  actions={
    <ProfileAction
      id="my-app-history"
      label={historyLabel}
      icon={<HistoryIcon />}
      when={currentScopeReady}
      onActivate={() => openHistory(accountOwner.value)}
    />
  }
/>;
```

Use a stable, unique `id`. `label`, optional `detail`, `when`, and `disabled`
are reactive callbacks; activation rechecks visibility and disabled state.
Actions are hidden while the account controller is pending. Read the current
account in the host callback and invalidate host navigation on account changes
with `observeAccounts`, just as for the host's other account-scoped screens.
The slot also accepts ordinary TSX when the host needs different content.

## Development and integration

Run `ziran install` in the Entity directory after cloning. Use `ziran update`
there to refresh `ziran.lock` and the project's `modules/` directory. Run the
following commands from the Ziran checkout.

```sh
(
  cd ../../waozi/entity || exit 1
  for module in mesh mui ui; do
    ../../ziran/ziran/ziran link "ziran/$module" "../../ziran/ziran/modules/$module" || exit 1
  done
)
make -C ../../waozi/entity typecheck
./ziran run ../../waozi/entity/app.tsx
./ziran build ../../waozi/entity/app.tsx --target native -o ../../waozi/entity/build/entity
sh tools/native-env tools/install-app ../../waozi/entity
tools/open-app entity
```

`app.tsx` starts the standalone app with the C profile layout in
`screens/profile.c`. `entity.tsx` reexports the standalone entry. The desktop
installation exposes `entity.profile` version 1 while the app is running.
Apps can query the selected portrait and open the profile through
`profile/client.ts`. Other apps show the profile in their own window with
`waozi/entity/hosted`: `profileView` takes the host app's id, its language code and its
colors and returns the profile element, which a TSX app places and a love game
shows with `love/ui`. A host that uploads data counted against the account's
storage allowance, such as Diary and the apps that include it, passes
`storage: true`; only then does the Dew page show storage use and plans. A host
that calls `temporaryAccounts(true)` at start gets a temporary local account
while no account is selected. Its records sync, but Entity shows it signed out
and keeps Dew, the shop, the leaderboard, completions, publications, referrals
and picture unlocks signed out. `records({"operation":"status"})` reports
`temporary` and, after a sign-in replaced a temporary account on this device,
`join` with that account's ID until the host answers
`{"operation":"joined","account":"<id>"}`. Create account keeps the temporary
account's keys. Other hosts never get one, and `signedInAccount` and Entity's
screens treat one made by another app as signed out.

A host that calls `allowGuestDew(true)` offers Dew without an account, as Breeze
does on Google Play. Entity makes a temporary account that holds only Dew.
`accountOwner`, `accountSession` and `observeAccounts` of `waozi/entity/profile`
keep reporting no account, so the host's records stay on the device.
`dewAccount` is the account whose Dew is shown. The guest contacts its node only
after `openGuestDew()`, which the Dew page calls by itself. A host that spends
Dew takes the owner and node from `guestDewScope()` and the signed session from
`guestDewSession()`. `carryGuestDew(owner)` runs before a purchase: from then on
a sign-in to another account keeps the guest's key on the device, and signing
out selects that guest again. The two balances are never merged.

The desktop screen and Habits use the same profile
documents, account state and picture catalog. Entity and Habits share the same
language registry and 109 complete app catalogs.
The target inventory has 194 languages and variants; the remaining 85 catalogs
are unfinished.
New catalogs are machine translated; native-speaker review is pending. Standalone Entity and Habits can create a local
ML-DSA-44 account, edit its profile and sign out. Creating a local account
leaves network authentication to the services that need it. Embedding hosts opt into account controls with
`connectAccounts`; importing the screen alone does not select private keys.
The controlled screen imports Ziran's optional Material CSS module so its form
controls and primary Save action share the same theme when embedded in Habits
or run independently.

`gameCoins("new")` allocates a local history ID. Shovey saves it before submitting
`gameCoins` with a JSON string containing `owner` and up to 100 `events`.
Poll with the same batch until `done`. Only a signed-in account can send its
own history. The node records balance changes for inspection and never awards
coins from this log.

`profile/model.ts` reads and writes the original version-1 public profile format,
including node origins, extension declarations, host capabilities and appearance
preferences. It contains no keys. `profile/store.ts` accepts host-scoped document
storage, rereads before changing a picture, preserves other profile fields and
updates UI state only after a successful write. Corrupt documents are reported
and are not overwritten. The default native document is
`$XDG_DATA_HOME/ziran/entity/entity.json`; owner profiles use
`entity.<public-id>.json` in the same directory. Each store captures its owner
and rejects mismatched profile documents. This does not migrate an original
Entity store or provide cross-process compare-and-swap.
Node-origin validation lives in the `ziran/mesh/origin` package entry so
profile editing and account transport use the same origin contract.

`account/store.ts` accepts removable private documents, an explicit key
provider and an optional device vault. It validates the original
`account-key-v1` format, prepares the target profile before writing the
selected `account.key`, and rejects stale account actions. Copying a guest
profile requires the displayed choice. Corrupt data and IO failures remain
explicit; account changes are not multi-document transactions. The store keeps
the private `self_context` in the same key document; selecting the same account
retains it unless the caller supplies a replacement. Switching to another
identity and signing out keep the previous key in the inactive slot
(`account/retained.ts`, `account-retained.json`) with all owner data. With a
device vault every entry there is sealed under the device key.

`account/server.ts` is the account controller; `account/server-view.tsx` and
`account/section.tsx` show it. It uses the Mesh password credential
(`ziran/mesh/password`) only on nodes that list `account-password-v1`.

- **Create or connect.** One form takes the server, a username and a password.
  An identity already on the device keeps its key, alias, profile and records,
  and its alias is shown read-only. A new identity is saved with its salt and
  operation ID in `account-enrollment.json` before the first network write, so
  a retry after a dropped response or a username collision reuses it. The key
  is selected only after the node confirms.
- **Sign in and add a device.** The password check returns a five-minute,
  single-use grant bound to the origin, account and installation. The grant
  selects nothing and starts no sync. Entity then uses the selected or retained
  key for that account, or asks for its key file, accepting only a file with the
  verified public ID. The signed login carries the grant and any 2FA code. The
  key is selected afterwards, and the first sync pulls before publishing.
- **Chosen nodes only.** The node of a sign-up or sign-in is written together with
  the account, so no other node learns its ID. An account that is new on the device
  does not take over the preset node; a known account keeps its nodes.
- **Key file in a browser.** Without a file picker (Firefox, Safari) the key file is
  an ordinary download (`account/key-download.c`). The browser does not say whether
  it arrived, so the person is asked; only their Yes ends the reminder.
- **Import and shared sign-in.** The key page names the node and asks nothing before
  it is confirmed. `account/shared-browser.ts` tells account.waozi.xyz only about
  accounts whose preferred node is api.waozi.xyz. What the hub holds signs in by
  itself only when its profile names that node; otherwise the same page offers it.
  Signing out clears the key and the public profile from the hub. A key of an account
  on another node, handed over by an older version, is withdrawn at the start without
  signing the account out.
- **Pair a device.** A signed-in, unlocked device offers "Add a device": it shows
  the `account/pairing` code as a QR code and as read-only text to copy, relayed only
  through its preferred node. The new device chooses "Pair with another device"
  on the need-key screen or at account entry, then scans the code where the app
  has a camera, or pastes it. Embedding hosts get no camera, only paste. Both
  screens show the same six digits; the sender confirms, then the receiver. While
  the code shows, a press beside the window doesn't close it; once the digits show,
  Escape, Back and the X ask before they end the pairing. A set
  PIN is asked again before the account leaves the device. The received key
  continues like a key file: during a password sign-in only the verified account
  is accepted and the grant login follows; at account entry it is selected with
  the preferred node. During a sign-in the code must name that sign-in's node.
  At account entry it may name any node: one this device doesn't use yet is shown
  first and contacted only after a second Continue. `account/pairing/bound.ts` limits
  the relay transport to that origin.
- **Pair without a node.** `account/pairing/lan.ts` pairs two devices directly on one
  local network, with the same digits and confirmations. A host offers it with
  `offerDirectPairing`; the account it brings stays on the device until the person
  allows a node. See [local device pairing](../account/pairing/README.md).
- **Key import and export.** Export opens the native save picker directly
  with the released unencrypted `account-key-v1` recovery document. Import reads
  every format `account/key-file.ts` knows: plain `account-key-v1` and
  `ksync-account-key-v1`, the JSON `exported_key` form, PBKDF2
  `ksync-account-key-v2` and `mesh-account-key-v3`, and Argon2id
  `waozi-account-backup-v3`. It asks for a file password only for encrypted
  files and shows the public ID before switching.
- **Change password.** Takes the current and new password, a fresh signature
  and 2FA. The node clears outstanding grants and signs out other devices. The
  key, alias, records and PIN stay.
- **Sign out.** Clears the sync session at once, keeps the key in the inactive
  slot and revokes this device's Mesh session when the node answers. Offline,
  it reports that the session could not be ended on the server.

The device PIN (`account/pin.ts`) is off by default. `account/device-key.ts`
gets a 32-byte device key from `ziran/device-secret`: the Linux Secret Service
or an Android Keystore-wrapped file. Entity asks for it only once the account
settings, a PIN or a sign-out need it. Without the key there is no PIN. Setting a
PIN seals `account.key` under the device key; the PIN check is sealed the same
way. The PIN only unlocks the key in the current process and never derives or
wraps it. A locked selection keeps its owner, but nothing can sign or sync until
the PIN is entered. Export asks for the PIN again. The PIN stays with its
identity across sign-out, so returning with the retained key asks for it.
Five wrong PINs remove the sealed key and its retained copy. Profiles and
records stay, and the device needs the key file again. A forgotten PIN is
replaced by importing the key file, which turns the PIN off.

Entity no longer creates, uploads, checks or removes server copies. "Restore online
backup" still opens one that an older version stored, with its username and password,
and then continues like a key file. `account/encrypted/backup*` read these v3 copies.

`account.test.ts` runs these flows offline against a simulated node with real
ML-DSA-44 keys and Argon2id: its header shows the commands.

`pictures/choice.ts` keeps the original public profile numbers, older node
numbers, the starting choice that follows from the account number, and
pending-choice adoption rules. Without an account the starting picture is random.
`pictures/sets.ts` declares the six original app collections, all 48 original persisted
image indices and seven appended Practice choices, desktop identities and account
unlock record IDs. Existing Breeze unlock records still open the Practice sheet.
Rendering a saved choice does not require the collection to remain unlocked.

`pictures/image.tsx` exports `ProfilePicture`, including 28 Classic choices,
16 abstract pictures, and 55 collection pictures. Each collection and the
abstract selection are bundled as a WebP sprite sheet with a crop manifest
(`<sheet>.json`) in the same
format as the Classic atlas. Rounded portraits use the optional image host;
they do not require Cairo. Practice uses a four-column, two-row sheet with eight
individually padded tai chi, yoga and meditation portraits. Picture 11 now shows
tai chi embrace tree; the remaining choices retain indices 48–54. Other saved
collection IDs are unchanged.
The Classic sheet and its crop manifest belong here, separately from UI icons.
Classic and Abstract use 128-pixel cells. The 28 Classic subjects retain public
IDs 41–65 and 124–126. Abstract's original eight
cells retain their pixels and indices; eight new sculptures are appended.
The preserved PNG masters live in `pictures/assets/source/`. Run
`python3 ../../waozi/entity/tools/package-pictures.py` from the Ziran root to
reproduce both atlases with Pillow. Classic subjects keep their aspect ratio,
fit inside circular portraits, and use transparent gutters rather than cutting
through subjects that cross the master's nominal row boundaries.

`pictures/host.ts` decodes the released `entity.profile` picture reply into a
`PictureChoice`: the original public icon domain and all 48 original collection
asset paths retain their identities. Unknown or unavailable replies return no
choice. `ProfilePicture` accepts that absence and renders no image, so embedded
apps can use the same bundled atlases without substituting a local profile.

`pictures/picker.tsx` shows an illustrated gallery with Abstract, Classic and
the available app collections. Each collection opens in the same scroll area.
The host supplies its own `pictureApp` ID to `ProfileScreen` and passes that
ID as the second argument to `startStandaloneAccounts` so use is recorded
while the app runs. Entity handles the account and collection checks.

`appearance.ts` implements the original `entity.profile-appearance.v1` get/put
protocol, validation, disabled-Classic selection handling, monotonic timestamps,
owner isolation and local/shared tie rules. It does not write documents or start
network activity. Hosts supply account-scoped storage and authenticated record
transport. Reading original appearance documents retains their persisted fields;
unknown or malformed selections are rejected without changing the caller's state.

Entity keeps used-app picture sets in account-scoped profile storage and syncs
them using the released encrypted records. See [picture unlocks](../pictures/unlocks.md).

Still required for the complete port: the remaining profile/account screens and
preferences, account switching, durable records and
the original extension flows.
The picture and appearance modules alone do not establish account or app parity.

## Inner Breeze account sync

`profile/inbe_sync.c` runs the released Inbe v6 exchange for an app-owned store behind
the typed `inbe-sync.ts`. Its caller supplies the active-account guard, identity
storage, collection predicate and change callback. The app advances it on its
own frames and stops it on account changes. `inbe.c` implements the v6 request,
cursor and encrypted record layout behind the typed `inbe-cursor.ts`,
`inbe-record.ts` and `inbe-wire.ts`. Each store owns its outbox, staged pages,
durable commits and collection-specific document rules.

## Collection registry

Import `defineCollections` from `waozi/entity/collections` and declare
`{ app, version, kinds: [{ name, schema, keyId, doc }] }`. The returned frozen
array and entries preserve declaration order and include `collection` as
`private.<app>.v<n>.<name>`. Invalid node hierarchy names and duplicates throw
at declaration time. Input objects are copied before freezing.

`entityCollections` declares profile, game-progress, levels, photos and albums.
Profile also carries appearance and picture-unlock documents; its primary
schema is `entity.profile.v1`. Game-progress also carries `entity.game-best.v1`,
the fewest moves per level and map version of a game. Versions that do not know
that schema skip its record, and it has its own ID, so they never replace it.
These are descriptive declarations: existing
record APIs still encode, validate, seal and open records. The registry makes
no migrations or wire changes. Habits keeps its existing seven collection,
group and schema positions. Fixed synthetic-key vectors exercise the released
`daochi-record-v1` envelope; they do not change Habits' existing Inbe v6 codec.
