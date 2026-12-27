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

## Directly on a local network

`waozi/entity/lan-pairing` (`lan.ts`) pairs two devices on one Wi-Fi or Ethernet
network without a node. The device that shows the code keeps the mailbox in its
own memory (`mailbox.ts`) and listens with `ziran/server`; the other one connects
with `ziran/websocket`. The app hands in both modules, so an app without LAN
pairing ships neither:

```ts
import * as server from "ziran/server/server";
import * as socket from "ziran/websocket/websocket";
import { startLanPairing } from "waozi/entity/lan-pairing";

const pairing = startLanPairing(
  { mode: "show", store, keys, now, current },
  { server, socket },
);
```

Call `poll()` every 100-250 ms until `state` is final and `open` is false. The
showing device answers only there. `dispose()` closes everything at once.

The code, the sealed account and the put/get/close messages are those of
`inbe-link:2`, with these differences:

- The address in the code is a private IPv4 address and a port. `startPairing`
  refuses such a code, and `startLanPairing` refuses the code of a node.
- Both directions show six digits on both devices. When the empty device shows
  the code, its digits come from its own keys in the code and the sender's key,
  through the same hash, and appear with `received`.
- The sealed account names no node, and the import sets `localOnly`: the account
  does not sync until the person allows a node. With `deliver`, the host has to do
  that itself.
- A receiver that has an account selected is refused, also with `deliver`, and so
  is a device whose PIN was not entered.
- `completed` of a sender that shows the code means that the other device
  collected the account. Until then it can still be withdrawn.

The listener takes connections only from its own subnet and closes with the
pairing: after the end, after 590 seconds, or when the account, the clock or the
network changes. It closes only while `poll()` is called. A connection has to
send the ID of the code within 10 seconds, the first one that does is the only
one served, and requests from web pages are refused.

The connection itself is not encrypted. Others on the network can see that two
devices pair, and the ID of the link, but neither the account nor its number.
The digits protect against a device that changes messages on the way, as long as
it has not seen the code: with a photo of the code it could look for keys that
give the same digits. So the code belongs on the screen only while pairing.

## Verification

All tests are synthetic and offline:

```
node --test tests/pairing.test.mjs tests/lan-pairing.test.mjs
../../ziran/ziran/tools/private-app ../../ziran/ziran/ziran run tests/pairing-native.ts
make check-lan-pairing
```

`check-lan-pairing` pairs two processes with real storage, keys and sockets in
two private network namespaces, and reads what went over the cable between them.

The Node suite injects the SDK's installed Noble implementations and an in-memory
mailbox, tests both confirmation directions and decodes the wire with an
independently spelled legacy layout. The native smoke test uses the actual ZX
providers without a transport. No real account, private media or live relay is
used. Entity's package owner must declare `ziran/x25519` and `ziran/oqs` alongside
its existing crypto/bytes/text/mesh dependencies when exporting this entry.
