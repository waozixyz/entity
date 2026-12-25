#include "encryption.h"
#include "zx/heap.h"
#include "json-wire.h"
#include "zx/json.h"
#include "ziran_crypto.h"
#include <stdio.h>
#include <stdlib.h>

static const char entity_collection[] = "private.entity.v1.";
static const char entity_app[] = "entity";
static const char entity_key_id[] = "entity-v1";

enum {
  KIND_MAX = 48,
  HASH_SIZE = 64,
  ID_MAX = 128,
  SCHEMA_MAX = 128,
  CHUNK_LIMIT = 8388608,
  CHUNK_COUNT = 1000000,
  RECORD_TEXT_LIMIT = 262144,
  RECORD_PLAIN_LIMIT = 146432,
  RECORD_NONCE = 24,
  CHUNK_NONCE = 12,
  TAG_SIZE = 16
};

static size_t string_size(ZxValue value) {
  return value.type == ZX_STRING ? value.heap->length : 0;
}

static size_t array_size(ZxValue value) {
  return value.type == ZX_ARRAY ? value.heap->length : 0;
}

static int valid_kind(ZxValue kind) {
  const size_t length = string_size(kind);
  if (!length || length > KIND_MAX) {
    return 0;
  }
  for (size_t i = 0; i < length; i++) {
    unsigned c = kind.heap->text[i];
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-')) {
      return 0;
    }
  }
  return 1;
}

static int valid_index(ZxValue index) {
  return index.type == ZX_NUMBER && index.number >= 0 && index.number < CHUNK_COUNT &&
         floor(index.number) == index.number;
}

static int same_text(ZxValue a, ZxValue b) {
  return a.type == ZX_STRING && b.type == ZX_STRING &&
         a.heap->length == b.heap->length &&
         !memcmp(a.heap->text, b.heap->text, a.heap->length * sizeof *a.heap->text);
}

static ZxValue native_call(ZxRuntime *r, const char *name, const ZxValue *args,
                           size_t n) {
  return zx_call(r, zx_native(r, zx_utf8(r, name)), args, n);
}

static ZxValue hmac(ZxRuntime *r, ZxValue key, ZxValue text) {
  ZxValue args[] = {key, zx_mesh_encode_utf8(r, text)};
  return native_call(r, "crypto.hmacSha256", args, 2);
}

static ZxValue kind_label(ZxRuntime *r, const char *prefix, ZxValue kind, int index) {
  char text[32 + KIND_MAX + 1 + 6 + 1];
  size_t at = strlen(prefix);
  memcpy(text, prefix, at);
  for (size_t i = 0; i < kind.heap->length; i++) {
    text[at++] = (char)kind.heap->text[i];
  }
  text[at] = 0;
  if (index >= 0) {
    snprintf(text + at, sizeof text - at, "/%d", index);
  }
  return zx_utf8(r, text);
}

static ZxValue record_key(ZxRuntime *r, ZxValue key, ZxValue kind) {
  return array_size(key) && valid_kind(kind)
             ? hmac(r, key, kind_label(r, "daochi-entity-v1/records/", kind, -1))
             : zx_void();
}

static ZxValue blob_key(ZxRuntime *r, ZxValue key, ZxValue kind, ZxValue hash) {
  if (!array_size(key) || !valid_kind(kind) || !zx_mesh_lower_hex(hash, HASH_SIZE)) {
    return zx_void();
  }
  ZxValue base = hmac(r, key, kind_label(r, "daochi-entity-v1/blobs/", kind, -1));
  return base.type == ZX_VOID ? base : hmac(r, base, hash);
}

static ZxValue chunk_key(ZxRuntime *r, const ZxValue *a) {
  if (!valid_index(a[3])) {
    return zx_void();
  }
  ZxValue base = blob_key(r, a[0], a[1], a[2]);
  if (base.type == ZX_VOID) {
    return base;
  }
  char label[sizeof "chunk/999999"];
  snprintf(label, sizeof label, "chunk/%d", (int)a[3].number);
  return hmac(r, base, zx_utf8(r, label));
}

static ZxValue crypt_chunk(ZxRuntime *r, const ZxValue *a, int opening) {
  size_t length = array_size(a[4]);
  if (!length || (opening ? length <= TAG_SIZE || length > CHUNK_LIMIT + TAG_SIZE
                          : length > CHUNK_LIMIT)) {
    return zx_void();
  }
  if (!opening && valid_index(a[3]) && a[3].number == 0 && length < CHUNK_LIMIT) {
    ZxValue digest = native_call(r, "crypto.digestSha256", a + 4, 1);
    if (digest.type == ZX_VOID || !same_text(zx_mesh_encode_hex(r, digest), a[2])) {
      return zx_void();
    }
  }
  ZxValue key = chunk_key(r, a);
  if (key.type == ZX_VOID) {
    return key;
  }
  ZxValue zero[CHUNK_NONCE];
  for (size_t i = 0; i < CHUNK_NONCE; i++) {
    zero[i] = zx_number(0);
  }
  ZxValue aad = kind_label(r, "daochi-entity-v1/blob/", a[1], (int)a[3].number);
  ZxValue args[] = {key, zx_array(r, zero, CHUNK_NONCE), a[4],
                    zx_mesh_encode_utf8(r, aad)};
  return native_call(r, opening ? "crypto.openChacha20" : "crypto.sealChacha20", args,
                     4);
}

/* Seals a file that is one chunk on a thread of its own. An index makes the file that
 * chunk of longer content, whose hash only its reader can check. */
static ZxValue seal_file(ZxRuntime *r, const ZxValue *a, ZxValue index) {
  int part = index.type != ZX_VOID;
  ZxValue parts[] = {a[0], a[1], a[2], part ? index : zx_number(0)};
  ZxValue key = a[3].type == ZX_STRING && a[4].type == ZX_STRING ? chunk_key(r, parts)
                                                                 : zx_void();
  if (array_size(key) != 32) {
    return zx_void();
  }
  uint8_t secret[32];
  for (size_t i = 0; i < sizeof secret; i++) {
    secret[i] = (uint8_t)key.heap->items[i].number;
    key.heap->items[i] = zx_number(0);
  }
  char *hash = part ? NULL : zx_to_utf8(r, a[2]);
  ZxValue result = zx_entity_seal_file(
      r, secret, kind_label(r, "daochi-entity-v1/blob/", a[1], (int)parts[3].number),
      hash, a[3], a[4]);
  zx_crypto_clear(secret, sizeof secret);
  free(hash);
  return result;
}

typedef struct {
  ZxValue account, kind, id, schema;
} Metadata;

static Metadata metadata(ZxRuntime *r, ZxValue value, int with_schema) {
  return (Metadata){zx_mesh_field(r, value, "account_id"),
                    zx_mesh_field(r, value, "kind"), zx_mesh_field(r, value, "id"),
                    with_schema ? zx_mesh_field(r, value, "schema") : zx_void()};
}

static int valid_metadata(Metadata item) {
  return zx_mesh_lower_hex(item.account, HASH_SIZE) && valid_kind(item.kind) &&
         zx_entity_record_label(item.id, ID_MAX);
}

static ZxValue record_header(ZxRuntime *r, Metadata item, ZxValue collection) {
  const char *names[] = {"account_id", "app_id", "collection",
                         "id",         "schema", "key_id"};
  ZxValue values[] = {item.account, zx_utf8(r, entity_app),   collection, item.id,
                      item.schema,  zx_utf8(r, entity_key_id)};
  return zx_mesh_object(r, names, values, 6);
}

static ZxValue seal_entity_record(ZxRuntime *r, const ZxValue *a) {
  Metadata item = metadata(r, a[1], 1);
  size_t length = array_size(a[2]);
  if (!valid_metadata(item) || !zx_entity_record_label(item.schema, SCHEMA_MAX) ||
      !length || length > RECORD_PLAIN_LIMIT) {
    return zx_void();
  }
  ZxValue key = record_key(r, a[0], item.kind);
  if (key.type == ZX_VOID) {
    return key;
  }
  ZxValue header =
      record_header(r, item, kind_label(r, entity_collection, item.kind, -1));
  ZxValue envelope = zx_entity_seal_record_v1(r, header, key, a[3], a[2]);
  if (envelope.type == ZX_VOID) {
    return envelope;
  }
  ZxValue encoded = zx_mesh_encode_base64url(r, zx_mesh_encode_utf8(r, envelope));
  return string_size(encoded) <= RECORD_TEXT_LIMIT ? encoded : zx_void();
}

static ZxValue member(ZxRuntime *r, ZxValue members, const char *name) {
  ZxValue args[] = {members, zx_utf8(r, name)};
  return native_call(r, "json.memberText", args, 2);
}

static ZxValue field(ZxRuntime *r, ZxValue members, const char *name) {
  ZxValue raw = member(r, members, name);
  if (raw.type != ZX_STRING) {
    return zx_void();
  }
  ZiranJsonHostResult read = ziran_json_host_read(r, raw);
  return read.error ? zx_void() : read.value;
}

static ZxValue encoded_field(ZxRuntime *r, ZxValue members, const char *name) {
  ZxValue raw = member(r, members, name);
  size_t length = string_size(raw);
  if (length < 2 || raw.heap->text[0] != '"' || raw.heap->text[length - 1] != '"') {
    return zx_void();
  }
  return zx_string(r, raw.heap->text + 1, length - 2);
}

static ZxValue open_entity_record(ZxRuntime *r, const ZxValue *a) {
  Metadata item = metadata(r, a[1], 0);
  size_t length = string_size(a[2]);
  double maximum = a[3].number;
  if (!valid_metadata(item) || length < 2 || length >= 2147483647 ||
      a[2].heap->text[0] != '{' || a[3].type != ZX_NUMBER ||
      !(maximum >= 0 && maximum <= 9007199254740975.0) || floor(maximum) != maximum) {
    return zx_void();
  }
  ZxValue members = native_call(r, "json.objectMembers", a + 2, 1);
  if (members.type == ZX_VOID ||
      !zx_mesh_text_is(field(r, members, "profile"), "daochi-record-v1") ||
      !zx_mesh_text_is(field(r, members, "alg"), "xchacha20poly1305") ||
      !zx_mesh_text_is(field(r, members, "key_id"), entity_key_id)) {
    return zx_void();
  }
  ZxValue raw = member(r, members, "aad");
  if (raw.type == ZX_VOID) {
    return raw;
  }
  ZxValue named = native_call(r, "json.objectMembers", &raw, 1);
  if (named.type == ZX_VOID) {
    return named;
  }
  ZxValue collection = kind_label(r, entity_collection, item.kind, -1);
  item.schema = field(r, named, "schema");
  if (!zx_entity_record_label(item.schema, SCHEMA_MAX) ||
      !same_text(field(r, named, "account_id"), item.account) ||
      !zx_mesh_text_is(field(r, named, "app_id"), entity_app) ||
      !same_text(field(r, named, "collection"), collection) ||
      !same_text(field(r, named, "id"), item.id)) {
    return zx_void();
  }
  ZxValue aad = zx_entity_record_aad(r, record_header(r, item, collection));
  ZxValue iv = encoded_field(r, members, "nonce"),
          body = encoded_field(r, members, "ciphertext");
  if (aad.type == ZX_VOID || iv.type == ZX_VOID || body.type == ZX_VOID) {
    return zx_void();
  }
  ZxValue nonce = zx_mesh_decode_base64url(r, iv, RECORD_NONCE),
          sealed = zx_mesh_decode_base64url(r, body, maximum + TAG_SIZE);
  if (array_size(nonce) != RECORD_NONCE || array_size(sealed) <= TAG_SIZE) {
    return zx_void();
  }
  ZxValue key = record_key(r, a[0], item.kind);
  if (key.type == ZX_VOID) {
    return key;
  }
  ZxValue args[] = {key, nonce, sealed, zx_mesh_encode_utf8(r, aad)};
  ZxValue plaintext = native_call(r, "crypto.openXchacha20", args, 4);
  if (plaintext.type == ZX_VOID) {
    return plaintext;
  }
  const char *names[] = {"schema", "plaintext"};
  ZxValue values[] = {item.schema, plaintext};
  return zx_mesh_object(r, names, values, 2);
}

#define BINDING(name, count, expr)                                                     \
  static ZxValue name(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {        \
    (void)r;                                                                           \
    (void)self;                                                                        \
    return n < count ? zx_void() : (expr);                                             \
  }

BINDING(kind_valid, 1, zx_boolean(valid_kind(a[0])))
BINDING(key_for_record, 2, record_key(r, a[0], a[1]))
BINDING(key_for_blob, 3, blob_key(r, a[0], a[1], a[2]))
BINDING(key_for_chunk, 4, chunk_key(r, a))
BINDING(chunk_seal, 5, crypt_chunk(r, a, 0))
BINDING(chunk_open, 5, crypt_chunk(r, a, 1))
BINDING(chunk_seal_file, 5, seal_file(r, a, n > 5 ? a[5] : zx_void()))
BINDING(record_collection, 1,
        valid_kind(a[0]) ? kind_label(r, entity_collection, a[0], -1) : zx_void())
BINDING(record_nonce_text, 1,
        array_size(a[0]) == RECORD_NONCE ? zx_mesh_encode_base64url(r, a[0])
                                         : zx_void())
BINDING(record_envelope, 1,
        string_size(a[0]) && string_size(a[0]) <= RECORD_TEXT_LIMIT
            ? zx_mesh_decode_base64url(r, a[0], RECORD_TEXT_LIMIT * 3 / 4)
            : zx_void())
BINDING(record_seal, 4, seal_entity_record(r, a))
BINDING(record_open, 4, open_entity_record(r, a))

static ZxValue metadata_valid(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (!n) {
    return zx_boolean(0);
  }
  Metadata item = metadata(r, a[0], 1);
  return zx_boolean(valid_metadata(item) &&
                    zx_entity_record_label(item.schema, SCHEMA_MAX));
}

static ZxValue record_kind(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (!n || a[0].type != ZX_STRING ||
      !zx_mesh_match(a[0].heap->text, a[0].heap->length, entity_collection)) {
    return zx_void();
  }
  const size_t prefix = sizeof entity_collection - 1;
  ZxValue kind = zx_string(r, a[0].heap->text + prefix, a[0].heap->length - prefix);
  return valid_kind(kind) ? kind : zx_void();
}

void zx_entity_register_entity(ZxRuntime *r) {
  zx_register_native(r, "entity.entityKindValid", kind_valid);
  zx_register_native(r, "entity.entityRecordKey", key_for_record);
  zx_register_native(r, "entity.entityBlobKey", key_for_blob);
  zx_register_native(r, "entity.entityChunkKey", key_for_chunk);
  zx_register_native(r, "entity.sealEntityChunk", chunk_seal);
  zx_register_native(r, "entity.openEntityChunk", chunk_open);
  zx_register_native(r, "entity.sealEntityFile", chunk_seal_file);
  zx_register_native(r, "entity.entityRecordMetadataValid", metadata_valid);
  zx_register_native(r, "entity.entityRecordCollection", record_collection);
  zx_register_native(r, "entity.entityRecordKind", record_kind);
  zx_register_native(r, "entity.entityRecordNonceText", record_nonce_text);
  zx_register_native(r, "entity.entityRecordEnvelope", record_envelope);
  zx_register_native(r, "entity.sealEntityRecord", record_seal);
  zx_register_native(r, "entity.openEntityRecord", record_open);
}
