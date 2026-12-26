#ifndef ENTITY_ROOT_HISTORY_H
#define ENTITY_ROOT_HISTORY_H

#include <openssl/evp.h>

/* Private prototype. Scope fields are SHA-256 of the exact canonical account,
 * app and collection identifiers, respectively. No legacy import or writes. */
typedef struct {
  unsigned char account[32], app[32], collection[32];
} EntityRootScope;
typedef struct EntityRoots EntityRoots;

typedef struct {
  size_t epoch;
  unsigned char digest[32];
} EntityRootHead;

/* Start with a NULL history. Epochs start at one. Borrowed results expire on
 * successful rotation, restore or free. */
int entity_roots_rotate(EntityRoots **local, const EntityRootScope *scope);
void entity_roots_free(EntityRoots *local);
const unsigned char *entity_root_id(const EntityRoots *local, size_t epoch);
const unsigned char *entity_root_key(const EntityRoots *local,
                                     const unsigned char id[32]);
int entity_roots_head(const EntityRoots *local, EntityRootHead *head);

/* One complete encrypted recovery bundle per authorized X25519 recipient.
 * Caller supplies the scoped ML-DSA-44 signing key and frees with OPENSSL_free.
 * Restore requires an independently authenticated latest head and authorized
 * signer public key. Never take either from the bundle or untrusted storage.
 * Failure leaves local state untouched. */
int entity_roots_wrap(const EntityRoots *local, EVP_PKEY *signer,
                      EVP_PKEY *recipient, unsigned char **bundle,
                      size_t *length);
int entity_roots_restore(EntityRoots **local, const EntityRootScope *scope,
                         const EntityRootHead *required, EVP_PKEY *authorized,
                         EVP_PKEY *recipient, const unsigned char *bundle,
                         size_t length);
#endif
