#ifndef WAOZI_ENTITY_ENCRYPTION_H
#define WAOZI_ENTITY_ENCRYPTION_H
#include "ziran_mesh.h"
int zx_entity_record_label(ZxValue, size_t);
ZxValue zx_entity_record_aad(ZxRuntime *, ZxValue);
ZxValue zx_entity_seal_record_v1(ZxRuntime *, ZxValue, ZxValue, ZxValue, ZxValue);
void zx_entity_register_record(ZxRuntime *);
void zx_entity_register_entity(ZxRuntime *);
void zx_entity_register_seed(ZxRuntime *);
/* Starts sealing SOURCE into TARGET; returns its poll. SOURCE must have the SHA-256
 * HASH, or any content without one. */
ZxValue zx_entity_seal_file(ZxRuntime *, const uint8_t key[32], ZxValue aad,
                            const char *hash, ZxValue source, ZxValue target);
#endif
