#include "root_history.h"
#include <limits.h>
#include <openssl/hpke.h>
#include <openssl/rand.h>
#include <string.h>

/* Fixed wire layout. The signature covers everything preceding it. HPKE info
 * and AAD are the domain/version, scope, recipient public key and BE64 count.
 * Plaintext is an ordered sequence of (random ID, random key), 32 bytes each.
 * Position authenticates each rotation epoch. No native structs on the wire. */
static const unsigned char domain[] = "entity/root-history/v1";
enum {
  SCOPE = sizeof domain - 1,
  RECIPIENT = SCOPE + 96,
  COUNT = RECIPIENT + 32,
  ENC = COUNT + 8,
  CIPHER = ENC + 32,
  TAG = 16,
  SIGNATURE = 2420,
  OVERHEAD = CIPHER + TAG + SIGNATURE,
  ENTRY = 64
};
static const OSSL_HPKE_SUITE suite = {OSSL_HPKE_KEM_ID_X25519,
                                      OSSL_HPKE_KDF_ID_HKDF_SHA256,
                                      OSSL_HPKE_AEAD_ID_CHACHA_POLY1305};

struct EntityRoots {
  EntityRootScope scope;
  size_t count;
  unsigned char entries[];
};

static int same_scope(const EntityRootScope *a, const EntityRootScope *b) {
  return !memcmp(a->account, b->account, 32) && !memcmp(a->app, b->app, 32) &&
         !memcmp(a->collection, b->collection, 32);
}

static EntityRoots *allocate(const EntityRootScope *scope, size_t count) {
  if (!count || count > (INT_MAX - OVERHEAD - sizeof(EntityRoots)) / ENTRY)
    return NULL;
  EntityRoots *r = OPENSSL_malloc(sizeof *r + count * ENTRY);
  if (r) {
    r->count = count;
    r->scope = *scope;
  }
  return r;
}

void entity_roots_free(EntityRoots *r) {
  if (r)
    OPENSSL_clear_free(r, sizeof *r + r->count * ENTRY);
}

const unsigned char *entity_root_id(const EntityRoots *r, size_t epoch) {
  return r && epoch && epoch <= r->count ? r->entries + (epoch - 1) * ENTRY
                                         : NULL;
}

const unsigned char *entity_root_key(const EntityRoots *r,
                                     const unsigned char id[32]) {
  if (!r || !id)
    return NULL;
  for (size_t i = 1; i <= r->count; i++) {
    const unsigned char *p = entity_root_id(r, i);
    if (!memcmp(p, id, 32))
      return p + 32;
  }
  return NULL;
}

static int unique_entry(const EntityRoots *r, size_t epoch) {
  const unsigned char *p = entity_root_id(r, epoch);
  for (size_t i = 1; i < epoch; i++) {
    const unsigned char *q = entity_root_id(r, i);
    if (!memcmp(p, q, 32) || !CRYPTO_memcmp(p + 32, q + 32, 32))
      return 0;
  }
  return 1;
}

int entity_roots_rotate(EntityRoots **local, const EntityRootScope *scope) {
  if (!local || !scope)
    return 0;
  EntityRoots *old = *local;
  if (old && !same_scope(&old->scope, scope))
    return 0;
  size_t n = old ? old->count : 0;
  EntityRoots *next = allocate(scope, n + 1);
  if (!next)
    return 0;
  if (old)
    memcpy(next->entries, old->entries, n * ENTRY);
  unsigned char *p = next->entries + n * ENTRY;
  if (RAND_bytes(p, 32) != 1 || RAND_priv_bytes(p + 32, 32) != 1 ||
      !unique_entry(next, n + 1)) {
    entity_roots_free(next);
    return 0;
  }
  *local = next;
  entity_roots_free(old);
  return 1;
}

int entity_roots_head(const EntityRoots *r, EntityRootHead *head) {
  if (!r || !head)
    return 0;
  EVP_MD_CTX *ctx = EVP_MD_CTX_new();
  EntityRootHead h = {r->count, {0}};
  int ok = ctx && EVP_DigestInit_ex(ctx, EVP_sha256(), NULL) == 1 &&
           EVP_DigestUpdate(ctx, domain, SCOPE) == 1 &&
           EVP_DigestUpdate(ctx, r->scope.account, 32) == 1 &&
           EVP_DigestUpdate(ctx, r->scope.app, 32) == 1 &&
           EVP_DigestUpdate(ctx, r->scope.collection, 32) == 1 &&
           EVP_DigestUpdate(ctx, r->entries, r->count * ENTRY) == 1 &&
           EVP_DigestFinal_ex(ctx, h.digest, NULL) == 1;
  EVP_MD_CTX_free(ctx);
  if (ok)
    *head = h;
  return ok;
}

static int header(unsigned char *p, const EntityRootScope *scope,
                  EVP_PKEY *recipient, size_t count) {
  size_t len = 32;
  if (!recipient || !EVP_PKEY_is_a(recipient, "X25519") ||
      EVP_PKEY_get_raw_public_key(recipient, p + RECIPIENT, &len) != 1 ||
      len != 32)
    return 0;
  memcpy(p, domain, SCOPE);
  memcpy(p + SCOPE, scope->account, 32);
  memcpy(p + SCOPE + 32, scope->app, 32);
  memcpy(p + SCOPE + 64, scope->collection, 32);
  for (size_t i = 0; i < 8; i++) {
    p[COUNT + 7 - i] = (unsigned char)count;
    count >>= 8;
  }
  return 1;
}

static int authenticate(EVP_PKEY *key, const unsigned char *p, size_t n,
                        unsigned char *out) {
  if (!key || !EVP_PKEY_is_a(key, "ML-DSA-44"))
    return 0;
  EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
  EVP_SIGNATURE *alg = EVP_SIGNATURE_fetch(NULL, "ML-DSA-44", NULL);
  size_t len = SIGNATURE;
  int ok = ctx && alg;
  if (out)
    ok = ok && EVP_PKEY_sign_message_init(ctx, alg, NULL) > 0 &&
         EVP_PKEY_sign(ctx, out, &len, p, n) > 0 && len == SIGNATURE;
  else
    ok = ok && EVP_PKEY_verify_message_init(ctx, alg, NULL) > 0 &&
         EVP_PKEY_verify(ctx, p + n, SIGNATURE, p, n) == 1;
  EVP_SIGNATURE_free(alg);
  EVP_PKEY_CTX_free(ctx);
  return ok;
}

int entity_roots_wrap(const EntityRoots *r, EVP_PKEY *signer,
                      EVP_PKEY *recipient, unsigned char **bundle,
                      size_t *length) {
  if (!r || !bundle || !length)
    return 0;
  size_t n = r->count * ENTRY, total = n + OVERHEAD, enc = 32, ct = n + TAG;
  unsigned char *p = OPENSSL_malloc(total);
  OSSL_HPKE_CTX *ctx = OSSL_HPKE_CTX_new(OSSL_HPKE_MODE_BASE, suite,
                                         OSSL_HPKE_ROLE_SENDER, NULL, NULL);
  int ok =
      p && ctx && header(p, &r->scope, recipient, r->count) &&
      OSSL_HPKE_encap(ctx, p + ENC, &enc, p + RECIPIENT, 32, p, ENC) == 1 &&
      enc == 32 &&
      OSSL_HPKE_seal(ctx, p + CIPHER, &ct, p, ENC, r->entries, n) == 1 &&
      ct == n + TAG &&
      authenticate(signer, p, total - SIGNATURE, p + total - SIGNATURE);
  OSSL_HPKE_CTX_free(ctx);
  if (!ok) {
    OPENSSL_free(p);
    return 0;
  }
  *bundle = p;
  *length = total;
  return 1;
}

int entity_roots_restore(EntityRoots **local, const EntityRootScope *scope,
                         const EntityRootHead *required, EVP_PKEY *authorized,
                         EVP_PKEY *recipient, const unsigned char *p,
                         size_t length) {
  if (!local || !scope || !required || !p || length <= OVERHEAD ||
      length > INT_MAX)
    return 0;
  size_t n = length - OVERHEAD, count = n / ENTRY, plain = n;
  EntityRoots *old = *local;
  unsigned char expected[ENC];
  if (n % ENTRY || count != required->epoch ||
      (old && (old->count > count || !same_scope(&old->scope, scope))) ||
      !header(expected, scope, recipient, count) || memcmp(expected, p, ENC) ||
      !authenticate(authorized, p, length - SIGNATURE, NULL))
    return 0;
  EntityRoots *next = allocate(scope, count);
  EntityRootHead actual;
  OSSL_HPKE_CTX *ctx = OSSL_HPKE_CTX_new(OSSL_HPKE_MODE_BASE, suite,
                                         OSSL_HPKE_ROLE_RECEIVER, NULL, NULL);
  int ok =
      next && ctx &&
      OSSL_HPKE_decap(ctx, p + ENC, 32, recipient, p, ENC) == 1 &&
      OSSL_HPKE_open(ctx, next->entries, &plain, p, ENC, p + CIPHER, n + TAG) ==
          1 &&
      plain == n && entity_roots_head(next, &actual) &&
      !CRYPTO_memcmp(actual.digest, required->digest, 32) &&
      (!old || !CRYPTO_memcmp(old->entries, next->entries, old->count * ENTRY));
  OSSL_HPKE_CTX_free(ctx);
  for (size_t i = 1; ok && i <= count; i++)
    ok = unique_entry(next, i);
  if (!ok) {
    entity_roots_free(next);
    return 0;
  }
  *local = next;
  entity_roots_free(old);
  return 1;
}
