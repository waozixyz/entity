# Changelog

## [Unreleased]

- Align Kryon with the public AVIF static bridge export.

- Share Kryon's hosted browser Escape navigation fix with application consumers.
- Align Kryon with TypeScript profile-host support for application consumers.

- Align the checked toolchain with Kryon’s clipboard lifetime fix.

- Use the corrected Kryon Android exports in the locked profile build.

- Use Ziran 0.10.5 and check Entity profile TSX in the locked native artifact graph.
- Pin Ziran 0.10.2, Kryon and the shared Mesh and Oqs dependencies.
- Migrate the TSX sources to Ziran 0.10.2's complete native record rules.

- Hide picture sets whose owning app has not been used on the device and drop the picker's Locked display.
- Add the Habits picture set: eight icons unlocked by the Habits app's first use.
- Advance the appearance timestamp when choosing a portrait in the shared picker.
- Expose the account's six encrypted Habits collections through its Mesh session.

- Align Entity with Kryon b0636e491's deterministic AVIF pin.

- Return the signed-in profile picture and expose declared avatar assets to
  canvas apps through Entity's shared native provider.

- Share Ziran 52aa4063 and Kryon 5a08a314 with TSX application consumers
  and native hosts through the ordinary locked package graph.
- Pass declared native dependencies to the SDK when packaging Profile bundles
  for Linux and Android.

- Use Kryon's published Android frame readiness, portable audio and asset fixes.

- Pin Ziran f065682d and Kryon 55a24a22 so Profile and native hosts share the final TSX widget graph.

- Use the published Kryon shader pinning fix for native Go rendering.

- Share the published Ziran stream and Kryon tray fixes for native C and Go applications.

- Share the Mesh Client pin that lets Harmony preserve its released signed profile sync protocol.
- Preserve existing profile picture IDs when adding the Werkzeug collection.

- Rework the profile picture picker: Werkzeug's set comes first, Abstract and Classic stay as separate always-unlocked dropdowns, and locked collections are hidden completely.

- Pin Kryon de391af5 with Ziran bbaac5e4 so Profile and native hosts share the final TSX widget graph.

- Add `--emit-main` to the web builder for applications with a TSX process entry.

- Share the published GPU image lifecycle with native and WebGL2 hosts.

- Align the profile screens and native hosts with the published TSX compiler
  and Kryon GPU-resident image lifecycle through one locked widget graph.

- Share the published Mesh Client signed-protocol implementation with Apps while preserving the default account API.

- Align published Ziran ef3f600d and Kryon 04a6d240 with maintained TSX consumers; use the public Frame API in native fixtures.

- Align the checked TSX and native host graph with Ziran f1521147 and
  Kryon 973c7d47, including deterministic hosted-component close handling.
  Mesh Client and Crypto retain their published pins.

- Use published Kryon fd99109 for GPU triangle coverage, aligned TSX
  components, portable theme frames, black Android system insets and
  tiled-atlas filtering within the existing memory budgets.

- Author the compiled canvas host fixture's screen in TSX with native
  document state; the game-shaped fixture keeps its public app-context
  behavior for bare runners, mini mode and unavailable services.

- Send each Telegram Stars approval with the owner and request captured
  before the consent review clears.

- Request host text input for the repeat-password and sign-in account fields.

- Move application composition and event wiring to typed TSX, including the
  profile, account, Dew shop, pictures, modals, social views and shared cards.
  The supported UI entry is `src/entity_ui.tsx`; account state and host actions
  remain native Ziran. Removed native composition entry points require callers
  to use the ordinary TSX exports.
- Emit existing test entry points without compiling them twice; preserve their
  native assertions and interaction checks.
- Use the ordinary `ziran` command for toolchain selection and shared builds;
  remove the local compiler wrapper that could reuse an older pinned compiler.

- Build with published Ziran 84c42c76 and Kryon 628b8846 for checked TSX,
  saved-IR module identities and native guest capability dispatch. Align the
  shared Mesh Client, crypto and OQS package graph. Derive reward migration
  proofs with the public HChaCha20 primitive while preserving the existing
  proof format and key wiping.

- Build browser bundles with the current Ziran WebAssembly execution tier and verify their Wasm lowering before publication.

- Share the Kryon revision that fixes GPU seams in rounded fills.

- Replace profile picture tabs with expandable Profile, Shovey, Jungle, Wurm and Inner Breeze collections in one scroll area. Keep locked collections visible, remember app unlocks locally and sync them with the account.
- Restore the selected app picture when loading the shared local profile.
- Keep the entered username after a failed password sign-in.
- Pin Ziran afc90dd3 for host records shared across dependency aliases.
- Add Jungle animal portraits, unlocked for the account on its first Jungle launch.

- Pin Ziran ba28d7c0 and Kryon 6a41ba74 so applications share the fixed GPU skinning, native entry, web scene compilation and hosted package naming paths.

- Share one profile picture record across every app: the `entity.profile-appearance.v1` record now carries an app-set picture too, so a choice made anywhere shows everywhere and saved choices stay valid.
- Add app-unlocked profile picture sets declared in `src/picture_sets.zi`; installing an app unlocks its set, and the picker, native extraction and `entity.asset` read that one list, so adding a set is a data change.
- `entity.profile` answers `picture` for game HUDs: the account's icon in current numbers, or a set picture's bundle-relative image path.
- Build with Ziran 8133bd41 and Kryon d97c19e8, the Kryon source Breeze, Apps, Entity, Plot, Game2D and CSS share.
- Add a reusable sign-in and registration dialog for account-required hosts.
- Clarify key-file sign-in, show progress, and keep a protected file selected for password retries.
- Pin the web-target ZX toolchain and lock all 46 Entity exports for registry publishing.
- Wait for a confirmed backup status before offering a password backup, avoiding a brief prompt for accounts that already have one.
- Edit the profile picture directly from the avatar and refresh newly synced choices without resetting the rest of the open form.

- Show optional host activity items with their saved names, icons and colors below the Profile summary.
- Add an optional, separate Telegram Stars consent action to the shared Profile authorization review.
- Export the Telegram Mini App launch and Stars checkout client contract, including validation of catalog and invoice replies.
- Build with Ziran 7fbc8152 and Kryon 3627ea8a, the Kryon without raylib, together with Plot, Game2D, CSS and Apps.
- The `native-crypto` artifact's Android and Windows runtimes generate their C with the toolchain's own `zi2c` under the device's target conditions, so an ARMv7 build no longer cross-compiles a code generator against glibc symbols bionic lacks; Android consumers also link liblog, which the runtime's diagnostics use.

- Limit native Profile artifacts to the declared profile pictures, excluding game and leaderboard artwork.

- Use the Mesh client namespace for account sync while preserving existing account keys, records and protocol bytes.

- Build with Ziran v0.5.0 (f9f92b46) and Kryon cc731751, the same pins as the apps that depend on Entity, so they share one Kryon.
- The `native-profile` artifact runs `zi2zx` without the `bundle` verb that one-format Ziran removed, so hosts that request Entity's Profile bundle build it again.
- The runtime that hosts and web pages link carries Ziran's instruction engine, so it opens the profile's ZX bundle; a page built for a test connects Kryon's test driver itself.
- The profile refresh test names its identity constant `account_identity`: Ziran writes a module string constant as a bare C macro, which rewrote DaochiClient's `identity` fields.

- Run the canvas profile host with Kryon's `CanvasAppMainLoop()`, which no longer takes a DOM flag now that Kryon has no DOM backend. Entity builds with Kryon 1be70904 and Ziran 665fbbca.

- `build/entity.zx` is rebuilt when the compiler that `ZIRAN` names changes. A bundle only loads in a runtime of the toolchain that wrote it, and a caller that passed its own toolchain got a stale bundle its page rejected.

- The web build includes Kryon's test driver only when `KRYON_TEST_DRIVER` is set, and the canvas profile host test builds its page that way. Kryon no longer puts the driver in ordinary builds.

- Build achievement notifications with the current Kryon widget imports.

- Remember completed password backups for the same shared desktop account across apps; dismissed reminders remain separate from recovery evidence.

- Every backup, including the .key file, is now protected by a password. A new password needs at least 8 characters, a number and a lowercase letter, and the field says what is still missing.
- If you're signed in without a password-protected backup, the account screen offers to save one, with Not now. Older backup files still open and offer to save a protected copy.
- Choosing your .key file comes first on the sign-in screen: it's your identity, and it signs you in without any server.

- Show one star for each character typed in a shared password field, with no fake prefill or eight-star limit.

- Messages such as a wrong password stay on screen on the website instead of disappearing within a second.

- Every waozi.xyz site with its own key store, such as Breeze and Werk, follows the shared sign-in and sign-out. A site signed in to a different account offers Continue as @name.

- Sign in with a passkey in browsers and Google Play builds where the passkey provider supports PRF. It unlocks a sealed copy of your key that the node can't open. Elsewhere, use your password.
- Sign in with Google to find your account in browsers and Google Play builds, on Waozi's own node only. Your password or passkey still unlocks it.

- In Google Play builds, optionally save encrypted account backups to Google Drive and choose the same backup in another app or phone. Local backup files remain available.

- Continue as @name on a computer where another waozi app is signed in, using one shared account file.
- Continue as @name on Android from another waozi app signed in on this phone. That app asks first and seals the account to a one-time key; only waozi apps with a listed signing certificate can ask.
- Sign in with a username and password when you saved a backup online. The backup is sealed on this device; no one can reset your password.
- Sign out always works, offline and without a backup. It reminds you once to back up unless this device already did.
- Link devices with X25519 and ML-KEM-768 together; the code carries a relay ID and key hash so it stays easy to scan. Older codes keep working.
- Seal new backups with Argon2id in a storage-independent format and ask for a password of at least 8 characters. Older backup files keep opening.
- Restore Shovey Island purchases across devices and confirm the current Dew price before unlocking.

- Sign in like any other app: choose your backup file, then enter its password, and try again without finding the file again.
- Name saved backups after your username, or your public ID when you have none.
- Require a repeated password for every new backup, say plainly that no one can reset it, and go straight to saving one after creating an account. Older backup files still open.
-Add the shared game daily-chest plan.
- Buy Shovey skins and separately counted Dew coin packs.
- Buy three Choano decorations with Dew: Pearl, Flower and Wizard.

- Preserve the surrounding game theme when nested controls finish drawing.

- Embedding apps can keep profile pictures without bundled game imagery; leaderboards use profile pictures when optional game art is absent.

- Filter Android account-key imports to key files and related backup types.
- Own native Profile, runtime and cryptography artifacts through the generic Ziran package API, with explicit platform and edition selection.

- Share owner-bound reward claim polling and validated credited/already-claimed results without replaying uncertain claims.
- Share earned-progress hydration, owner isolation, durable pending saves and service acknowledgement across games.
- Share one owner-bound collection client across games, with bounded replies, typed outcomes and configurable status polling.
- Buy Dew from a shop of packs: Google Play prices with their real savings, or Monero prices with a custom amount and the payment code filled in.
- Show Wurm's current skin artwork in leaderboards and friends, including the new coin and daily reward skins.
- Publish your own level collections as private, for friends or for everyone, and find others' without Inner Breeze.
- Send a chosen profile picture to your node the same way from every app, and keep one chosen before signing in.
- Never send the starting picture of a new account as if you had chosen it.
- Show friends' abstract pictures in every app that hosts Entity.
- Show a profile picture chosen in another app in every app that reads it from your node.
