#ifndef WAOZI_ENTITY_BACKUP_H
#define WAOZI_ENTITY_BACKUP_H

#include "ziran_mesh.h"

void zx_entity_register_backup(ZxRuntime *);
void zx_entity_register_backup_operation(ZxRuntime *);
void zx_entity_register_backup_wire(ZxRuntime *);
ZxValue zx_entity_derive_backup(ZxRuntime *, ZxValue, ZxValue, ZxValue, ZxValue);
ZxValue zx_entity_parse_backup(ZxRuntime *, ZxValue);
ZxValue zx_entity_recovery_keys(ZxRuntime *, ZxValue);
ZxValue zx_entity_seal_backup(ZxRuntime *, ZxValue, ZxValue, ZxValue, ZxValue);
ZxValue zx_entity_open_backup(ZxRuntime *, ZxValue, ZxValue, ZxValue);
int zx_entity_password(ZxValue, int);
void zx_entity_register_passphrase(ZxRuntime *);

#endif
