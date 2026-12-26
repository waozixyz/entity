#include "../account/encrypted/root_history.h"
#include <assert.h>
#include <openssl/x509.h>
#include <stdio.h>
#include <string.h>

static EVP_PKEY *public_only(EVP_PKEY *key) {
  unsigned char *der = NULL;
  int n = i2d_PUBKEY(key, &der);
  assert(n > 0);
  const unsigned char *p = der;
  EVP_PKEY *pub = d2i_PUBKEY(NULL, &p, n);
  assert(pub);
  OPENSSL_free(der);
  return pub;
}

/* Encrypt once per fresh root, then authenticate the record after recovery. */
static void record(const unsigned char *key, unsigned char data[17], int seal) {
  EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
  unsigned char nonce[12] = {0}, plain[17] = {42};
  int n = 0;
  assert(key && ctx &&
         EVP_CipherInit_ex(ctx, EVP_aes_256_gcm(), NULL, key, nonce, seal) ==
             1);
  if (!seal)
    assert(EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_AEAD_SET_TAG, 16, data + 1) == 1);
  unsigned char *out = seal ? data : plain;
  if (!seal)
    plain[0] = 0;
  assert(EVP_CipherUpdate(ctx, out, &n, seal ? plain : data, 1) == 1 && n == 1);
  assert(EVP_CipherFinal_ex(ctx, out + 1, &n) == 1 && n == 0);
  if (seal)
    assert(EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_AEAD_GET_TAG, 16, data + 1) == 1);
  assert(plain[0] == 42);
  EVP_CIPHER_CTX_free(ctx);
}

int main(void) {
  EntityRootScope scope = {{1}, {2}, {3}}, wrong = scope;
  EntityRoots *src = NULL, *local = NULL, *fork = NULL;
  EntityRootHead first, head, other;
  EVP_PKEY *sender = EVP_PKEY_Q_keygen(NULL, NULL, "ML-DSA-44");
  EVP_PKEY *stranger = EVP_PKEY_Q_keygen(NULL, NULL, "ML-DSA-44");
  EVP_PKEY *device = EVP_PKEY_Q_keygen(NULL, NULL, "X25519");
  EVP_PKEY *backup = EVP_PKEY_Q_keygen(NULL, NULL, "X25519");
  assert(sender && stranger && device && backup);
  EVP_PKEY *pub = public_only(sender), *dest = public_only(device);
  unsigned char *old = NULL, *all = NULL, *alternate = NULL, *recovery = NULL;
  size_t old_n, n, alt_n, recovery_n;
  unsigned char ids[3][32], data[3][17];
  for (size_t i = 0; i < 3; i++) {
    assert(entity_roots_rotate(&src, &scope));
    memcpy(ids[i], entity_root_id(src, i + 1), 32);
    record(entity_root_key(src, ids[i]), data[i], 1);
    if (!i) {
      assert(entity_roots_head(src, &first) && first.epoch == 1);
      assert(entity_roots_wrap(src, sender, dest, &old, &old_n));
      assert(entity_roots_restore(&local, &scope, &first, pub, device, old,
                                  old_n));
      assert(
          entity_roots_restore(&fork, &scope, &first, pub, device, old, old_n));
    } else {
      assert(entity_roots_rotate(&fork, &scope));
      assert(memcmp(ids[i], ids[i - 1], 32));
      assert(memcmp(entity_root_key(src, ids[i]),
                    entity_root_key(src, ids[i - 1]), 32));
    }
  }
  assert(!entity_root_key(local, ids[2]));
  assert(entity_roots_head(src, &head) && head.epoch == 3);
  assert(entity_roots_head(fork, &other));
  assert(entity_roots_wrap(src, sender, dest, &all, &n));
  assert(entity_roots_wrap(fork, sender, dest, &alternate, &alt_n));
  assert(entity_roots_wrap(src, sender, backup, &recovery, &recovery_n));
  EntityRoots *before = local;
#define REJECT(s, h, a, k, b, l)                                               \
  do {                                                                         \
    assert(!entity_roots_restore(&local, s, h, a, k, b, l));                   \
    assert(local == before);                                                   \
  } while (0)
  REJECT(&scope, &head, pub, device, NULL, 0);
  REJECT(&scope, &head, pub, device, old, old_n);
  REJECT(&scope, &head, pub, device, alternate, alt_n);
  REJECT(&scope, &head, pub, device, all, n - 1);
  REJECT(&scope, &head, stranger, device, all, n);
  REJECT(&scope, &head, pub, backup, all, n);
  REJECT(&scope, &head, pub, dest, all, n);
  for (size_t i = 0; i < 3; i++) {
    wrong = scope;
    (i == 0 ? wrong.account : i == 1 ? wrong.app : wrong.collection)[0]++;
    assert(!entity_roots_rotate(&local, &wrong));
    EntityRoots *empty = NULL;
    assert(!entity_roots_restore(&empty, &wrong, &head, pub, device, all, n) &&
           !empty);
  }
  size_t offsets[] = {0, 21, 22, 118, 157, 158, 190, n - 2421, n - 1};
  for (size_t i = 0; i < sizeof offsets / sizeof *offsets; i++) {
    all[offsets[i]] ^= 1;
    REJECT(&scope, &head, pub, device, all, n);
    all[offsets[i]] ^= 1;
  }
  record(entity_root_key(local, ids[0]), data[0], 0);
  assert(entity_roots_restore(&local, &scope, &head, pub, device, all, n));
  before = local;
  REJECT(&scope, &first, pub, device, old, old_n);
  REJECT(&scope, &other, pub, device, alternate, alt_n);
  entity_roots_free(src);
  src = NULL;
  assert(entity_roots_restore(&src, &scope, &head, pub, backup, recovery,
                              recovery_n));
  for (size_t i = 0; i < 3; i++) {
    record(entity_root_key(local, ids[i]), data[i], 0);
    record(entity_root_key(src, ids[i]), data[i], 0);
  }
  entity_roots_free(src);
  entity_roots_free(local);
  entity_roots_free(fork);
  OPENSSL_free(old);
  OPENSSL_free(all);
  OPENSSL_free(alternate);
  OPENSSL_free(recovery);
  EVP_PKEY_free(sender);
  EVP_PKEY_free(pub);
  EVP_PKEY_free(stranger);
  EVP_PKEY_free(device);
  EVP_PKEY_free(dest);
  EVP_PKEY_free(backup);
  puts("root history: scope, sender, recipient, incomplete history, tampering, "
       "rollback, fork and 3 recovered epochs passed");
}
