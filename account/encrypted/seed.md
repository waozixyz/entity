# Master-seed key separation

`seed.ts` ports all four exports of the original Mesh `seed.zi` using
HKDF-SHA-256. Each input key is exactly 32 bytes and each result is 32 bytes;
invalid bytes or labels return `undefined`. Importing it binds no service and
does not select, generate or persist an account or seed.

| Function | Salt | Info |
| --- | --- | --- |
| `deriveEntityMasterKey` | `mesh-master-seed-v1` | `mesh-entity-master-v1` |
| `deriveEntityRecordKeyFromMaster` | `mesh-entity-v2` | `records/` + kind |
| `deriveAppKey` | `mesh-master-seed-v1` | `mesh-app-v1/` + app ID + `/` + purpose |
| `deriveDeviceSeed` | `mesh-master-seed-v1` | `mesh-device-v1/` + device ID |

Labels contain lowercase ASCII letters, digits, hyphens, periods or underscores.
Kinds allow 1–48 characters; app IDs, purposes and device IDs allow 1–64.
The caller supplies the Entity Master Key to the second function. It does not
accept the account master seed in its place. Legacy derivations from an expanded
account private key belong to the separate Entity codec.

The shared `crypto/hkdf.ts` implements RFC 5869 extract and expand with the
existing HMAC-SHA-256, including empty salt/info and output lengths
0–8160. Callers own input/output buffers and their lifetimes. JavaScript strings,
arrays and serialized guest values do not guarantee secure erasure.
