#include "backup.h"
#include "ziran_crypto.h"

#include <stdlib.h>

static ZxValue state_value(ZxRuntime *r, const char *state) {
  return zx_mesh_object(r, (const char *const[]){"state"},
                        (ZxValue[]){zx_utf8(r, state)}, 1);
}

static ZxValue with_value(ZxRuntime *r, const char *state, const char *name,
                          ZxValue value) {
  return zx_mesh_object(r, (const char *const[]){"state", name},
                        (ZxValue[]){zx_utf8(r, state), value}, 2);
}

static ZxValue error(ZxRuntime *r, const char *message) {
  return with_value(r, "error", "error", zx_utf8(r, message));
}

static int is_state(ZxRuntime *r, ZxValue reply, const char *name) {
  return zx_mesh_text_is(zx_mesh_field(r, reply, "state"), name);
}

static void set(ZxRuntime *r, ZxValue state, const char *key, ZxValue value) {
  zx_set(r, state, zx_utf8(r, key), value);
}

static void clear_array(ZxRuntime *r, ZxValue value) {
  for (size_t i = 0; value.type == ZX_ARRAY && i < value.heap->length; i++) {
    zx_set(r, value, zx_number((double)i), zx_number(0));
  }
}

static ZxValue byte_array(ZxRuntime *r, const uint8_t *bytes, size_t size) {
  ZxValue values[511];
  for (size_t i = 0; i < size; i++) {
    values[i] = zx_number(bytes[i]);
  }
  ZxValue result = zx_array(r, values, size);
  zx_crypto_clear(values, size * sizeof(*values));
  return result;
}

static ZxValue finish(ZxRuntime *r, ZxValue state, ZxValue result) {
  set(r, state, "id", zx_number(0));
  set(r, state, "complete", zx_void());
  set(r, state, "final", result);
  return result;
}

static ZxValue provider_call(ZxRuntime *r, ZxValue state, const char *method,
                             const ZxValue *inputs, size_t count) {
  return zx_call(r, zx_mesh_field(r, zx_mesh_field(r, state, "provider"), method),
                 inputs, count);
}

static ZxValue poll_derivation(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  ZxValue state = self.heap->items[0], final = zx_mesh_field(r, state, "final");
  if (final.type != ZX_VOID) {
    return final;
  }
  ZxValue id = zx_mesh_field(r, state, "id");
  ZxValue reply = provider_call(r, state, "poll", &id, 1);
  if (is_state(r, reply, "pending")) {
    return state_value(r, "pending");
  }
  if (is_state(r, reply, "started")) {
    provider_call(r, state, "cancel", &id, 1);
    return finish(r, state, error(r, "protocol"));
  }
  if (is_state(r, reply, "cancelled")) {
    return finish(r, state, state_value(r, "cancelled"));
  }
  if (!is_state(r, reply, "done")) {
    return finish(r, state,
                  with_value(r, "error", "error", zx_mesh_field(r, reply, "error")));
  }
  ZxValue material = zx_mesh_field(r, reply, "bytes");
  ZxValue keys = zx_entity_recovery_keys(r, material);
  clear_array(r, material);
  if (keys.type == ZX_VOID) {
    return finish(r, state, error(r, "protocol"));
  }
  ZxValue complete = zx_mesh_field(r, state, "complete");
  set(r, state, "id", zx_number(0));
  set(r, state, "complete", zx_void());
  ZxRoots root = {r->roots, &keys, 1};
  r->roots = &root;
  ZxValue result = complete.type == ZX_VOID ? state_value(r, "cancelled")
                                            : zx_call(r, complete, &keys, 1);
  clear_array(r, zx_mesh_field(r, keys, "seal"));
  r->roots = root.parent;
  return finish(r, state, result);
}

static ZxValue cancel_derivation(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                 size_t n) {
  (void)a;
  (void)n;
  ZxValue state = self.heap->items[0], final = zx_mesh_field(r, state, "final");
  if (final.type != ZX_VOID) {
    return final;
  }
  ZxValue id = zx_mesh_field(r, state, "id");
  if (zx_truth(id)) {
    provider_call(r, state, "cancel", &id, 1);
  }
  return finish(r, state, state_value(r, "cancelled"));
}

static ZxValue operation(ZxRuntime *r, ZxValue state) {
  const char *names[] = {"poll", "cancel"};
  ZxValue values[] = {zx_native_closure(r, poll_derivation, &state, 1),
                      zx_native_closure(r, cancel_derivation, &state, 1)};
  return zx_mesh_object(r, names, values, 2);
}

static ZxValue failed(ZxRuntime *r, ZxValue message) {
  ZxValue final = with_value(r, "error", "error", message);
  ZxValue state = zx_mesh_object(r, (const char *const[]){"final"}, &final, 1);
  return operation(r, state);
}

ZxValue zx_entity_derive_backup(ZxRuntime *r, ZxValue password, ZxValue salt,
                                ZxValue provider, ZxValue complete) {
  if (!zx_entity_password(password, 0)) {
    return failed(r, zx_utf8(r, "password-text"));
  }
  if (!zx_mesh_hex(salt, 32)) {
    return failed(r, zx_utf8(r, "format"));
  }
  uint8_t salt_bytes[16];
  zx_hex_decode(salt.heap->text, salt_bytes, sizeof salt_bytes);
  size_t length;
  char *bytes = zx_to_utf8_bytes(r, password, &length);
  const char *options[] = {"memoryKiB", "passes", "lanes", "length"};
  ZxValue sizes[] = {zx_number(65536), zx_number(3), zx_number(1), zx_number(64)};
  ZxValue inputs[] = {byte_array(r, (const uint8_t *)bytes, length),
                      byte_array(r, salt_bytes, sizeof salt_bytes),
                      zx_mesh_object(r, options, sizes, 4)};
  zx_crypto_clear(bytes, length);
  free(bytes);
  zx_crypto_clear(salt_bytes, sizeof salt_bytes);
  ZxValue captured[] = {provider, complete, zx_number(0), zx_void()};
  ZxValue state = zx_mesh_object(
      r, (const char *const[]){"provider", "complete", "id", "final"}, captured, 4);
  ZxRoots args_root = {r->roots, inputs, 3};
  ZxRoots state_root = {&args_root, &state, 1};
  r->roots = &state_root;
  ZxValue reply = provider_call(r, state, "start", inputs, 3);
  clear_array(r, inputs[0]);
  clear_array(r, inputs[1]);
  ZxValue id = zx_mesh_field(r, reply, "id");
  if (is_state(r, reply, "started") && id.type == ZX_NUMBER && id.number >= 1 &&
      id.number <= 2147483647 && floor(id.number) == id.number) {
    set(r, state, "id", id);
  } else {
    if (is_state(r, reply, "done")) {
      clear_array(r, zx_mesh_field(r, reply, "bytes"));
    }
    ZxValue message = is_state(r, reply, "error") ? zx_mesh_field(r, reply, "error")
                                                  : zx_utf8(r, "protocol");
    finish(r, state, with_value(r, "error", "error", message));
  }
  ZxValue result = operation(r, state);
  r->roots = args_root.parent;
  return result;
}

static ZxValue complete_seal(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  ZxValue *capture = self.heap->items;
  ZxValue result =
      n ? zx_entity_seal_backup(r, capture[0], a[0], capture[1], capture[2])
        : zx_void();
  if (result.type == ZX_VOID) {
    return error(r, "format");
  }
  if (!zx_truth(capture[3])) {
    return with_value(r, "sealed", "text", result);
  }
  return zx_mesh_object(
      r, (const char *const[]){"state", "text", "verifier"},
      (ZxValue[]){zx_utf8(r, "sealed"), result, zx_mesh_field(r, a[0], "verifier")}, 3);
}

static ZxValue complete_open(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  ZxValue *capture = self.heap->items;
  ZxValue opened =
      n ? zx_entity_open_backup(r, capture[0], a[0], capture[1]) : zx_void();
  return zx_truth(zx_mesh_field(r, opened, "ok"))
             ? with_value(r, "opened", "recovery", zx_mesh_field(r, opened, "recovery"))
             : with_value(r, "error", "error", zx_mesh_field(r, opened, "error"));
}

static ZxValue start_seal(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (n < 4 || !zx_entity_password(a[1], 1)) {
    return failed(r, zx_utf8(r, "password-policy"));
  }
  ZxValue keys = zx_mesh_field(r, a[0], "keys");
  const char *names[] = {"accountId", "publicKey", "privateKey"};
  ZxValue values[] = {zx_mesh_field(r, keys, "accountId"),
                      zx_mesh_field(r, keys, "publicKey"),
                      zx_mesh_field(r, keys, "privateKey")};
  ZxValue captured[] = {zx_mesh_object(r, (const char *const[]){"keys", "context"},
                                       (ZxValue[]){zx_mesh_object(r, names, values, 3),
                                                   zx_mesh_field(r, a[0], "context")},
                                       2),
                        zx_void(), zx_void(), n >= 5 ? a[4] : zx_boolean(0)};
  if (zx_mesh_write_recovery(r, captured[0]).type == ZX_VOID) {
    return failed(r, zx_utf8(r, "format"));
  }
  ZxRoots root = {r->roots, captured, 4};
  r->roots = &root;
  captured[1] = zx_call(r, a[3], NULL, 0);
  ZxValue nonce = zx_call(r, a[3], NULL, 0);
  if (!zx_mesh_hex(captured[1], 32) || !zx_mesh_hex(nonce, 32)) {
    r->roots = root.parent;
    return failed(r, zx_utf8(r, "random"));
  }
  captured[2] = zx_string(r, nonce.heap->text, 24);
  ZxValue callback = zx_native_closure(r, complete_seal, captured, 4);
  ZxValue result = zx_entity_derive_backup(r, a[1], captured[1], a[2], callback);
  r->roots = root.parent;
  return result;
}

static ZxValue start_open(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  ZxValue backup = n >= 4 ? zx_entity_parse_backup(r, a[0]) : zx_void();
  if (backup.type == ZX_VOID) {
    return failed(r, zx_utf8(r, "format"));
  }
  ZxValue capture[] = {backup, a[3]};
  ZxValue callback = zx_native_closure(r, complete_open, capture, 2);
  return zx_entity_derive_backup(r, a[1], zx_mesh_field(r, backup, "salt"), a[2],
                                 callback);
}

static ZxValue start_derive(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  return n >= 4 ? zx_entity_derive_backup(r, a[0], a[1], a[2], a[3])
                : failed(r, zx_utf8(r, "protocol"));
}

static ZxValue failed_operation(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                size_t n) {
  (void)self;
  return failed(r, n ? a[0] : zx_utf8(r, "protocol"));
}

void zx_entity_register_backup_operation(ZxRuntime *r) {
  zx_register_native(r, "entity.failedBackup", failed_operation);
  zx_register_native(r, "entity.deriveBackup", start_derive);
  zx_register_native(r, "entity.startSealBackup", start_seal);
  zx_register_native(r, "entity.startOpenBackup", start_open);
}
