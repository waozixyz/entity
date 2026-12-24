#ifndef WAOZI_ENTITY_INBE_H
#define WAOZI_ENTITY_INBE_H

#include "ziran_mesh.h"

enum { INBE_UPLOAD_RECORDS = 200 };

void zx_entity_register_inbe(ZxRuntime *);
ZxValue zx_entity_inbe_record_key(ZxRuntime *, ZxValue, const ZxValue *, size_t);
ZxValue zx_entity_inbe_seal_request(ZxRuntime *, const ZxValue *, ZxValue);
ZxValue zx_entity_inbe_open_page(ZxRuntime *, ZxValue, ZxValue, ZxValue, ZxValue);
void zx_entity_register_inbe_sync(ZxRuntime *);

#endif
