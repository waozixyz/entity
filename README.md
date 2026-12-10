# Entity

Entity is a separate application, ported from
[`11a54acb`](https://git.waozi.xyz/waozi/entity/commit/11a54acb9fd80cb3de0db680bc85d0199e8edafd).
Tao pins this independent Entity repository as a Git submodule. Entity owns
its profile screen and account state. Habits and Jungle embed the same C
profile screen and its account controller through `waozi/entity/profile`.

The profile screen has one generic layout for every host. A top bar holds a
back arrow when the host supplies `onBack`, and a nodes button that opens node
configuration in a modal dialog. Below it come the profile picture, which opens
a modal picture chooser when tapped, the name field with a Save button that
appears once the name changes, and the account actions (Create account and
Restore account for a guest; backup and sign-out for an account). The picture
is drawn as a round avatar, and the chooser closes when a picture is chosen.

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
  unlocked={unlocked}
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

Run `ziran install` in the Entity directory after cloning. Use `ziran update`
there to refresh `ziran.lock` and the project's `modules/` directory. Run the
following commands from the Ziran checkout.

```sh
npm run check:entity
./ziran run apps/waozi/entity/app.tsx
./ziran build apps/waozi/entity/app.tsx --target native -o build/entity
tools/install-app apps/waozi/entity
tools/open-app entity
```

`app.tsx` starts the standalone app with the C profile layout in
`screens/profile.c`. `entity.tsx` reexports the standalone entry. The desktop
installation exposes `entity.profile` version 1 while the app is running.
Apps can query the selected portrait and open the profile through
`profile/client.ts`. Other apps show the profile in their own window with
`waozi/entity/hosted`: `profileView` takes the host app's id, its language code and its
colors and returns the profile element, which a TSX app places and a love game
shows with `love/ui`. The desktop screen and Habits use the same profile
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

`account/store.ts` accepts removable private documents and an explicit key
provider. It validates the original `account-key-v1` format, prepares the target
profile before writing the selected `account.key`, and rejects stale account
actions. Copying a guest profile requires the displayed choice. Sign-out removes
the selected key while retaining guest and owner profiles. Corrupt data and IO
failures remain explicit; account changes are not multi-document transactions.
The store supports validated restoration and keeps the current private
`self_context` in the same key document. Selecting the same account retains that
context unless the caller supplies a replacement; restoring a recovery document
uses its authenticated context. Invalid context is rejected before profile or
key writes. `account/backup.ts` prepares encrypted exports and restores with the
shared asynchronous backup operation. It captures the starting account, checks a
caller-supplied scope guard while polling and before delivery/selection, exposes
encrypted export text and the recovered public identity, and requires an
explicit commit after decryption. Failed writes retain the prepared restoration
for retry; completed commits are idempotent. Callers invalidate the guard on any
account/store lifecycle change, including switching away and back to the same
owner. Export preparation and file saving are separate actions so the browser's
save picker can run from a fresh user gesture. `account/recovery-state.ts` and
`account/recovery-view.tsx` provide the cancellable password, file selection,
backup saving and confirmed restoration dialogs. Password fields clear when
preparation starts or the dialog closes. Switching account/store scope cancels
in-flight work; leaving the profile screen also cancels its dialog. New backups
require the original password policy; existing backups accept their original
password. `account/key-file.ts` opens every key backup Entity and Inbe
have written: plain `account-key-v1` and `ksync-account-key-v1` text, its JSON
`exported_key` form, PBKDF2 `ksync-account-key-v2` and `mesh-account-key-v3`
files, and Argon2id `waozi-account-backup-v3` backups. Plain files restore
without a password. One sign-in dialog takes a username and password for an
online backup and imports a key file in place. File and account write failures stay visible and support retry.
Opening these controls preserves unsaved profile edits. Embedded hosts opt in
with `connectRecovery`; the standalone composition supplies the optional
Argon2id, signing, text-file and Mesh transport providers. The online backup
actions use the profile's preferred node and display its origin. Saving signs
in using the installation's shared client ID and sends the sealed backup and
password verifier. Restoring accepts a username or public ID, derives the proof
locally and checks the restored key's identity before asking the user to select
it. The node stores the backup for that account, and the device retains the
password only while starting local derivation. A successful backup from the
sign-out dialog returns to the explicit sign-out confirmation.

`account/backup-management.ts` requests signed backup status for the selected
account and preferred node. It refreshes while the backup dialog is open and
shows the last confirmed state. Removal requires confirmation for that node.
The dialog checks status again before offering removal after an ambiguous
response. Closing the dialog or changing account or node invalidates pending
work and clears the dialog’s in-memory bearer. Encrypted local files use the
same independent account recovery controls.

When Mesh requires a second factor for a backup login, Entity accepts a
six-digit authenticator code or a Mesh recovery code. A rejected code clears
the entry and leaves the same action available for an explicit retry. Switching
the selected account or node discards the pending challenge and code.

`pictures/choice.ts` keeps the original public profile numbers, older node
numbers, deterministic initial choices, and pending-choice adoption rules.
`pictures/sets.ts` declares the six original app collections, all 48 original persisted
image indices and seven appended Breeze choices, desktop identities and account unlock record IDs. Rendering a
saved choice does not require the collection to remain unlocked.

`pictures/image.tsx` exports `ProfilePicture`, including 28 Classic choices,
16 abstract pictures, and 55 collection pictures. Each collection and the
abstract selection are bundled as a WebP sprite sheet with a crop manifest
(`<sheet>.json`) in the same
format as the Classic atlas. Rounded portraits use the optional image host;
they do not require Cairo. Breeze uses a four-column, two-row sheet with eight
individually padded tai chi, yoga and meditation portraits. Picture 11 now shows
tai chi embrace tree; the remaining choices retain indices 48–54. Other saved
collection IDs are unchanged.
The Classic sheet and its crop manifest belong here, separately from UI icons.
Classic and Abstract use 128-pixel cells. The 28 Classic subjects retain public
IDs 41–65 and 124–126. Abstract's original eight
cells retain their pixels and indices; eight new sculptures are appended.
The preserved PNG masters live in `pictures/assets/source/`. Run
`python3 apps/waozi/entity/tools/package-pictures.py` from the Ziran root to
reproduce both atlases with Pillow. Classic subjects keep their aspect ratio,
fit inside circular portraits, and use transparent gutters rather than cutting
through subjects that cross the master's nominal row boundaries.

`pictures/host.ts` decodes the released `entity.profile` picture reply into a
`PictureChoice`: the original public icon domain and all 48 original collection
asset paths retain their identities. Unknown or unavailable replies return no
choice. `ProfilePicture` accepts that absence and renders no image, so embedded
apps can use the same bundled atlases without substituting a local profile.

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

`pictures/unlocks.ts` ports the original first-use markers and account unlock
records behind explicit host callbacks; see [picture unlocks](pictures/unlocks.md).
Its account/revision cache and 2-second refresh window preserve the original
behavior. The standalone app still needs the real installed-app, marker storage
and account records providers before these unlocks can be enabled.

Still required for the complete port: the remaining profile/account screens and
preferences, account switching, durable records and
the original extension flows.
The picture and appearance modules alone do not establish account or app parity.
