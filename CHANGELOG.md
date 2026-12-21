# Changelog

## Unreleased

- Pin the current Ziran module cohort, including the Lua-free `host 14319703`, Mesh `640f6d30` and `math` for JSON.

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
