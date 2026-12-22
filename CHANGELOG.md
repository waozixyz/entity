# Changelog

## Unreleased

- Show account, pairing, node, Dew, referral and wallet statuses as dismissible toasts at the top right. Remove those messages and the loading text from page content; hints that belong to one field stay under it.

- Pin the settled SDK cohort: `ui a7e1001` keeps the caret when a rich editor's text changes, `mui 77afd87` carries the shared toast and paints pressed buttons on Linux, and `device-secret 474eb47` builds with the runtime that has no JSON parser.

- Signal successful password sign-in through the portable form submission hook for platform credential saving.

- Read and write native JSON through the `ziran/json` host codec and Mesh's wire writer, now that the runtime JSON parser is gone.
- Align the native provider and React/MUI dependency graph with the settled SDK cohort, preserving standalone-only camera support.

- Keep Appearance and picture dialogs open in the standalone app.
- Offer the device PIN again after a restart once the device keystore answers.

- Align JSON's native host-codec integration with HTTP and Mesh in both the standalone app and reusable package.

- Verify two native profile devices against an isolated Mesh node, including offline conflicts, first-pull readiness and restart persistence.

- Pin the current Ziran module cohort, including the Lua-free `host 14319703`, Mesh `640f6d30` and `math` for JSON.

- Manage the account with a server password. One form creates an account or
  connects the identity already on the device. Sign-in on another device checks
  the password, then asks for the account's own key file, and 2FA still applies.
  A password alone never opens data or starts sync. The password can be changed
  with the current one. Only servers that offer `account-password-v1` show these
  paths.
- Export the private key directly through the save picker, and import every
  released key format from account entry, sign-in and settings after confirming
  its public ID.
- Add an optional device PIN backed by the Android Keystore or the Linux Secret
  Service. Five wrong PINs require the key file again, and a forgotten PIN is
  replaced with the key file.
- Add a device with local pairing. A signed-in device shows a code and six
  digits; the new device scans it with the camera or pastes it at sign-in or
  account entry, compares the digits and imports the account. During a password
  sign-in only the verified account is accepted, then the grant login continues
  as with a key file.
- Signing out stops sync, keeps the key on this device and ends this device's
  server session.
- Remove creating, uploading, checking, removing and restoring server backup
  copies from the app. Existing copies stay on the node.

- Accept Shovey Island grants signed in Mesh's current pack-grant domain, and report the node that issued each grant so Shovey downloads Island from it.

- Add frozen collection declarations with node grammar validation and fixed encrypted record conformance vectors.

- Move Entity record encryption and seed derivation into the Entity package, preserving existing wire bytes.

- Align the reusable package with Mesh's explicit portable Daochi request wire
  and the MUI dependency cohort that agrees with its shared text, time and UI pins.

- Align exact dependency pins and the lockfile with Photos local transports and the shared React, UI, MUI and Icons graph.

- Move encrypted account backups, online backup requests and password rules into Entity. Existing v3 files and login proofs keep the same format.

- Share authenticated Lumi chat and voice requests through the connected account server, with cancellation when the account or node changes.

- Focus the README on profiles, appearance and account management; preserve
  build and integration details in linked documentation.
- Add optional Walt Pay checkout with exact BTC quotes, explicit Telegram account linking and owner-signed purchase intents.
- Save each payment attempt before sending it, recover the same order after interruption and show credit only after a verified issuer receipt.
- Keep the payment connector and its translations in a separate capability-selected package entry so excluded distributions omit them.
- Pin the reviewed Mesh authorization source and keep the remaining standalone dependencies at their existing locked revisions.
