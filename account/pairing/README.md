# Local device pairing

Unreleased: opt-in pairing of ordinary Mesh accounts using Entity's released
`inbe-link:2` hybrid device-link contract. Source contract:
`legacy/waozixyz/modules/entity/src/pairing.zi` and `pairing_client.zi`.
The `/api/v1/link/{put,get,close}` POST bodies and request/response slots are
unchanged. This entry only emits and accepts version 2; it does not downgrade.
It reuses upstream X25519, liboqs ML-KEM-768, BLAKE2b and XChaCha20-Poly1305.

Import `startPairing` and its types from `account/pairing/api.ts`. Importing the
entry performs no I/O. Supply a store, key provider, seconds clock, revision
guard, exact node origin and an explicit pinned transport such as
`ziran/mesh/local.pinnedLocalTransport`. The guard must become false when the
selected account, device or node changes. Poll while the operation is active.
Non-finite or backward clock readings terminate the exchange; expiry is 590 seconds.
There is no default HTTP transport, discovery, login or sync integration.

For an existing account, show a code; scan it on an empty device. Compare the
six digits on both screens before the sender calls `confirm()`. The receiver
then reaches `received`; its separate explicit `confirm()` imports the account.
For an empty showing device, the sender scanning its code explicitly approves
sending, and the showing receiver explicitly approves import. The released
contract does not provide six-digit comparison for that direction.

Snapshots contain only state, role, code, comparison and error, and are copies.
Received keys remain internal. Import calls `store.select` with `expectedOwner:
""`, `keepProfile:true`, `created:false` and recovery context only. It supplies no
recovery node or sync permission. Hosts must keep sync off and obtain independent
permission for every node. Import refuses an already selected account. A host that selects the account
itself passes `deliver`: the receiver's confirmation then hands it the verified
recovery instead of calling `store.select`, completes when `deliver` returns
true and fails with `refused` otherwise. Entity uses this to continue a password
sign-in exactly as after a key file.

Cancel discards pending received material, cancels outstanding transport work
and closes the relay mailbox. Continue polling a pending close to drain it.
The sender's `completed` means delivery to the mailbox, not receiver approval.
Cancellation cannot retract an account already delivered to another device.
After explicit receiver confirmation starts storage selection, that transaction
must finish; cancellation cannot undo it. Keys held in byte arrays are cleansed;
JavaScript/native binding strings have no guaranteed in-place erasure.

Verification is offline and synthetic:

```
node --test tests/pairing.test.mjs
../../ziran/tools/private-app ../../ziran/ziran run tests/pairing-native.ts
```

The Node suite injects the SDK's installed Noble implementations and an in-memory
mailbox, tests both confirmation directions and decodes the wire with an
independently spelled legacy layout. The native smoke test uses the actual ZX
providers without a transport. No real account, private media or live relay is
used. Entity's package owner must declare `ziran/x25519` and `ziran/oqs` alongside
its existing crypto/bytes/text/mesh dependencies when exporting this entry.
