#include "inbe.h"
#include "ziran_crypto.h"
#include "zx/heap.h"
#include "json-wire.h"
#include "zx/json.h"
#include <stdlib.h>

static const char record_key_id[] = "breathing-main-1";
static const char key_context[] = "breathing-private-record-key-v1";
static const double safe_maximum = 9007199254740991.0;
static const double stamp_maximum = 253402300799999.0;

enum { PLAIN_MAXIMUM = 131056, CIPHER_HEX_MAXIMUM = 262144, UPLOAD_RECORDS = 16, PAGE_RECORDS = 128 };

static ZxValue member(ZxRuntime *r, ZxValue object, const char *name) {
  return zx_get(r, object, zx_utf8(r, name));
}

static void put(ZxRuntime *r, ZxValue object, const char *name, ZxValue value) {
  zx_set(r, object, zx_utf8(r, name), value);
}

static int same(ZxRuntime *r, ZxValue a, ZxValue b) {
  return zx_truth(zx_binary(r, 6, a, b));
}

static int text_is(ZxValue value, const char *text) {
  return zx_mesh_text_is(value, text);
}

static int integer(ZxValue value) {
  return value.type == ZX_NUMBER && floor(value.number) == value.number &&
         value.number >= 0 && value.number <= safe_maximum;
}

static const ZxHeap *string_argument(ZxValue value, const char *function) {
  if (value.type != ZX_STRING) {
    zx_error("%s requires a string", function);
  }
  return value.heap;
}

static int valid_id(ZxValue id) {
  if (id.type != ZX_STRING || !id.heap->length || id.heap->length > 160) {
    return 0;
  }
  for (size_t i = 0; i < id.heap->length; i++) {
    uint16_t c = id.heap->text[i];
    if (!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
          c == '.' || c == '_' || c == ':' || c == '-')) {
      return 0;
    }
  }
  return 1;
}

/* The JSON value of text, or nothing when it is malformed. */
static ZxValue parse(ZxRuntime *r, ZxValue text) {
  ZiranJsonHostResult read = ziran_json_host_read(r, text);
  return read.error ? zx_void() : read.value;
}

static ZxValue parsed_object(ZxRuntime *r, ZxValue value) {
  (void)r;
  return value.type == ZX_OBJECT ? value : zx_void();
}

static int valid_cursor(ZxRuntime *r, ZxValue cursor, ZxValue since) {
  if (cursor.type == ZX_STRING && !cursor.heap->length) {
    return 1;
  }
  if (zx_mesh_byte_length(cursor) > 511) {
    return 0;
  }
  ZxValue value = parsed_object(r, parse(r, cursor));
  if (value.type == ZX_VOID) {
    return 0;
  }
  ZxValue version = member(r, value, "version");
  if (!integer(version) || !(version.number > 0) ||
      !zx_truth(zx_binary(r, 11, version, since))) {
    return 0;
  }
  ZxValue collection = member(r, value, "collection"), id = member(r, value, "id");
  return collection.type == ZX_STRING && collection.heap->length <= 64 &&
         valid_id(collection) && id.type == ZX_STRING && valid_id(id);
}

static int byte_array(ZxValue value, const char *function) {
  if (value.type != ZX_ARRAY) {
    zx_error("%s requires an array", function);
  }
  return zx_mesh_read_bytes(value, NULL, value.heap->length);
}

static uint8_t *copy_bytes(ZxValue value) {
  size_t size = value.heap->length;
  uint8_t *bytes = malloc(size ? size : 1);
  if (!bytes) {
    zx_error("out of memory");
  }
  for (size_t i = 0; i < size; i++) {
    bytes[i] = (uint8_t)value.heap->items[i].number;
  }
  return bytes;
}

static ZxValue byte_values(ZxRuntime *r, const uint8_t *bytes, size_t size) {
  ZxValue array = zx_heap_value(r, ZX_ARRAY, size);
  for (size_t i = 0; i < size; i++) {
    array.heap->items[i] = zx_number(bytes[i]);
  }
  return array;
}

static ZxValue hex_text(ZxRuntime *r, const uint8_t *bytes, size_t size) {
  char *text = malloc(2 * size + 1);
  if (!text) {
    zx_error("out of memory");
  }
  zx_hex_encode(bytes, text, size);
  ZxValue value = zx_utf8_bytes(r, text, 2 * size);
  free(text);
  return value;
}

static void digest_hex(const char *text, size_t size, char out[65]) {
  uint8_t digest[32];
  ZxCryptoBytes span = {(const uint8_t *)text, size};
  zx_crypto_digest(ZX_CRYPTO_SHA256, &span, 1, digest);
  zx_hex_encode(digest, out, sizeof digest);
  out[64] = 0;
}

static char *aad(ZxRuntime *r, ZxValue collection, ZxValue id, size_t *size) {
  ZxValue parts = zx_binary(r, 0, collection, zx_utf8(r, "\n"));
  parts = zx_binary(r, 0, zx_binary(r, 0, parts, id), zx_utf8(r, "\n"));
  return zx_to_utf8_bytes(r, zx_binary(r, 0, parts, zx_utf8(r, record_key_id)), size);
}

static int accepts(ZxRuntime *r, ZxValue policy, ZxValue collection, ZxValue id) {
  ZxValue input[] = {collection, id};
  return zx_truth(zx_call(r, member(r, policy, "accepts"), input, 2));
}

ZxValue zx_entity_inbe_record_key(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                size_t n) {
  (void)self;
  ZxValue secret = n ? a[0] : zx_void();
  ZxValue length = member(r, secret, "length");
  if (length.type != ZX_NUMBER || length.number != 2560 || secret.type != ZX_ARRAY ||
      !zx_mesh_read_bytes(secret, NULL, 2560)) {
    return zx_void();
  }
  uint8_t *bytes = copy_bytes(secret), out[32];
  ZxCryptoBytes message = {(const uint8_t *)key_context, sizeof key_context - 1};
  zx_crypto_hmac(ZX_CRYPTO_SHA256, (ZxCryptoBytes){bytes, 2560}, &message, 1, out);
  zx_crypto_clear(bytes, 2560);
  free(bytes);
  ZxValue key = byte_values(r, out, sizeof out);
  zx_crypto_clear(out, sizeof out);
  return key;
}

static ZxValue seal_record(ZxRuntime *r, ZxValue record, ZxValue key, ZxValue nonce,
                           ZxValue policy, ZxValue format_stamp) {
  ZxValue collection = member(r, record, "collection"), id = member(r, record, "id");
  if (!accepts(r, policy, collection, id)) {
    return zx_void();
  }
  ZxValue sealer = member(r, policy, "seal");
  ZxValue foreign = sealer.type == ZX_VOID ? sealer : zx_call(r, sealer, &record, 1);
  if (foreign.type != ZX_VOID) {
    return zx_truth(member(r, foreign, "ok")) ? member(r, foreign, "record")
                                              : zx_void();
  }
  ZxValue updated = member(r, record, "updated_at"),
          deleted = member(r, record, "deleted_at");
  if (!valid_id(id) || !integer(updated) || updated.number <= 0 ||
      updated.number > stamp_maximum || !integer(deleted) ||
      !same(r, member(r, key, "length"), zx_number(32)) ||
      !same(r, member(r, nonce, "length"), zx_number(12)) ||
      !byte_array(key, "bytes.validBytes") || !byte_array(nonce, "bytes.validBytes")) {
    return zx_void();
  }
  ZxValue stamp = zx_call(r, format_stamp, &updated, 1);
  if (stamp.heap->length == 20) {
    stamp = zx_binary(r, 0, zx_string(r, stamp.heap->text, 19), zx_utf8(r, ".000Z"));
  }
  const char *keys[] = {"collection", "id", "key_id", "updated_at", "schema_version"};
  ZxValue values[] = {collection, id, zx_utf8(r, record_key_id), stamp, zx_number(1)};
  ZxValue result = zx_mesh_object(r, keys, values, 5);
  ZxValue document = member(r, record, "document");
  if (deleted.number > 0) {
    if (!(document.type == ZX_STRING && !document.heap->length) ||
        deleted.number != floor(updated.number / 1000)) {
      return zx_void();
    }
    put(r, result, "deleted_at", deleted);
    return result;
  }
  string_argument(document, "text.encodeUtf8");
  size_t size;
  char *plain = zx_to_utf8_bytes(r, document, &size);
  ZxValue parsed = parse(r, document);
  if (size < 2 || size > PLAIN_MAXIMUM || document.heap->text[0] != '{' ||
      parsed_object(r, parsed).type == ZX_VOID) {
    free(plain);
    return zx_void();
  }
  size_t aad_size;
  char *extra = aad(r, collection, id, &aad_size);
  uint8_t *key_bytes = copy_bytes(key), *nonce_bytes = copy_bytes(nonce);
  uint8_t *sealed = malloc(size + 16);
  if (!sealed) {
    zx_error("out of memory");
  }
  zx_crypto_seal(key_bytes, (ZxCryptoBytes){nonce_bytes, 12},
                 (ZxCryptoBytes){(const uint8_t *)plain, size},
                 (ZxCryptoBytes){(const uint8_t *)extra, aad_size}, sealed);
  char hash[65];
  digest_hex(plain, size, hash);
  put(r, result, "nonce", hex_text(r, nonce_bytes, 12));
  put(r, result, "ciphertext", hex_text(r, sealed, size + 16));
  put(r, result, "content_hash", zx_utf8(r, hash));
  zx_crypto_clear(key_bytes, 32);
  zx_crypto_clear(plain, size);
  free(key_bytes);
  free(nonce_bytes);
  free(sealed);
  free(plain);
  free(extra);
  if (same(r, collection, member(r, policy, "freeNoteCollection"))) {
    ZxValue note = member(r, record, "note_bytes");
    if (!integer(note) || note.number > (double)size) {
      return zx_void();
    }
    if (collection.type != ZX_STRING) {
      zx_error("collection must be a string");
    }
    double free_bytes = (double)collection.heap->length + (double)id.heap->length +
                        (double)(sizeof record_key_id - 1) + 24 +
                        (double)(size + 16) * 2 + 64 - note.number;
    put(r, result, "free_bytes", zx_number(free_bytes));
  }
  return result;
}

static ZxValue opened(ZxRuntime *r, int ok, ZxValue record) {
  const char *keys[] = {"ok", "record"};
  ZxValue values[] = {zx_boolean(ok), record};
  return zx_mesh_object(r, keys, values, 2);
}

static ZxValue open_record(ZxRuntime *r, ZxValue key, ZxValue value, ZxValue policy,
                           ZxValue parse_stamp) {
  ZxValue collection =
      value.type == ZX_OBJECT ? member(r, value, "collection") : zx_void();
  if (collection.type != ZX_STRING) {
    return opened(r, 0, zx_void());
  }
  if (!accepts(r, policy, collection, member(r, value, "id"))) {
    return opened(r, 1, zx_void());
  }
  ZxValue open = member(r, policy, "open");
  if (open.type != ZX_VOID) {
    ZxValue custom = zx_call(r, open, &value, 1);
    if (custom.type != ZX_VOID) {
      return custom;
    }
  }
  ZxValue id = member(r, value, "id"), stamp = member(r, value, "updated_at");
  if (id.type != ZX_STRING || !valid_id(id) ||
      !text_is(member(r, value, "key_id"), record_key_id) || stamp.type != ZX_STRING ||
      !same(r, member(r, key, "length"), zx_number(32)) ||
      !byte_array(key, "bytes.validBytes")) {
    return opened(r, 0, zx_void());
  }
  ZxValue updated = zx_call(r, parse_stamp, &stamp, 1);
  ZxValue deleted = member(r, value, "deleted_at");
  if (deleted.type == ZX_VOID) {
    deleted = zx_number(0);
  }
  if (!(updated.number > 0 && updated.number <= stamp_maximum) || !integer(deleted)) {
    return opened(r, 0, zx_void());
  }
  const char *keys[] = {"collection", "id", "updated_at", "deleted_at", "document"};
  ZxValue values[] = {collection, id, updated, deleted, zx_utf8(r, "")};
  ZxValue record = zx_mesh_object(r, keys, values, 5);
  if (deleted.number > 0) {
    return opened(r, 1, record);
  }
  ZxValue nonce = member(r, value, "nonce"), cipher = member(r, value, "ciphertext");
  if (nonce.type != ZX_STRING || cipher.type != ZX_STRING || cipher.heap->length < 36 ||
      cipher.heap->length > CIPHER_HEX_MAXIMUM) {
    return opened(r, 0, zx_void());
  }
  size_t sealed_size = cipher.heap->length / 2;
  if (nonce.heap->length != 24 || !zx_hex_valid(nonce.heap->text, 24) ||
      cipher.heap->length % 2 ||
      !zx_hex_valid(cipher.heap->text, cipher.heap->length)) {
    return opened(r, 0, zx_void());
  }
  uint8_t nonce_bytes[12];
  zx_hex_decode(nonce.heap->text, nonce_bytes, 12);
  uint8_t *sealed = malloc(sealed_size), *plain = malloc(sealed_size);
  if (!sealed || !plain) {
    zx_error("out of memory");
  }
  zx_hex_decode(cipher.heap->text, sealed, sealed_size);
  size_t aad_size;
  char *extra = aad(r, collection, id, &aad_size);
  uint8_t *key_bytes = copy_bytes(key);
  int ok = zx_crypto_open(key_bytes, (ZxCryptoBytes){nonce_bytes, 12},
                          (ZxCryptoBytes){sealed, sealed_size},
                          (ZxCryptoBytes){(const uint8_t *)extra, aad_size}, plain);
  zx_crypto_clear(key_bytes, 32);
  free(key_bytes);
  free(extra);
  free(sealed);
  size_t size = sealed_size - 16;
  ZxValue result = opened(r, 0, zx_void());
  if (ok && size && plain[0] == '{' && zx_mesh_utf8_valid(plain, size)) {
    ZxValue text = zx_utf8_bytes(r, (const char *)plain, size);
    ZxValue hash = member(r, value, "content_hash");
    char digest[65];
    digest_hex((const char *)plain, size, digest);
    if (parsed_object(r, parse(r, text)).type != ZX_VOID &&
        !(hash.type == ZX_STRING && hash.heap->length && !text_is(hash, digest))) {
      put(r, record, "document", text);
      result = opened(r, 1, record);
    }
  }
  zx_crypto_clear(plain, sealed_size);
  free(plain);
  return result;
}

static int account_id(ZxValue owner) {
  if (owner.type != ZX_STRING || owner.heap->length != 64) {
    return 0;
  }
  for (size_t i = 0; i < 64; i++) {
    uint16_t c = owner.heap->text[i];
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) {
      return 0;
    }
  }
  return 1;
}

ZxValue zx_entity_inbe_seal_request(ZxRuntime *r, const ZxValue *a,
                                  ZxValue format_stamp) {
  ZxValue request = a[0], owner = a[1], client = a[2], key = a[3], random = a[4],
          policy = a[5];
  ZxValue since = member(r, request, "since"), cursor = member(r, request, "cursor");
  ZxValue writes = member(r, request, "writes");
  ZxValue count = member(r, writes, "length");
  int resumed = !(cursor.type == ZX_STRING && !cursor.heap->length);
  if (zx_truth(member(r, request, "complete")) || !integer(since) ||
      !account_id(owner) || !valid_id(client) || client.heap->length > 63 ||
      !valid_cursor(r, cursor, since) ||
      zx_truth(zx_binary(r, 10, count, zx_number(UPLOAD_RECORDS))) ||
      (resumed && !same(r, count, zx_number(0)))) {
    return zx_void();
  }
  const char *capabilities[] = {"v6-device-transactions", "encrypted-primary",
                                "content-free-deletions"};
  ZxValue names[3];
  for (size_t i = 0; i < 3; i++) {
    names[i] = zx_utf8(r, capabilities[i]);
  }
  const char *keys[] = {"protocol_version",     "app_id",
                        "user_id_hash",         "client_id",
                        "since_server_version", "encrypted_records_only",
                        "record_limit",         "client_capabilities"};
  ZxValue values[] = {zx_number(6),
                      zx_utf8(r, "inbe"),
                      owner,
                      client,
                      since,
                      zx_boolean(1),
                      zx_number(PAGE_RECORDS),
                      zx_array(r, names, 3)};
  ZxValue held[] = {zx_mesh_object(r, keys, values, 8), zx_array(r, NULL, 0),
                    zx_void()};
  if (resumed) {
    put(r, held[0], "record_cursor", parse(r, cursor));
  }
  ZxRoots root = {r->roots, held, sizeof held / sizeof *held};
  r->roots = &root;
  ZxValue result = zx_void();
  size_t total = (size_t)count.number;
  for (size_t i = 0; i < total; i++) {
    held[2] = zx_call(r, random, NULL, 0);
    if (held[2].type == ZX_VOID) {
      goto done;
    }
    ZxValue sealed = seal_record(r, zx_get(r, writes, zx_number((double)i)), key,
                                 held[2], policy, format_stamp);
    if (sealed.type == ZX_VOID) {
      goto done;
    }
    zx_method(r, held[1], zx_utf8(r, "push"), &sealed, 1);
  }
  put(r, held[0], "encrypted_records", held[1]);
  ZxValue text = zx_mesh_json_write(r, held[0]);
  if (zx_mesh_byte_length(text) <= 1000000) {
    result = text;
  }
done:
  r->roots = root.parent;
  return result;
}

ZxValue zx_entity_inbe_open_page(ZxRuntime *r, ZxValue reply, ZxValue key, ZxValue policy,
                               ZxValue parse_stamp) {
  const ZxHeap *text = string_argument(reply, "text.byteLength");
  if (!text->length || text->text[0] != '{' || zx_mesh_byte_length(reply) >= 5242880) {
    return zx_void();
  }
  ZxValue value = parsed_object(r, parse(r, reply));
  if (value.type == ZX_VOID) {
    return zx_void();
  }
  ZxValue version = member(r, value, "server_version");
  ZxValue changes = member(r, value, "changes");
  ZxValue envelope = member(r, policy, "requirePageEnvelope");
  if (!text_is(member(r, value, "status"), "ok") || !integer(version) ||
      (!(envelope.type == ZX_BOOLEAN && !envelope.number) &&
       (!same(r, member(r, value, "protocol_version"), zx_number(6)) ||
        !same(r, member(r, value, "encrypted_records_only"), zx_boolean(1)) ||
        changes.type != ZX_OBJECT))) {
    return zx_void();
  }
  ZxValue cursor = zx_utf8(r, ""), position = member(r, value, "record_cursor");
  ZxValue complete = member(r, value, "changes_complete");
  if (position.type != ZX_VOID) {
    if (!same(r, complete, zx_boolean(0))) {
      return zx_void();
    }
    cursor = zx_mesh_json_write(r, position);
    if (!valid_cursor(r, cursor, zx_number(0))) {
      return zx_void();
    }
  } else if (!same(r, complete, zx_boolean(1))) {
    return zx_void();
  }
  ZxValue source = zx_void();
  if (changes.type != ZX_VOID) {
    if (changes.type != ZX_OBJECT) {
      return zx_void();
    }
    ZxValue list = member(r, changes, "encrypted_records");
    if (list.type != ZX_VOID) {
      if (list.type != ZX_ARRAY || list.heap->length > PAGE_RECORDS) {
        return zx_void();
      }
      source = list;
    }
  }
  ZxValue held[] = {value, cursor, zx_array(r, NULL, 0)};
  ZxRoots root = {r->roots, held, sizeof held / sizeof *held};
  r->roots = &root;
  ZxValue result = zx_void();
  size_t total = source.type == ZX_ARRAY ? source.heap->length : 0;
  for (size_t i = 0; i < total; i++) {
    ZxValue item = open_record(r, key, source.heap->items[i], policy, parse_stamp);
    if (!zx_truth(member(r, item, "ok"))) {
      goto done;
    }
    ZxValue record = member(r, item, "record");
    if (record.type != ZX_VOID) {
      zx_method(r, held[2], zx_utf8(r, "push"), &record, 1);
    }
  }
  const char *keys[] = {"version", "cursor", "records"};
  ZxValue values[] = {version, cursor, held[2]};
  result = zx_mesh_object(r, keys, values, 3);
done:
  r->roots = root.parent;
  return result;
}

static ZxValue arg(const ZxValue *a, size_t n, size_t i) {
  return i < n ? a[i] : zx_void();
}

static ZxValue native_valid_id(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)r;
  (void)self;
  return zx_boolean(valid_id(arg(a, n, 0)));
}

static ZxValue native_valid_cursor(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                   size_t n) {
  (void)self;
  return zx_boolean(valid_cursor(r, arg(a, n, 0), arg(a, n, 1)));
}

static ZxValue native_seal_record(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                  size_t n) {
  (void)self;
  return seal_record(r, arg(a, n, 0), arg(a, n, 1), arg(a, n, 2), arg(a, n, 3),
                     arg(a, n, 4));
}

static ZxValue native_open_record(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                  size_t n) {
  (void)self;
  return open_record(r, arg(a, n, 0), arg(a, n, 1), arg(a, n, 2), arg(a, n, 3));
}

static ZxValue native_seal_request(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                   size_t n) {
  (void)self;
  ZxValue args[6];
  for (size_t i = 0; i < 6; i++) {
    args[i] = arg(a, n, i);
  }
  return zx_entity_inbe_seal_request(r, args, arg(a, n, 6));
}

static ZxValue native_open_page(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                size_t n) {
  (void)self;
  return zx_entity_inbe_open_page(r, arg(a, n, 0), arg(a, n, 1), arg(a, n, 2),
                                arg(a, n, 3));
}

void zx_entity_register_inbe(ZxRuntime *r) {
  zx_register_native(r, "entity.inbeValidId", native_valid_id);
  zx_register_native(r, "entity.inbeValidCursor", native_valid_cursor);
  zx_register_native(r, "entity.inbeRecordKey", zx_entity_inbe_record_key);
  zx_register_native(r, "entity.inbeSealRecord", native_seal_record);
  zx_register_native(r, "entity.inbeOpenRecord", native_open_record);
  zx_register_native(r, "entity.inbeSealRequest", native_seal_request);
  zx_register_native(r, "entity.inbeOpenPage", native_open_page);
}
