#include "encryption.h"
#include "ziran_crypto.h"

static int label(ZxValue value, size_t limit) {
  if (value.type != ZX_STRING || !value.heap->length || value.heap->length > limit) {
    return 0;
  }
  for (size_t i = 0; i < value.heap->length; i++) {
    uint16_t code = value.heap->text[i];
    if (!((code >= 'a' && code <= 'z') || (code >= '0' && code <= '9') || code == '-' ||
          code == '.' || code == '_')) {
      return 0;
    }
  }
  return 1;
}

static size_t append_label(char *info, size_t offset, ZxValue value) {
  for (size_t i = 0; i < value.heap->length; i++) {
    info[offset++] = (char)value.heap->text[i];
  }
  return offset;
}

static ZxValue derive_key(ZxRuntime *r, ZxValue value, const char *salt,
                          const char *info, size_t info_size) {
  uint8_t seed[32], key[32];
  if (!zx_mesh_read_bytes(value, seed, sizeof seed)) {
    zx_crypto_clear(seed, sizeof seed);
    return zx_void();
  }
  zx_crypto_hkdf_sha256((ZxCryptoBytes){seed, sizeof seed},
                        (ZxCryptoBytes){(const uint8_t *)salt, strlen(salt)},
                        (ZxCryptoBytes){(const uint8_t *)info, info_size}, key,
                        sizeof key);
  ZxValue values[32];
  for (size_t i = 0; i < sizeof key; i++) {
    values[i] = zx_number(key[i]);
  }
  zx_crypto_clear(seed, sizeof seed);
  zx_crypto_clear(key, sizeof key);
  ZxValue result = zx_array(r, values, sizeof key);
  zx_crypto_clear(values, sizeof values);
  return result;
}

static const char seed_salt[] = "mesh-master-seed-v1";

static ZxValue entity_master(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  static const char info[] = "mesh-entity-master-v1";
  return n ? derive_key(r, a[0], seed_salt, info, sizeof info - 1) : zx_void();
}

static ZxValue entity_record(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  char info[sizeof "records/" - 1 + 48] = "records/";
  return n >= 2 && label(a[1], 48)
             ? derive_key(r, a[0], "mesh-entity-v2", info,
                          append_label(info, sizeof "records/" - 1, a[1]))
             : zx_void();
}

static ZxValue app_key(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (n < 3 || !label(a[1], 64) || !label(a[2], 64)) {
    return zx_void();
  }
  char info[sizeof "mesh-app-v1/" - 1 + 64 + 1 + 64] = "mesh-app-v1/";
  size_t size = append_label(info, sizeof "mesh-app-v1/" - 1, a[1]);
  info[size++] = '/';
  size = append_label(info, size, a[2]);
  return derive_key(r, a[0], seed_salt, info, size);
}

static ZxValue device_seed(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  char info[sizeof "mesh-device-v1/" - 1 + 64] = "mesh-device-v1/";
  return n >= 2 && label(a[1], 64)
             ? derive_key(r, a[0], seed_salt, info,
                          append_label(info, sizeof "mesh-device-v1/" - 1, a[1]))
             : zx_void();
}

void zx_entity_register_seed(ZxRuntime *r) {
  zx_register_native(r, "entity.deriveEntityMasterKey", entity_master);
  zx_register_native(r, "entity.deriveEntityRecordKeyFromMaster", entity_record);
  zx_register_native(r, "entity.deriveAppKey", app_key);
  zx_register_native(r, "entity.deriveDeviceSeed", device_seed);
}
