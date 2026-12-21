#include "backup.h"
#include "json-wire.h"
#include "zx/json.h"

static int lower_hex(ZxValue value, size_t count) {
  if (value.type != ZX_STRING || value.heap->length != count) {
    return 0;
  }
  const uint16_t *text = value.heap->text;
  for (size_t i = 0; i < count; i++) {
    unsigned c = text[i];
    if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f')) {
      return 0;
    }
  }
  return 1;
}

static ZxValue account_reference(ZxRuntime *r, ZxValue value) {
  if (value.type != ZX_STRING) {
    return zx_utf8(r, "");
  }
  const uint16_t *text = value.heap->text;
  size_t start = 0, end = value.heap->length;
  while (start < end && text[start] <= 32) {
    start++;
  }
  while (start < end && text[end - 1] <= 32) {
    end--;
  }
  if (start < end && text[start] == '@') {
    start++;
  }
  size_t count = end - start;
  if (count != 64 && (count < 4 || count > 32)) {
    return zx_utf8(r, "");
  }
  uint16_t account[64];
  for (size_t i = 0; i < count; i++) {
    unsigned c = text[start + i];
    c = c >= 'A' && c <= 'Z' ? c + ('a' - 'A') : c;
    if (c != '_' && !(c >= 'a' && c <= 'z') && !(c >= '0' && c <= '9')) {
      return zx_utf8(r, "");
    }
    account[i] = (uint16_t)c;
  }
  return count == 64 && !zx_hex_valid(account, count) ? zx_utf8(r, "")
                                                      : zx_string(r, account, count);
}

static ZxValue response(ZxRuntime *r, ZxValue body) {
  ZiranJsonHostResult read = ziran_json_host_read(r, body);
  return !read.error && read.value.type == ZX_OBJECT ? read.value : zx_void();
}

static ZxValue request_body(ZxRuntime *r, const char *const *names,
                            const ZxValue *values, size_t count) {
  return zx_mesh_json_write(r, zx_mesh_object(r, names, values, count));
}

static ZxValue status_error(ZxRuntime *r, const char *message) {
  return zx_mesh_object(r, (const char *const[]){"state", "error"},
                        (ZxValue[]){zx_utf8(r, "error"), zx_utf8(r, message)}, 2);
}

static ZxValue read_status(ZxRuntime *r, ZxValue method, ZxValue body) {
  ZxValue value = response(r, body), stored = zx_mesh_field(r, value, "stored");
  ZxValue updated = zx_void();
  if (zx_mesh_text_is(method, "DELETE") &&
      zx_mesh_field(r, value, "deleted").type == ZX_BOOLEAN) {
    stored = zx_boolean(0);
  } else if (zx_mesh_text_is(method, "GET") && stored.type == ZX_BOOLEAN) {
    updated = zx_mesh_field(r, value, "updated_at");
    if (updated.type != ZX_VOID &&
        (updated.type != ZX_NUMBER || !(updated.number >= 0) ||
         updated.number > 9007199254740991.0 ||
         floor(updated.number) != updated.number)) {
      return status_error(r, "protocol");
    }
  } else if (!zx_mesh_text_is(method, "POST") || stored.type != ZX_BOOLEAN ||
             !zx_truth(stored)) {
    return status_error(r, "protocol");
  }
  return zx_mesh_object(r, (const char *const[]){"state", "stored", "updatedAt"},
                        (ZxValue[]){zx_utf8(r, "ready"), stored, updated},
                        updated.type == ZX_VOID ? 2 : 3);
}

static ZxValue save_body(ZxRuntime *r, ZxValue text, ZxValue verifier) {
  ZxValue backup = zx_entity_parse_backup(r, text);
  if (backup.type == ZX_VOID || !lower_hex(verifier, 64)) {
    return zx_void();
  }
  return request_body(r, (const char *const[]){"backup", "salt", "verifier"},
                      (ZxValue[]){text, zx_mesh_field(r, backup, "salt"), verifier}, 3);
}

static ZxValue read_salt(ZxRuntime *r, ZxValue body) {
  ZxValue salt = zx_mesh_field(r, response(r, body), "salt");
  return lower_hex(salt, 32) ? salt : zx_void();
}

static int equal_text(ZxValue a, ZxValue b) {
  return a.type == ZX_STRING && b.type == ZX_STRING &&
         a.heap->length == b.heap->length &&
         !memcmp(a.heap->text, b.heap->text, a.heap->length * sizeof(uint16_t));
}

static ZxValue read_open(ZxRuntime *r, ZxValue body, ZxValue account, ZxValue salt,
                         ZxValue seal, ZxValue keys) {
  ZxValue value = response(r, body), account_id = zx_mesh_field(r, value, "account_id");
  if (!lower_hex(account_id, 64) ||
      (account.heap->length == 64 && !equal_text(account, account_id))) {
    return status_error(r, "protocol");
  }
  ZxValue backup = zx_entity_parse_backup(r, zx_mesh_field(r, value, "backup"));
  if (backup.type == ZX_VOID || !equal_text(zx_mesh_field(r, backup, "salt"), salt)) {
    return status_error(r, "protocol");
  }
  ZxValue derived = zx_mesh_object(r, (const char *const[]){"seal"}, &seal, 1);
  ZxValue opened = zx_entity_open_backup(r, backup, derived, keys);
  if (!zx_truth(zx_mesh_field(r, opened, "ok"))) {
    return zx_mesh_object(
        r, (const char *const[]){"state", "error"},
        (ZxValue[]){zx_utf8(r, "error"), zx_mesh_field(r, opened, "error")}, 2);
  }
  ZxValue recovery = zx_mesh_field(r, opened, "recovery");
  if (!equal_text(zx_mesh_field(r, zx_mesh_field(r, recovery, "keys"), "accountId"),
                  account_id)) {
    return status_error(r, "protocol");
  }
  return zx_mesh_object(r, (const char *const[]){"state", "recovery"},
                        (ZxValue[]){zx_utf8(r, "opened"), recovery}, 2);
}

static ZxValue state_result(ZxRuntime *r, const char *state) {
  return zx_mesh_object(r, (const char *const[]){"state"},
                        (ZxValue[]){zx_utf8(r, state)}, 1);
}

static int has_state(ZxRuntime *r, ZxValue reply, const char *state) {
  return zx_mesh_text_is(zx_mesh_field(r, reply, "state"), state);
}

static void set(ZxRuntime *r, ZxValue state, const char *name, ZxValue value) {
  zx_set(r, state, zx_utf8(r, name), value);
}

static ZxValue method_call(ZxRuntime *r, ZxValue target, const char *method,
                           ZxValue *arg) {
  ZxRoots root = {r->roots, arg, arg != NULL};
  r->roots = &root;
  ZxValue result = zx_call(r, zx_mesh_field(r, target, method), arg, root.count);
  r->roots = root.parent;
  return result;
}

static ZxValue transport(ZxRuntime *r, ZxValue state, const char *method, ZxValue arg) {
  return method_call(r, zx_mesh_field(r, state, "transport"), method, &arg);
}

static ZxValue header(ZxRuntime *r, const char *name, ZxValue value) {
  return zx_mesh_object(r, (const char *const[]){"name", "value"},
                        (ZxValue[]){zx_utf8(r, name), value}, 2);
}

static ZxValue request(ZxRuntime *r, ZxValue url, ZxValue method, ZxValue headers,
                       ZxValue body, int max_bytes) {
  const char *names[] = {"url", "method", "headers", "body", "timeout", "maxBytes"};
  ZxValue fields[] = {url,  method,           headers,
                      body, zx_number(10000), zx_number(max_bytes)};
  return zx_mesh_object(r, names, fields, 6);
}

static ZxValue send_open(ZxRuntime *r, ZxValue state, const char *path, ZxValue body,
                         int limit) {
  ZxValue origin = zx_mesh_field(r, state, "origin");
  ZxValue url = zx_binary(r, 0, origin, zx_utf8(r, path));
  ZxValue json = zx_utf8(r, "application/json");
  ZxValue headers[] = {header(r, "Accept", json), header(r, "Content-Type", json)};
  ZxValue reply = transport(
      r, state, "start",
      request(r, url, zx_utf8(r, "POST"), zx_array(r, headers, 2), body, limit));
  if (!has_state(r, reply, "started")) {
    return status_error(r, "node");
  }
  set(r, state, "id", zx_mesh_field(r, reply, "id"));
  return state_result(r, "pending");
}

static ZxValue finish_open(ZxRuntime *r, ZxValue state, ZxValue result) {
  ZxRoots root = {r->roots, &result, 1};
  r->roots = &root;
  set(r, state, "password", zx_void());
  ZxValue derivation = zx_mesh_field(r, state, "derivation");
  if (derivation.type != ZX_VOID) {
    method_call(r, derivation, "cancel", NULL);
    set(r, state, "derivation", zx_void());
  }
  ZxValue seal = zx_mesh_field(r, state, "seal");
  if (seal.type == ZX_ARRAY) {
    for (size_t i = 0; i < seal.heap->length; i++) {
      zx_set(r, seal, zx_number((double)i), zx_number(0));
    }
  }
  set(r, state, "seal", zx_void());
  set(r, state, "final", result);
  r->roots = root.parent;
  return result;
}

static ZxValue finish_proof(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)n;
  ZxValue state = self.heap->items[0];
  ZxValue seal = zx_mesh_field(r, a[0], "seal");
  set(r, state, "seal", zx_array(r, seal.heap->items, seal.heap->length));
  ZxValue values[] = {zx_mesh_field(r, state, "account"),
                      zx_mesh_field(r, a[0], "proof")};
  return send_open(
      r, state, "/api/v1/account-backup/open",
      request_body(r, (const char *const[]){"account", "proof"}, values, 2), 18432);
}

static int status_is(ZxRuntime *r, ZxValue reply, int status) {
  ZxValue code = zx_mesh_field(r, reply, "status");
  return code.type == ZX_NUMBER && code.number == status;
}

static ZxValue poll_open(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  ZxValue state = self.heap->items[0], final = zx_mesh_field(r, state, "final");
  if (final.type != ZX_VOID) {
    return final;
  }
  ZxValue derivation = zx_mesh_field(r, state, "derivation");
  if (derivation.type != ZX_VOID) {
    ZxValue next = method_call(r, derivation, "poll", NULL);
    if (zx_truth(zx_mesh_field(r, state, "id")) || !has_state(r, next, "pending")) {
      set(r, state, "derivation", zx_void());
    }
    return has_state(r, next, "error") || has_state(r, next, "cancelled")
               ? finish_open(r, state, next)
               : next;
  }
  ZxValue id = zx_mesh_field(r, state, "id");
  ZxValue reply = transport(r, state, "poll", id);
  if (has_state(r, reply, "pending")) {
    return state_result(r, "pending");
  }
  if (has_state(r, reply, "started")) {
    transport(r, state, "cancel", id);
    set(r, state, "id", zx_number(0));
    return finish_open(r, state, status_error(r, "node"));
  }
  set(r, state, "id", zx_number(0));
  ZxValue salt = zx_mesh_field(r, state, "salt");
  int done = has_state(r, reply, "done");
  if (!done || !status_is(r, reply, 200)) {
    const char *error = "node";
    if (done && status_is(r, reply, 403) && zx_truth(salt)) {
      error = "credentials";
    } else if (done && status_is(r, reply, 429)) {
      error = "rate-limit";
    }
    return finish_open(r, state, status_error(r, error));
  }
  ZxValue body = zx_mesh_field(r, reply, "body");
  if (zx_truth(salt)) {
    return finish_open(r, state,
                       read_open(r, body, zx_mesh_field(r, state, "account"), salt,
                                 zx_mesh_field(r, state, "seal"),
                                 zx_mesh_field(r, state, "keys")));
  }
  salt = read_salt(r, body);
  if (salt.type == ZX_VOID) {
    return finish_open(r, state, status_error(r, "protocol"));
  }
  set(r, state, "salt", salt);
  ZxValue complete = zx_native_closure(r, finish_proof, &state, 1);
  derivation = zx_entity_derive_backup(r, zx_mesh_field(r, state, "password"), salt,
                                       zx_mesh_field(r, state, "provider"), complete);
  set(r, state, "password", zx_void());
  set(r, state, "derivation", derivation);
  return state_result(r, "pending");
}

static ZxValue cancel_open(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  ZxValue state = self.heap->items[0], final = zx_mesh_field(r, state, "final");
  if (final.type != ZX_VOID) {
    return final;
  }
  ZxValue id = zx_mesh_field(r, state, "id");
  if (zx_truth(id)) {
    transport(r, state, "cancel", id);
    set(r, state, "id", zx_number(0));
  }
  return finish_open(r, state, state_result(r, "cancelled"));
}

static ZxValue operation(ZxRuntime *r, ZxValue state, ZxNative poll, ZxNative cancel) {
  return zx_mesh_object(r, (const char *const[]){"poll", "cancel"},
                        (ZxValue[]){zx_native_closure(r, poll, &state, 1),
                                    zx_native_closure(r, cancel, &state, 1)},
                        2);
}

static ZxValue start_open(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (n < 2) {
    return zx_void();
  }
  ZxValue input = a[0],
          origin = zx_mesh_node_origin(r, zx_mesh_field(r, input, "origin"));
  ZxValue account = account_reference(r, zx_mesh_field(r, input, "account"));
  ZxValue password = zx_mesh_field(r, input, "password");
  const char *fields[] = {"origin", "account",   "password", "provider",
                          "keys",   "transport", "id"};
  ZxValue parts[] = {origin,
                     account,
                     password,
                     zx_mesh_field(r, input, "derivation"),
                     zx_mesh_field(r, input, "keys"),
                     a[1],
                     zx_number(0)};
  ZxValue state = zx_mesh_object(r, fields, parts, 7);
  ZxRoots root = {r->roots, &state, 1};
  r->roots = &root;
  if (!zx_truth(origin) || !zx_truth(account)) {
    finish_open(r, state,
                status_error(r, zx_truth(origin) ? "account-reference" : "node"));
  } else if (!zx_entity_password(password, 0)) {
    finish_open(r, state, status_error(r, "password-text"));
  } else {
    ZxValue body = request_body(r, (const char *const[]){"account"}, &account, 1);
    ZxValue started = send_open(r, state, "/api/v1/account-backup/salt", body, 1024);
    if (has_state(r, started, "error")) {
      finish_open(r, state, started);
    }
  }
  ZxValue result = operation(r, state, poll_open, cancel_open);
  r->roots = root.parent;
  return result;
}

static int current(ZxRuntime *r, ZxValue state) {
  return zx_truth(method_call(r, state, "current", NULL));
}

static int valid_session(ZxRuntime *r, ZxValue state, ZxValue bound) {
  ZxRoots root = {r->roots, &bound, 1};
  r->roots = &root;
  ZxValue now = method_call(r, state, "now", NULL);
  int valid = zx_mesh_session_valid(r, zx_mesh_field(r, bound, "value"), now);
  r->roots = root.parent;
  return valid;
}

static ZxValue finish_request(ZxRuntime *r, ZxValue state, ZxValue result) {
  ZxRoots root = {r->roots, &result, 1};
  r->roots = &root;
  ZxValue id = zx_mesh_field(r, state, "id"), login = zx_mesh_field(r, state, "login");
  if (zx_truth(id)) {
    transport(r, state, "cancel", id);
    set(r, state, "id", zx_number(0));
  }
  if (login.type != ZX_VOID) {
    method_call(r, login, "cancel", NULL);
    set(r, state, "login", zx_void());
  }
  set(r, state, "body", zx_void());
  set(r, state, "twoFactor", zx_void());
  set(r, state, "sign", zx_void());
  set(r, state, "used", zx_void());
  set(r, state, "final", result);
  r->roots = root.parent;
  return result;
}

static ZxValue request_error(ZxRuntime *r, ZxValue state, const char *error) {
  return finish_request(r, state, status_error(r, error));
}

static int valid_id(ZxValue id) {
  return id.type == ZX_NUMBER && id.number >= 1 && id.number <= 2147483647 &&
         floor(id.number) == id.number;
}

static ZxValue send_request(ZxRuntime *r, ZxValue state, ZxValue session) {
  ZxRoots root = {r->roots, &session, 1};
  r->roots = &root;
  ZxValue result;
  if (!valid_session(r, state, session)) {
    result = request_error(r, state, "node");
  } else if (!current(r, state)) {
    result = request_error(r, state, "changed");
  } else {
    ZxValue method = zx_mesh_field(r, state, "method");
    ZxValue token = zx_mesh_field(r, zx_mesh_field(r, session, "value"), "token");
    ZxValue bearer = zx_binary(r, 0, zx_utf8(r, "Bearer "), token);
    ZxValue json = zx_utf8(r, "application/json");
    ZxValue headers[] = {header(r, "Accept", json), header(r, "Authorization", bearer),
                         header(r, "Content-Type", json)};
    ZxValue url = zx_binary(r, 0, zx_mesh_field(r, state, "origin"),
                            zx_utf8(r, "/api/v1/account/backup"));
    ZxValue body = zx_mesh_field(r, state, "body");
    size_t count = zx_mesh_text_is(method, "POST") ? 3 : 2;
    ZxValue reply =
        transport(r, state, "start",
                  request(r, url, method, zx_array(r, headers, count), body, 1024));
    set(r, state, "body", zx_void());
    ZxValue id = zx_mesh_field(r, reply, "id");
    if (!has_state(r, reply, "started") || !valid_id(id)) {
      result = request_error(r, state, "node");
    } else {
      set(r, state, "used", session);
      set(r, state, "id", id);
      result = state_result(r, "pending");
    }
  }
  r->roots = root.parent;
  return result;
}

static ZxValue poll_request_reply(ZxRuntime *r, ZxValue state, ZxValue id) {
  ZxValue reply = transport(r, state, "poll", id);
  if (has_state(r, reply, "pending")) {
    return state_result(r, "pending");
  }
  if (!has_state(r, reply, "started")) {
    set(r, state, "id", zx_number(0));
  }
  ZxRoots root = {r->roots, &reply, 1};
  r->roots = &root;
  int unchanged = current(r, state);
  r->roots = root.parent;
  if (!unchanged) {
    return request_error(r, state, "changed");
  }
  if (!has_state(r, reply, "done")) {
    return request_error(r, state, "node");
  }
  if (status_is(r, reply, 200)) {
    return finish_request(r, state,
                          read_status(r, zx_mesh_field(r, state, "method"),
                                      zx_mesh_field(r, reply, "body")));
  }
  ZxValue cache = zx_mesh_field(r, state, "cache");
  ZxValue used = zx_mesh_field(r, state, "used");
  if (status_is(r, reply, 401) && cache.type != ZX_VOID &&
      zx_truth(zx_binary(r, 6, used, zx_mesh_field(r, cache, "value")))) {
    set(r, cache, "value", zx_void());
  }
  return request_error(r, state, status_is(r, reply, 429) ? "rate-limit" : "node");
}

static ZxValue use_client(ZxRuntime *r, ZxValue state, ZxValue cache, ZxValue client) {
  if (!current(r, state)) {
    return request_error(r, state, "changed");
  }
  ZxValue origin = zx_mesh_field(r, state, "origin");
  ZxValue account = zx_mesh_field(r, state, "accountId");
  ZxValue client_id = zx_mesh_field(r, client, "id");
  ZxValue saved = zx_mesh_field(r, cache, "value");
  if (saved.type != ZX_VOID && equal_text(zx_mesh_field(r, saved, "origin"), origin) &&
      equal_text(zx_mesh_field(r, saved, "accountId"), account) &&
      equal_text(zx_mesh_field(r, saved, "clientId"), client_id) &&
      valid_session(r, state, saved)) {
    return send_request(r, state, saved);
  }
  if (cache.type != ZX_VOID) {
    set(r, cache, "value", zx_void());
  }
  ZxValue identity = zx_mesh_object(
      r, (const char *const[]){"accountId", "publicKey", "clientId", "restore"},
      (ZxValue[]){account, zx_mesh_field(r, state, "publicKey"), client_id,
                  zx_boolean(0)},
      4);
  const char *names[] = {"origin", "identity",  "sign",
                         "now",    "twoFactor", "twoFactorInBody"};
  ZxValue values[] = {origin,
                      identity,
                      zx_mesh_field(r, state, "sign"),
                      zx_mesh_field(r, state, "now"),
                      zx_mesh_field(r, state, "twoFactor"),
                      zx_boolean(1)};
  ZxValue args[] = {zx_mesh_object(r, names, values, 6),
                    zx_mesh_field(r, state, "transport")};
  ZxValue login = zx_mesh_start_login(r, zx_void(), args, 2);
  set(r, state, "login", login);
  set(r, state, "sign", zx_void());
  set(r, state, "twoFactor", zx_void());
  return state_result(r, "pending");
}

static ZxValue use_account(ZxRuntime *r, ZxValue state, ZxValue cache, ZxValue result) {
  set(r, state, "login", zx_void());
  if (!has_state(r, result, "ready")) {
    ZxValue factor = zx_mesh_field(r, result, "twoFactor");
    if (!has_state(r, result, "error") || factor.type == ZX_VOID ||
        factor.type == ZX_NULL) {
      return request_error(r, state, "node");
    }
    return finish_request(r, state,
                          zx_mesh_object(r, (const char *const[]){"state", "error"},
                                         (ZxValue[]){zx_utf8(r, "error"), factor}, 2));
  }
  if (!current(r, state)) {
    return request_error(r, state, "changed");
  }
  ZxValue session = zx_mesh_field(r, result, "session");
  if (cache.type != ZX_VOID && valid_session(r, state, session)) {
    set(r, cache, "value", session);
  }
  return send_request(r, state, session);
}

static ZxValue poll_request(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  ZxValue state = self.heap->items[0], final = zx_mesh_field(r, state, "final");
  if (final.type != ZX_VOID) {
    return final;
  }
  int origin = zx_truth(zx_mesh_field(r, state, "origin"));
  if (!origin || !current(r, state)) {
    return request_error(r, state, origin ? "changed" : "node");
  }
  ZxValue id = zx_mesh_field(r, state, "id");
  if (zx_truth(id)) {
    return poll_request_reply(r, state, id);
  }
  ZxValue cache = zx_mesh_field(r, state, "cache"),
          login = zx_mesh_field(r, state, "login");
  ZxValue reply = login.type == ZX_VOID ? method_call(r, state, "client", NULL)
                                        : method_call(r, login, "poll", NULL);
  ZxRoots root = {r->roots, &reply, 1};
  r->roots = &root;
  ZxValue result;
  if (login.type == ZX_VOID) {
    if (has_state(r, reply, "error")) {
      result = finish_request(r, state, reply);
    } else if (has_state(r, reply, "ready")) {
      result = use_client(r, state, cache, reply);
    } else {
      result = state_result(r, "pending");
    }
  } else {
    result = has_state(r, reply, "pending") ? state_result(r, "pending")
                                            : use_account(r, state, cache, reply);
  }
  r->roots = root.parent;
  return result;
}

static ZxValue cancel_request(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  ZxValue state = self.heap->items[0], final = zx_mesh_field(r, state, "final");
  return final.type == ZX_VOID ? finish_request(r, state, state_result(r, "cancelled"))
                               : final;
}

static ZxValue start_request(ZxRuntime *r, ZxValue auth, ZxValue method, ZxValue body,
                             ZxValue adapter) {
  ZxValue keys = zx_mesh_field(r, auth, "keys");
  ZxValue signer_args[] = {keys, zx_mesh_field(r, auth, "provider")};
  ZxValue sign = zx_mesh_account_signer(r, zx_void(), signer_args, 2);
  const char *fields[] = {"origin", "accountId", "publicKey", "current", "now",
                          "client", "cache",     "method",    "body",    "twoFactor",
                          "sign",   "transport", "id"};
  ZxValue values[] = {zx_mesh_node_origin(r, zx_mesh_field(r, auth, "origin")),
                      zx_mesh_field(r, keys, "accountId"),
                      zx_mesh_field(r, keys, "publicKey"),
                      zx_mesh_field(r, auth, "current"),
                      zx_mesh_field(r, auth, "now"),
                      zx_mesh_field(r, auth, "client"),
                      zx_mesh_field(r, auth, "session"),
                      method,
                      body,
                      zx_mesh_field(r, auth, "twoFactor"),
                      sign,
                      adapter,
                      zx_number(0)};
  return operation(r, zx_mesh_object(r, fields, values, 13), poll_request,
                   cancel_request);
}

static ZxValue backup_request(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (n < 3) {
    return zx_void();
  }
  ZxValue method = zx_mesh_field(r, a[1], "method");
  ZxValue body =
      zx_mesh_text_is(method, "POST") ? zx_mesh_field(r, a[1], "body") : zx_utf8(r, "");
  return start_request(r, a[0], method, body, a[2]);
}

static ZxValue saved_result(ZxRuntime *r, ZxValue result) {
  return has_state(r, result, "ready") ? state_result(r, "saved") : result;
}

static ZxValue poll_save(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  return saved_result(r, method_call(r, self.heap->items[0], "poll", NULL));
}

static ZxValue cancel_save(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  return saved_result(r, method_call(r, self.heap->items[0], "cancel", NULL));
}

static ZxValue save_format_error(ZxRuntime *r, ZxValue self, const ZxValue *a,
                                 size_t n) {
  (void)r;
  (void)a;
  (void)n;
  return self.heap->items[0];
}

static ZxValue start_save(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  if (n < 2) {
    return zx_void();
  }
  ZxValue body =
      save_body(r, zx_mesh_field(r, a[0], "text"), zx_mesh_field(r, a[0], "verifier"));
  if (body.type == ZX_VOID) {
    return operation(r, status_error(r, "format"), save_format_error,
                     save_format_error);
  }
  return operation(r, start_request(r, a[0], zx_utf8(r, "POST"), body, a[1]), poll_save,
                   cancel_save);
}

void zx_entity_register_backup_wire(ZxRuntime *r) {
  zx_register_native(r, "entity.startOnlineBackupOpen", start_open);
  zx_register_native(r, "entity.startOnlineBackupSave", start_save);
  zx_register_native(r, "entity.startBackupRequest", backup_request);
}
