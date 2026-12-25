# Entity v1 records and content chunks

`entity.c` implements the original Mesh `entity.zi` exports with the released
`daochi-entity-v1` contexts and `entity-v1` record key ID. `entity.ts` provides
the typed bindings and imports no host provider. The caller supplies the legacy account private-key bytes; these HMAC
keys differ from the master-seed HKDF keys in `seed.ts`.

`entityRecordKey`, `entityBlobKey` and `entityChunkKey` return fresh 32-byte keys.
Kinds allow 1–48 lowercase ASCII letters, digits or hyphens. Content hashes are
64 lowercase hexadecimal characters. Chunk indices are integers 0–999999.
Record metadata also requires the original 64-character account ID, 1–128
character ID and schema, with ASCII letters, digits, hyphens, periods, colons
or underscores in the latter fields.

Content chunks use the original IETF ChaCha20-Poly1305 format: ciphertext followed
by a 16-byte tag, a zero 12-byte nonce, the content-derived chunk key and AAD
`daochi-entity-v1/blob/<kind>/<index>`. Plaintext contains 1–8388608 bytes. The
caller must supply the hash of the entire content and verify it after joining
all opened chunks. As in the original, sealing a short first chunk verifies its
hash immediately. A full first chunk or subsequent chunk requires the caller's
whole-content hash; the codec cannot verify that hash from one chunk.

`sealEntityFile` seals a file of one chunk into another file on a thread of its own,
so a picture never passes through the program. It answers with a poll, then the
sealed bytes' SHA-256 and size. With a last argument, the file is the chunk with that
index of longer content; only the caller can then check the content's whole hash.

`sealEntityRecord` returns the exact unpadded Base64url encoding of the released
v1 JSON envelope. Records use app `entity`, collection `private.entity.v1.<kind>`,
the caller's fresh 24-byte nonce, XChaCha20-Poly1305, and canonical metadata AAD.
Plaintext allows 1–146432 bytes and the returned sync text at most 262144
characters. `entityRecordNonceText` encodes that nonce for the sync transaction.
`entityRecordEnvelope` decodes sync text to bytes; decode UTF-8 before passing the
envelope to `openEntityRecord`.

Opening takes authoritative account, kind and ID. Its supplied schema is ignored;
the returned schema comes from the authenticated envelope. The explicit
`maximumPlaintext` corresponds to the caller's output capacity minus the 16-byte
tag that the original decodes in that buffer. As in the original JSON scanner,
opening uses the first duplicate field, permits extra fields and metadata
reordering, and reconstructs canonical AAD before authentication. Escaped
Base64 text and leading envelope whitespace are rejected. No plaintext is
returned before the tag authenticates.

Invalid input or authentication returns `undefined`. Returned arrays belong to
the caller. JavaScript arrays and guest values do not guarantee constant-time
execution or secure erasure. Storage, chunk addressing, merge rules, randomness,
account selection and network requests remain caller responsibilities.
