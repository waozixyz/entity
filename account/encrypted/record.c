#include "encryption.h"
#include "record_wire.h"
#include "zx/heap.h"
#include "json-wire.h"
#include "zx/json.h"
#include <stdlib.h>

enum {
  RECORD_KEY_BYTES = 32,
  RECORD_NONCE_BYTES = 24,
  RECORD_TAG_BYTES = 16,
  RECORD_LABEL_LIMIT = 128,
  RECORD_PLAIN_MAX = 8388608,
  RECORD_V1_WIRE_MAX = 11186200,
  RECORD_V2_OVERHEAD_MAX = 302,
  RECORD_V2_AAD_LIMIT = 768
};

typedef struct {
  ZxValue account, app, collection, id, key, schema;
} RecordHeader;

static const char record_algorithm[] = "xchacha20poly1305";
static const char record_profile[] = "daochi-record-v1";
static const char record_magic[] = "MRV2";

int zx_entity_record_label(ZxValue name, size_t limit) {
  if (name.type != ZX_STRING || !name.heap->length || name.heap->length > limit) {
    return 0;
  }
  for (size_t i = 0; i < name.heap->length; i++) {
    const unsigned c = name.heap->text[i];
    if (!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
          c == '-' || c == '.' || c == ':' || c == '_')) {
      return 0;
    }
  }
  return 1;
}

static RecordHeader read_header(ZxRuntime *r, ZxValue value) {
  return (RecordHeader){
      zx_mesh_field(r, value, "account_id"), zx_mesh_field(r, value, "app_id"),
      zx_mesh_field(r, value, "collection"), zx_mesh_field(r, value, "id"),
      zx_mesh_field(r, value, "key_id"),     zx_mesh_field(r, value, "schema")};
}

static int valid_identity(RecordHeader header) {
  return zx_mesh_lower_hex(header.account, 64) &&
         zx_entity_record_label(header.app, 64) &&
         zx_entity_record_label(header.collection, RECORD_LABEL_LIMIT) &&
         zx_entity_record_label(header.id, 256);
}

static ZxValue aad_v1(ZxRuntime *r, RecordHeader header) {
  if (!valid_identity(header) ||
      !zx_entity_record_label(header.schema, RECORD_LABEL_LIMIT)) {
    return zx_void();
  }
  const char *keys[] = {"account_id", "app_id", "collection", "id", "schema"};
  ZxValue values[] = {header.account, header.app, header.collection, header.id,
                      header.schema};
  return zx_mesh_object(r, keys, values, 5);
}

static int portable_metadata(RecordHeader h, char text[5][257],
                             ZxMeshRecordMetadata *m) {
  if (!valid_identity(h) || !zx_entity_record_label(h.schema, RECORD_LABEL_LIMIT)) {
    return 0;
  }
  ZxValue fields[] = {h.account, h.app, h.collection, h.id, h.schema};
  for (size_t i = 0; i < 5; i++) {
    for (size_t j = 0; j < fields[i].heap->length; j++) {
      text[i][j] = (char)fields[i].heap->text[j];
    }
    text[i][fields[i].heap->length] = 0;
  }
  *m = (ZxMeshRecordMetadata){text[0], text[1], text[2], text[3], text[4]};
  return 1;
}

ZxValue zx_entity_record_aad(ZxRuntime *r, ZxValue header) {
  char fields[5][257], out[ZX_MESH_RECORD_AAD_CAPACITY];
  ZxMeshRecordMetadata m;
  if (!portable_metadata(read_header(r, header), fields, &m)) {
    return zx_void();
  }
  size_t length = zx_mesh_record_v1_aad(&m, out, sizeof out);
  return length ? zx_utf8_bytes(r, out, length) : zx_void();
}

static ZxValue record_aad(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  return n ? zx_entity_record_aad(r, args[0]) : zx_void();
}

static ZxValue aad_v2(ZxRuntime *r, RecordHeader header) {
  if (!zx_entity_record_label(header.key, RECORD_LABEL_LIMIT) ||
      !zx_entity_record_label(header.schema, RECORD_LABEL_LIMIT)) {
    return zx_void();
  }
  static const char prefix[] = "mesh-record-v2";
  ZxValue parts[] = {header.account, header.app, header.collection,
                     header.id,      header.key, header.schema};
  size_t length = sizeof prefix - 1;
  for (size_t i = 0; i < sizeof parts / sizeof *parts; i++) {
    length += 1 + parts[i].heap->length;
  }
  if (length > RECORD_V2_AAD_LIMIT) {
    return zx_void();
  }
  ZxValue aad = zx_heap_value(r, ZX_ARRAY, length);
  size_t at = 0;
  for (size_t i = 0; i < sizeof prefix - 1; i++) {
    aad.heap->items[at++] = zx_number(prefix[i]);
  }
  for (size_t i = 0; i < sizeof parts / sizeof *parts; i++) {
    aad.heap->items[at++] = zx_number('\n');
    for (size_t j = 0; j < parts[i].heap->length; j++) {
      aad.heap->items[at++] = zx_number(parts[i].heap->text[j]);
    }
  }
  return aad;
}

static ZxValue call(ZxRuntime *r, const char *name, const ZxValue *args, size_t n) {
  return zx_call(r, zx_native(r, zx_utf8(r, name)), args, n);
}

static ZxValue encode_aad_v1(ZxRuntime *r, ZxValue value) {
  ZxValue text = zx_entity_record_aad(r, value);
  return zx_mesh_encode_utf8(r, text);
}

static ZxValue seal(ZxRuntime *r, ZxValue key, ZxValue nonce, ZxValue plaintext,
                    ZxValue aad) {
  ZxValue input[] = {key, nonce, plaintext, aad};
  return call(r, "crypto.sealXchacha20", input, 4);
}

static ZxValue opened(ZxRuntime *r, RecordHeader header, ZxValue key, ZxValue nonce,
                      ZxValue sealed, ZxValue aad) {
  ZxValue input[] = {key, nonce, sealed, aad};
  ZxValue plaintext = call(r, "crypto.openXchacha20", input, 4);
  if (plaintext.type == ZX_VOID) {
    return plaintext;
  }
  const char *keys[] = {"key_id", "schema", "nonce", "plaintext"};
  ZxValue values[] = {header.key, header.schema, nonce, plaintext};
  return zx_mesh_object(r, keys, values, 4);
}

ZxValue zx_entity_seal_record_v1(ZxRuntime *r, ZxValue metadata, ZxValue key,
                                 ZxValue nonce, ZxValue plaintext) {
  if (plaintext.type != ZX_ARRAY || plaintext.heap->length > RECORD_PLAIN_MAX) {
    return zx_void();
  }
  RecordHeader header = read_header(r, metadata);
  ZxValue aad = aad_v1(r, header);
  if (aad.type == ZX_VOID || !zx_entity_record_label(header.key, RECORD_LABEL_LIMIT)) {
    return zx_void();
  }
  ZxValue sealed = seal(r, key, nonce, plaintext, encode_aad_v1(r, aad));
  if (sealed.type == ZX_VOID) {
    return sealed;
  }
  char fields[5][257], key_id[129];
  ZxMeshRecordMetadata m;
  if (!portable_metadata(header, fields, &m)) {
    return zx_void();
  }
  for (size_t i = 0; i < header.key.heap->length; i++) {
    key_id[i] = (char)header.key.heap->text[i];
  }
  key_id[header.key.heap->length] = 0;
  ZxValue held[3] = {sealed, zx_void(), zx_void()};
  ZxRoots roots = {r->roots, held, 3};
  r->roots = &roots;
  held[1] = zx_mesh_encode_base64url(r, sealed);
  held[2] = zx_mesh_encode_base64url(r, nonce);
  size_t sealed_length, nonce_length;
  char *sealed_text = zx_to_utf8_bytes(r, held[1], &sealed_length);
  char *nonce_text = zx_to_utf8_bytes(r, held[2], &nonce_length);
  size_t length =
      zx_mesh_record_v1_encoded(&m, key_id, nonce_text, sealed_text, NULL, 0);
  char *out = length ? malloc(length + 1) : NULL;
  ZxValue result = zx_void();
  if (out && zx_mesh_record_v1_encoded(&m, key_id, nonce_text, sealed_text, out,
                                       length + 1) == length) {
    result = zx_utf8_bytes(r, out, length);
  }
  free(out);
  free(nonce_text);
  free(sealed_text);
  r->roots = roots.parent;
  return result;
}

static ZxValue seal_v1(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  return n < 4 ? zx_void()
               : zx_entity_seal_record_v1(r, args[0], args[1], args[2], args[3]);
}

static int v1_fields(ZxRuntime *r, ZxValue encoded, ZxValue fields[6]) {
  ZxValue members = call(r, "json.objectMembers", &encoded, 1);
  if (members.type != ZX_ARRAY || members.heap->length != 6) {
    return 0;
  }
  const char *names[] = {"aad", "alg", "ciphertext", "key_id", "nonce", "profile"};
  for (size_t i = 0; i < 6; i++) {
    ZxValue member = members.heap->items[i];
    ZxValue name = zx_mesh_field(r, member, "name");
    size_t field = 0;
    while (field < 6 && !zx_mesh_text_is(name, names[field])) {
      field++;
    }
    if (field == 6 || fields[field].type != ZX_VOID) {
      return 0;
    }
    fields[field] = zx_mesh_field(r, member, "text");
  }
  return 1;
}

static int raw_aad_matches(ZxValue raw, ZxValue canonical) {
  return raw.type == ZX_STRING && raw.heap->length == canonical.heap->length &&
         !memcmp(raw.heap->text, canonical.heap->text,
                 raw.heap->length * sizeof(uint16_t));
}

static ZxValue open_v1(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  if (n < 3 || args[2].type != ZX_STRING || args[2].heap->length > RECORD_V1_WIRE_MAX ||
      !zx_mesh_read_bytes(args[1], NULL, RECORD_KEY_BYTES)) {
    return zx_void();
  }
  RecordHeader header = read_header(r, args[0]);
  ZxValue aad = aad_v1(r, header);
  ZxValue fields[6] = {0};
  if (aad.type == ZX_VOID || !v1_fields(r, args[2], fields) ||
      !raw_aad_matches(fields[0], zx_entity_record_aad(r, args[0]))) {
    return zx_void();
  }
  for (size_t i = 1; i < 6; i++) {
    ZiranJsonHostResult read = ziran_json_host_read(r, fields[i]);
    if (read.error) {
      return zx_void();
    }
    fields[i] = read.value;
  }
  header.key = fields[3];
  if (!zx_mesh_text_is(fields[1], record_algorithm) ||
      !zx_mesh_text_is(fields[5], record_profile) ||
      !zx_entity_record_label(header.key, RECORD_LABEL_LIMIT) ||
      fields[4].type != ZX_STRING || fields[2].type != ZX_STRING) {
    return zx_void();
  }
  ZxValue nonce = zx_mesh_decode_base64url(r, fields[4], RECORD_NONCE_BYTES);
  ZxValue sealed =
      zx_mesh_decode_base64url(r, fields[2], RECORD_PLAIN_MAX + RECORD_TAG_BYTES);
  return opened(r, header, args[1], nonce, sealed, encode_aad_v1(r, aad));
}

static ZxValue seal_v2(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  if (n < 4) {
    return zx_void();
  }
  RecordHeader header = read_header(r, args[0]);
  if (!valid_identity(header)) {
    return zx_void();
  }
  ZxValue aad = aad_v2(r, header);
  if (aad.type == ZX_VOID) {
    return aad;
  }
  ZxValue sealed = seal(r, args[1], args[2], args[3], aad);
  if (sealed.type == ZX_VOID ||
      sealed.heap->length > SIZE_MAX - RECORD_V2_OVERHEAD_MAX) {
    return zx_void();
  }
  ZxValue fields[] = {header.key, header.schema};
  size_t length = sizeof record_magic - 1 + RECORD_NONCE_BYTES + 2 +
                  header.key.heap->length + header.schema.heap->length +
                  sealed.heap->length;
  ZxValue wire = zx_heap_value(r, ZX_ARRAY, length);
  size_t at = 0;
  for (size_t i = 0; i < sizeof record_magic - 1; i++) {
    wire.heap->items[at++] = zx_number(record_magic[i]);
  }
  memcpy(wire.heap->items + at, args[2].heap->items,
         RECORD_NONCE_BYTES * sizeof(ZxValue));
  at += RECORD_NONCE_BYTES;
  for (size_t i = 0; i < sizeof fields / sizeof *fields; i++) {
    size_t size = fields[i].heap->length;
    wire.heap->items[at++] = zx_number(size);
    for (size_t j = 0; j < size; j++) {
      wire.heap->items[at++] = zx_number(fields[i].heap->text[j]);
    }
  }
  memcpy(wire.heap->items + at, sealed.heap->items,
         sealed.heap->length * sizeof(ZxValue));
  return zx_mesh_encode_base64url(r, wire);
}

static ZxValue read_label(ZxRuntime *r, const ZxHeap *wire, size_t *at,
                          size_t trailing) {
  size_t count = (size_t)wire->items[(*at)++].number;
  if (!count || count > RECORD_LABEL_LIMIT || count + trailing > wire->length - *at) {
    return zx_void();
  }
  uint16_t units[RECORD_LABEL_LIMIT];
  for (size_t i = 0; i < count; i++) {
    units[i] = (uint16_t)wire->items[(*at)++].number;
  }
  return zx_string(r, units, count);
}

static ZxValue open_v2(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  if (n < 4 || args[2].type != ZX_STRING || args[3].type != ZX_NUMBER ||
      !zx_mesh_read_bytes(args[1], NULL, RECORD_KEY_BYTES)) {
    return zx_void();
  }
  double maximum = args[3].number;
  RecordHeader header = read_header(r, args[0]);
  if (!valid_identity(header) || maximum < 0 || maximum > 9007199254740689.0 ||
      floor(maximum) != maximum) {
    return zx_void();
  }
  ZxValue raw = zx_mesh_decode_base64url(r, args[2], maximum + RECORD_V2_OVERHEAD_MAX);
  if (raw.type != ZX_ARRAY || raw.heap->length < 48) {
    return zx_void();
  }
  size_t at = 0;
  for (; at < sizeof record_magic - 1; at++) {
    if (raw.heap->items[at].number != record_magic[at]) {
      return zx_void();
    }
  }
  ZxValue nonce = zx_array(r, raw.heap->items + at, RECORD_NONCE_BYTES);
  at += RECORD_NONCE_BYTES;
  header.key = read_label(r, raw.heap, &at, 1);
  if (header.key.type == ZX_VOID) {
    return zx_void();
  }
  header.schema = read_label(r, raw.heap, &at, RECORD_TAG_BYTES);
  size_t sealed_size = raw.heap->length - at;
  ZxValue aad = aad_v2(r, header);
  if (aad.type == ZX_VOID || (double)sealed_size > maximum + RECORD_TAG_BYTES) {
    return zx_void();
  }
  ZxValue sealed = zx_array(r, raw.heap->items + at, sealed_size);
  return opened(r, header, args[1], nonce, sealed, aad);
}

void zx_entity_register_record(ZxRuntime *r) {
  zx_register_native(r, "entity.recordAAD", record_aad);
  zx_register_native(r, "entity.sealRecordV1", seal_v1);
  zx_register_native(r, "entity.openRecordV1", open_v1);
  zx_register_native(r, "entity.sealRecordV2", seal_v2);
  zx_register_native(r, "entity.openRecordV2", open_v2);
}
