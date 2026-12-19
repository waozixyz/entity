#include "backup.h"
#include "ziran_crypto.h"

#include <stdlib.h>

static const char backup_prefix[] =
    "waozi-account-backup-v3\nalgorithm=ML-DSA-44\nkdf=Argon2id\n"
    "memory_kib=65536\npasses=3\nlanes=1\nsalt=";
static const char nonce_label[] = "\nnonce=";
static const char ciphertext_label[] = "\nciphertext=";

enum {
  DOCUMENT_MAX = 8199,
  BACKUP_MAX = 17000,
  SALT_HEX = 32,
  NONCE_HEX = 24,
  TAG_SIZE = 16,
  PREFIX_SIZE = sizeof backup_prefix - 1,
  NONCE_AT = PREFIX_SIZE + SALT_HEX + sizeof nonce_label - 1,
  AUTH_SIZE = NONCE_AT + NONCE_HEX,
  CIPHERTEXT_AT = AUTH_SIZE + sizeof ciphertext_label - 1
};

ZxValue zx_entity_parse_backup(ZxRuntime *r, ZxValue input) {
  if (input.type != ZX_STRING || input.heap->length > BACKUP_MAX) {
    return zx_void();
  }
  size_t size = input.heap->length;
  const uint16_t *text = input.heap->text;
  for (size_t i = 0; i < size; i++) {
    if (!text[i]) {
      return zx_void();
    }
  }
  if (size && text[0] == 0xfeff) {
    text++;
    size--;
  }
  while (size && text[size - 1] <= 32) {
    size--;
  }
  if (size <= CIPHERTEXT_AT + 2 * TAG_SIZE) {
    return zx_void();
  }
  size_t cipher_size = size - CIPHERTEXT_AT;
  if (cipher_size >= 16400 || cipher_size % 2 ||
      !zx_mesh_match(text, size, backup_prefix) ||
      !zx_mesh_match(text + PREFIX_SIZE + SALT_HEX, size - PREFIX_SIZE - SALT_HEX,
                     nonce_label) ||
      !zx_mesh_match(text + AUTH_SIZE, size - AUTH_SIZE, ciphertext_label) ||
      !zx_hex_valid(text + PREFIX_SIZE, SALT_HEX) ||
      !zx_hex_valid(text + NONCE_AT, NONCE_HEX) ||
      !zx_hex_valid(text + CIPHERTEXT_AT, cipher_size)) {
    return zx_void();
  }
  const char *keys[] = {"salt", "nonce", "ciphertext", "authenticated"};
  ZxValue values[] = {zx_string(r, text + PREFIX_SIZE, SALT_HEX),
                      zx_string(r, text + NONCE_AT, NONCE_HEX),
                      zx_string(r, text + CIPHERTEXT_AT, cipher_size),
                      zx_string(r, text, AUTH_SIZE)};
  return zx_mesh_object(r, keys, values, 4);
}

static ZxValue hex_value(ZxRuntime *r, const uint8_t bytes[32]) {
  char text[64];
  zx_hex_encode(bytes, text, 32);
  ZxValue value = zx_utf8_bytes(r, text, sizeof text);
  zx_crypto_clear(text, sizeof text);
  return value;
}

ZxValue zx_entity_recovery_keys(ZxRuntime *r, ZxValue material) {
  uint8_t bytes[64];
  if (!zx_mesh_read_bytes(material, bytes, sizeof bytes)) {
    zx_crypto_clear(bytes, sizeof bytes);
    return zx_void();
  }
  static const char label[] = "waozi-account-backup-login-v3\n";
  ZxCryptoBytes input[] = {{(const uint8_t *)label, sizeof label - 1},
                           {bytes + 32, 32}};
  uint8_t proof[32], verifier[32];
  zx_crypto_digest(ZX_CRYPTO_SHA256, input, 2, proof);
  ZxCryptoBytes proof_bytes = {proof, sizeof proof};
  zx_crypto_digest(ZX_CRYPTO_SHA256, &proof_bytes, 1, verifier);
  const char *keys[] = {"seal", "proof", "verifier"};
  ZxValue values[] = {zx_array(r, material.heap->items, 32), hex_value(r, proof),
                      hex_value(r, verifier)};
  zx_crypto_clear(bytes, sizeof bytes);
  zx_crypto_clear(proof, sizeof proof);
  zx_crypto_clear(verifier, sizeof verifier);
  return zx_mesh_object(r, keys, values, 3);
}

ZxValue zx_entity_seal_backup(ZxRuntime *r, ZxValue recovery, ZxValue derived,
                              ZxValue salt, ZxValue nonce) {
  if (!zx_mesh_hex(salt, SALT_HEX) || !zx_mesh_hex(nonce, NONCE_HEX)) {
    return zx_void();
  }
  ZxValue document = zx_mesh_write_recovery(r, recovery);
  if (document.type != ZX_STRING) {
    return zx_void();
  }
  uint8_t key[32], iv[NONCE_HEX / 2];
  if (!zx_mesh_read_bytes(zx_mesh_field(r, derived, "seal"), key, sizeof key)) {
    zx_crypto_clear(key, sizeof key);
    return zx_void();
  }
  zx_hex_decode(nonce.heap->text, iv, sizeof iv);
  char header[CIPHERTEXT_AT];
  memcpy(header, backup_prefix, PREFIX_SIZE);
  for (size_t i = 0; i < SALT_HEX; i++) {
    header[PREFIX_SIZE + i] = (char)salt.heap->text[i];
  }
  memcpy(header + PREFIX_SIZE + SALT_HEX, nonce_label, sizeof nonce_label - 1);
  for (size_t i = 0; i < NONCE_HEX; i++) {
    header[NONCE_AT + i] = (char)nonce.heap->text[i];
  }
  memcpy(header + AUTH_SIZE, ciphertext_label, sizeof ciphertext_label - 1);
  size_t size;
  char *bytes = zx_to_utf8_bytes(r, document, &size);
  ZxCryptoBytes plain = {(const uint8_t *)bytes, size}, nonce_bytes = {iv, sizeof iv},
                aad = {(const uint8_t *)header, AUTH_SIZE};
  uint8_t sealed[DOCUMENT_MAX + TAG_SIZE];
  ZxValue result = zx_void();
  if (size <= DOCUMENT_MAX && zx_crypto_seal(key, nonce_bytes, plain, aad, sealed)) {
    char output[CIPHERTEXT_AT + 2 * (DOCUMENT_MAX + TAG_SIZE)];
    memcpy(output, header, CIPHERTEXT_AT);
    zx_hex_encode(sealed, output + CIPHERTEXT_AT, size + TAG_SIZE);
    result = zx_utf8_bytes(r, output, CIPHERTEXT_AT + 2 * (size + TAG_SIZE));
  }
  zx_crypto_clear(key, sizeof key);
  zx_crypto_clear(bytes, size);
  free(bytes);
  return result;
}

static int same_text(ZxValue a, ZxValue b) {
  return a.type == ZX_STRING && b.type == ZX_STRING &&
         a.heap->length == b.heap->length &&
         !memcmp(a.heap->text, b.heap->text, a.heap->length * sizeof *a.heap->text);
}

ZxValue zx_entity_open_backup(ZxRuntime *r, ZxValue backup, ZxValue derived,
                              ZxValue provider) {
  ZxValue auth = zx_mesh_field(r, backup, "authenticated");
  ZxValue ciphertext = zx_mesh_field(r, backup, "ciphertext");
  ZxValue nonce = zx_mesh_field(r, backup, "nonce");
  if (auth.type != ZX_STRING || ciphertext.type != ZX_STRING ||
      auth.heap->length > BACKUP_MAX || ciphertext.heap->length >= 16400) {
    return zx_mesh_error(r, "format");
  }
  ZxValue wire = zx_binary(r, 0, auth, zx_utf8(r, ciphertext_label));
  ZxValue checked = zx_entity_parse_backup(r, zx_binary(r, 0, wire, ciphertext));
  if (checked.type != ZX_OBJECT ||
      !same_text(nonce, zx_mesh_field(r, checked, "nonce")) ||
      !same_text(zx_mesh_field(r, backup, "salt"), zx_mesh_field(r, checked, "salt"))) {
    return zx_mesh_error(r, "format");
  }
  size_t cipher_size = ciphertext.heap->length;
  uint8_t sealed[8199], iv[NONCE_HEX / 2], key[32];
  if (cipher_size % 2 ||
      !zx_hex_decode(ciphertext.heap->text, sealed, cipher_size / 2)) {
    return zx_mesh_error(r, "format");
  }
  if (!zx_mesh_read_bytes(zx_mesh_field(r, derived, "seal"), key, sizeof key)) {
    zx_crypto_clear(key, sizeof key);
    return zx_mesh_error(r, "password");
  }
  zx_hex_decode(nonce.heap->text, iv, sizeof iv);
  size_t auth_size;
  char *authenticated = zx_to_utf8_bytes(r, auth, &auth_size);
  ZxCryptoBytes aad = {(const uint8_t *)authenticated, auth_size},
                nonce_bytes = {iv, sizeof iv}, input = {sealed, cipher_size / 2};
  uint8_t plain[sizeof sealed];
  int ok = zx_crypto_open(key, nonce_bytes, input, aad, plain);
  free(authenticated);
  zx_crypto_clear(key, sizeof key);
  size_t plain_size = ok ? input.size - TAG_SIZE : 0;
  ZxValue text = zx_void();
  if (ok && plain_size <= DOCUMENT_MAX && !memchr(plain, 0, plain_size) &&
      zx_mesh_utf8_valid(plain, plain_size)) {
    text = zx_utf8_bytes(r, (const char *)plain, plain_size);
  }
  zx_crypto_clear(plain, plain_size);
  if (!ok) {
    return zx_mesh_error(r, "password");
  }
  return text.type == ZX_STRING ? zx_mesh_read_recovery(r, text, provider)
                                : zx_mesh_error(r, "format");
}

#define BACKUP_BINDING(name, arity, on_error, expression)                              \
  static ZxValue name(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {        \
    (void)self;                                                                        \
    return n >= arity ? expression : on_error;                                         \
  }

BACKUP_BINDING(parse, 1, zx_void(), zx_entity_parse_backup(r, a[0]))
BACKUP_BINDING(derive, 1, zx_void(), zx_entity_recovery_keys(r, a[0]))
BACKUP_BINDING(seal, 4, zx_void(), zx_entity_seal_backup(r, a[0], a[1], a[2], a[3]))
BACKUP_BINDING(open_sealed, 3, zx_mesh_error(r, "format"),
               zx_entity_open_backup(r, a[0], a[1], a[2]))

void zx_entity_register_backup(ZxRuntime *r) {
  zx_register_native(r, "entity.parseBackup", parse);
  zx_register_native(r, "entity.recoveryKeys", derive);
  zx_register_native(r, "entity.sealBackup", seal);
  zx_register_native(r, "entity.openBackup", open_sealed);
}
