#include "inbe.h"
#include "json-wire.h"
#include "zx/json.h"
#include <math.h>

enum { RANDOM_ID = 26, DATE_NOW = 18, RETRY_DELAY = 5000, IDLE_DELAY = 15000 };

static ZxValue get(ZxRuntime *r, ZxValue state, const char *name) {
  return zx_get(r, state, zx_utf8(r, name));
}

static void set(ZxRuntime *r, ZxValue state, const char *name, ZxValue value) {
  zx_set(r, state, zx_utf8(r, name), value);
}

static int defined(ZxRuntime *r, ZxValue state, const char *name) {
  return get(r, state, name).type != ZX_VOID;
}

static ZxValue invoke(ZxRuntime *r, ZxValue object, const char *name,
                      const ZxValue *args, size_t count) {
  return zx_call(r, get(r, object, name), args, count);
}

static ZxValue builtin(ZxRuntime *r, unsigned id) {
  return zx_call(r, zx_builtin(r, id), NULL, 0);
}

static ZxValue now(ZxRuntime *r, ZxValue state) {
  return zx_call(r, get(r, state, "now"), NULL, 0);
}

static int text_is(ZxValue value, const char *text) {
  return zx_mesh_text_is(value, text);
}

static int number_is(ZxValue value, double number) {
  return value.type == ZX_NUMBER && value.number == number;
}

static void clear(ZxValue bytes) {
  for (size_t i = 0; bytes.type == ZX_ARRAY && i < bytes.heap->length; i++) {
    bytes.heap->items[i] = zx_number(0);
  }
}

static ZxValue nonce(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  (void)args;
  (void)n;
  ZxValue entropy = builtin(r, RANDOM_ID);
  if (!zx_mesh_hex(entropy, 32)) {
    return zx_void();
  }
  uint8_t bytes[12];
  zx_hex_decode(entropy.heap->text, bytes, sizeof bytes);
  ZxValue values[12];
  for (size_t i = 0; i < 12; i++) {
    values[i] = zx_number(bytes[i]);
  }
  return zx_array(r, values, 12);
}

static ZxValue random_pair(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)self;
  (void)args;
  (void)n;
  ZxValue first = builtin(r, RANDOM_ID);
  ZxRoots root = {r->roots, &first, 1};
  r->roots = &root;
  ZxValue second = builtin(r, RANDOM_ID);
  r->roots = root.parent;
  return zx_binary(r, 0, first, second);
}

static ZxValue nothing(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)r;
  (void)self;
  (void)args;
  (void)n;
  return zx_void();
}

static ZxValue encryption_key(ZxRuntime *r, ZxValue keys) {
  ZxValue text = get(r, keys, "privateKey");
  if (text.type != ZX_STRING) {
    zx_error("bytes.decodeHex requires a string");
  }
  size_t size = text.heap->length / 2;
  if (text.heap->length % 2 || !zx_hex_valid(text.heap->text, text.heap->length)) {
    return zx_void();
  }
  ZxValue secret = zx_array(r, NULL, 0);
  ZxRoots root = {r->roots, &secret, 1};
  r->roots = &root;
  for (size_t i = 0; i < size; i++) {
    int high = zx_hex_digit(text.heap->text[2 * i]),
        low = zx_hex_digit(text.heap->text[2 * i + 1]);
    zx_set(r, secret, zx_number((double)i), zx_number(high * 16 + low));
  }
  ZxValue key = zx_entity_inbe_record_key(r, zx_void(), &secret, 1);
  clear(secret);
  r->roots = root.parent;
  return key;
}

static void cancel(ZxRuntime *r, ZxValue state) {
  if (defined(r, state, "authenticating")) {
    invoke(r, get(r, state, "authenticating"), "cancel", NULL, 0);
  }
  if (defined(r, state, "operation")) {
    invoke(r, get(r, state, "operation"), "cancel", NULL, 0);
  }
  set(r, state, "authenticating", zx_void());
  set(r, state, "operation", zx_void());
  set(r, state, "exchange", zx_void());
  set(r, state, "pageDelay", zx_number(0));
  set(r, state, "finishing", zx_boolean(0));
}

static void stop(ZxRuntime *r, ZxValue state) {
  cancel(r, state);
  ZxValue blobs = get(r, state, "blobOperations");
  for (size_t i = 0; blobs.type == ZX_ARRAY && i < blobs.heap->length; i++) {
    ZxValue operation = zx_get(r, blobs, zx_number((double)i));
    if (operation.type != ZX_VOID) {
      invoke(r, operation, "cancel", NULL, 0);
      zx_set(r, blobs, zx_number((double)i), zx_void());
    }
  }
  set(r, state, "stopped", zx_boolean(1));
  if (defined(r, state, "device")) {
    invoke(r, get(r, state, "device"), "release", NULL, 0);
  }
  set(r, state, "session", zx_void());
  set(r, state, "registered", zx_void());
  clear(get(r, state, "key"));
  set(r, state, "key", zx_void());
  set(r, state, "sign", zx_native_closure(r, nothing, NULL, 0));
}

static void retry(ZxRuntime *r, ZxValue state, double at) {
  cancel(r, state);
  set(r, state, "uploading", zx_boolean(0));
  set(r, state, "nextRun", zx_number(at + RETRY_DELAY));
  ZxValue flags[] = {zx_boolean(1), zx_boolean(0)};
  zx_call(r, get(r, state, "change"), flags, 2);
}

static ZxValue device_keys(ZxRuntime *r, ZxValue state) {
  return get(r, get(r, state, "deps"), "deviceKeys");
}

static ZxValue read_document(ZxRuntime *r, ZxValue state, const char *name) {
  ZxValue key = zx_utf8(r, name);
  return invoke(r, get(r, state, "storage"), "read", &key, 1);
}

static ZxValue device_identity(ZxRuntime *r, ZxValue state) {
  ZxValue held[3] = {get(r, state, "identityWrite"), zx_void(), zx_void()};
  ZxRoots root = {r->roots, held, 3};
  r->roots = &root;
  ZxValue result = zx_void();
  if (held[0].type != ZX_VOID) {
    if (zx_truth(invoke(r, held[0], "done", NULL, 0)) ||
        zx_truth(invoke(r, held[0], "conflict", NULL, 0))) {
      set(r, state, "identityWrite", zx_void());
      held[1] = read_document(r, state, "device.mldsa44.key");
      if (zx_truth(get(r, held[1], "ok")) && !zx_truth(get(r, held[1], "missing"))) {
        ZxValue args[] = {get(r, held[1], "text"), device_keys(r, state)};
        held[2] = zx_mesh_read_device_key(r, zx_void(), args, 2);
        if (zx_truth(get(r, held[2], "ok"))) {
          result = get(r, held[2], "identity");
        }
      }
    } else if (zx_truth(invoke(r, held[0], "failed", NULL, 0))) {
      set(r, state, "identityWrite", zx_void());
    }
    goto done;
  }
  held[1] = read_document(r, state, "device.mldsa44.key");
  if (!zx_truth(get(r, held[1], "ok"))) {
    goto done;
  }
  int missing = zx_truth(get(r, held[1], "missing"));
  if (missing) {
    ZxValue provider = device_keys(r, state);
    held[2] = zx_mesh_create_device(r, zx_void(), &provider, 1);
  } else {
    ZxValue args[] = {get(r, held[1], "text"), device_keys(r, state)};
    held[2] = zx_mesh_read_device_key(r, zx_void(), args, 2);
  }
  if (!zx_truth(get(r, held[2], "ok"))) {
    goto done;
  }
  held[2] = get(r, held[2], "identity");
  if (!missing) {
    result = held[2];
    goto done;
  }
  ZxValue private_key = invoke(r, held[2], "exportPrivateKey", NULL, 0);
  if (private_key.type == ZX_VOID) {
    invoke(r, held[2], "release", NULL, 0);
    goto done;
  }
  const char *condition_keys[] = {"missing"};
  ZxValue condition_values[] = {zx_boolean(1)};
  ZxValue args[] = {zx_utf8(r, "device.mldsa44.key"), private_key,
                    zx_mesh_object(r, condition_keys, condition_values, 1)};
  held[0] = invoke(r, get(r, state, "storage"), "writeIf", args, 3);
  if (held[0].type == ZX_VOID) {
    invoke(r, held[2], "release", NULL, 0);
    goto done;
  }
  if (zx_truth(invoke(r, held[0], "done", NULL, 0))) {
    result = held[2];
    goto done;
  }
  if (zx_truth(invoke(r, held[0], "failed", NULL, 0))) {
    invoke(r, held[2], "release", NULL, 0);
    goto done;
  }
  set(r, state, "identityWrite", held[0]);
  invoke(r, held[2], "release", NULL, 0);
done:
  r->roots = root.parent;
  return result;
}

/* Keep the smaller limit on this account's exchange only. The store must
 * select a fresh prefix so finish() can never acknowledge an unsent record. */
static void reduce_upload(ZxRuntime *r, ZxValue state) {
  ZxValue count = get(r, state, "writeCount");
  if (count.type == ZX_NUMBER && count.number > 1 &&
      count.number <= get(r, state, "uploadLimit").number) {
    set(r, state, "uploadLimit", zx_number(floor(count.number / 2)));
  }
}

static void send_page(ZxRuntime *r, ZxValue state, double at) {
  if (!defined(r, state, "exchange") || !defined(r, state, "client") ||
      !defined(r, state, "session") || !defined(r, state, "device") ||
      !defined(r, state, "key")) {
    retry(r, state, at);
    return;
  }
  ZxValue held[2] = {invoke(r, get(r, state, "exchange"), "request", NULL, 0),
                     zx_void()};
  ZxRoots root = {r->roots, held, 2};
  r->roots = &root;
  set(r, state, "writeCount", get(r, get(r, held[0], "writes"), "length"));
  ZxValue args[] = {held[0],
                    get(r, state, "accountId"),
                    get(r, state, "client"),
                    get(r, state, "key"),
                    zx_native_closure(r, nonce, NULL, 0),
                    get(r, state, "policy")};
  held[1] =
      zx_entity_inbe_seal_request(r, args, get(r, get(r, state, "deps"), "formatUtc"));
  if (held[1].type == ZX_VOID) {
    reduce_upload(r, state);
    r->roots = root.parent;
    retry(r, state, at);
    return;
  }
  set(r, state, "cursor", get(r, held[0], "cursor"));
  set(r, state, "since", get(r, held[0], "since"));
  const char *account_keys[] = {"accountId", "clientId"};
  ZxValue account_values[] = {get(r, state, "accountId"), get(r, state, "client")};
  const char *keys[] = {"origin", "account", "appId",  "session", "device",
                        "sign",   "now",     "random", "body",    "registered"};
  ZxValue values[] = {get(r, state, "origin"),
                      zx_mesh_object(r, account_keys, account_values, 2),
                      zx_utf8(r, "inbe"),
                      get(r, state, "session"),
                      get(r, get(r, state, "device"), "device"),
                      get(r, state, "sign"),
                      get(r, state, "now"),
                      zx_native_closure(r, random_pair, NULL, 0),
                      held[1],
                      get(r, state, "registered")};
  ZxValue options = zx_mesh_object(r, keys, values, 10);
  ZxValue writes = get(r, held[0], "writes");
  ZxValue request[] = {options, zx_boolean(writes.type == ZX_ARRAY && !writes.heap->length)};
  ZxValue operation = zx_call(r, get(r, get(r, state, "deps"), "records"), request, 2);
  set(r, state, "operation", operation);
  r->roots = root.parent;
}

static int session_current(ZxRuntime *r, ZxValue state) {
  ZxValue session = get(r, state, "session");
  if (session.type == ZX_VOID) {
    return 0;
  }
  ZxValue held = get(r, session, "value");
  ZxRoots root = {r->roots, &held, 1};
  r->roots = &root;
  ZxValue time = now(r, state);
  r->roots = root.parent;
  return zx_mesh_session_valid(r, held, time);
}

static void start(ZxRuntime *r, ZxValue state, double at) {
  if (!defined(r, state, "client")) {
    ZxValue result = invoke(r, get(r, state, "clientRecord"), "poll", NULL, 0);
    ZxValue phase = get(r, result, "state");
    set(r, state, "clientWaiting", zx_boolean(text_is(phase, "pending")));
    if (text_is(phase, "ready")) {
      set(r, state, "client", get(r, result, "id"));
    }
  }
  if (!defined(r, state, "device")) {
    set(r, state, "device", device_identity(r, state));
  }
  if (!defined(r, state, "client") || !defined(r, state, "device") ||
      !defined(r, state, "key")) {
    if (zx_truth(get(r, state, "clientWaiting")) ||
        defined(r, state, "identityWrite")) {
      set(r, state, "nextRun", zx_number(at));
    } else {
      retry(r, state, at);
    }
    return;
  }
  if (!session_current(r, state)) {
    set(r, state, "session", zx_void());
    set(r, state, "registered", zx_void());
    const char *identity_keys[] = {"accountId", "publicKey", "clientId", "restore"};
    ZxValue identity_values[] = {get(r, state, "accountId"), get(r, state, "publicKey"),
                                 get(r, state, "client"), zx_boolean(0)};
    const char *keys[] = {"origin", "identity", "sign", "now"};
    ZxValue values[] = {get(r, state, "origin"),
                        zx_mesh_object(r, identity_keys, identity_values, 4),
                        get(r, state, "sign"), get(r, state, "now")};
    ZxValue options = zx_mesh_object(r, keys, values, 4);
    ZxValue login = zx_call(r, get(r, get(r, state, "deps"), "login"), &options, 1);
    set(r, state, "authenticating", login);
    return;
  }
  /* A continuation has no writes. Keep its validated pages across a
   * transport interruption, including when the login needed renewing. */
  if (defined(r, state, "exchange")) {
    send_page(r, state, at);
    return;
  }
  ZxValue args[] = {get(r, state, "uploading"), get(r, state, "uploadLimit")};
  ZxValue pending = invoke(r, get(r, state, "store"), "startSync", args, 2);
  set(r, state, "exchange", get(r, pending, "exchange"));
  set(r, state, "requested", zx_boolean(0));
  send_page(r, state, at);
}

static void finish_exchange(ZxRuntime *r, ZxValue state, double at) {
  if (!defined(r, state, "exchange")) {
    retry(r, state, at);
    return;
  }
  ZxValue outcome = invoke(r, get(r, state, "exchange"), "finish", NULL, 0);
  if (text_is(outcome, "pending")) {
    return;
  }
  set(r, state, "finishing", zx_boolean(0));
  if (!text_is(outcome, "ok")) {
    retry(r, state, at);
    return;
  }
  cancel(r, state);
  ZxValue limit = zx_number(1);
  ZxValue pending = invoke(r, get(r, state, "store"), "uploads", &limit, 1);
  if (!text_is(get(r, pending, "status"), "ok")) {
    retry(r, state, at);
    return;
  }
  ZxValue count = get(r, get(r, pending, "writes"), "length");
  int uploading = !number_is(count, 0);
  set(r, state, "uploading", zx_boolean(uploading));
  int soon = uploading || zx_truth(get(r, state, "requested"));
  set(r, state, "nextRun", zx_number(soon ? at : at + IDLE_DELAY));
  ZxValue flags[] = {zx_boolean(0), zx_boolean(1)};
  zx_call(r, get(r, state, "change"), flags, 2);
}

static void poll_page(ZxRuntime *r, ZxValue state, double at) {
  if (!defined(r, state, "operation") || !defined(r, state, "exchange") ||
      !defined(r, state, "key")) {
    retry(r, state, at);
    return;
  }
  ZxValue reply = invoke(r, get(r, state, "operation"), "poll", NULL, 0);
  ZxValue phase = get(r, reply, "state");
  if (text_is(phase, "pending")) {
    return;
  }
  if (!text_is(phase, "ready") || !number_is(get(r, reply, "status"), 200)) {
    ZxValue cursor = get(r, state, "cursor"), transport = get(r, reply, "transport");
    if (text_is(phase, "error") && number_is(get(r, reply, "code"), 6) &&
        cursor.type == ZX_STRING && cursor.heap->length &&
        transport.type == ZX_STRING && transport.heap->length) {
      /* Retry only the interrupted download. Never replay a write or retain
       * a rejected/decryption-failed page. Keep backoff scoped to this cursor. */
      double delay = get(r, state, "pageDelay").number;
      delay = delay <= 0 ? RETRY_DELAY : fmin(60000, delay * 2);
      set(r, state, "pageDelay", zx_number(delay));
      set(r, state, "operation", zx_void());
      set(r, state, "nextRun", zx_number(at + delay));
      return;
    }
    /* Mesh marks non-transient refusals with an empty transport. Keep the
     * existing backoff and refresh before preparing any further writes. */
    if (text_is(phase, "error") && number_is(get(r, reply, "code"), 6) &&
        text_is(transport, "")) {
      reduce_upload(r, state);
    }
    if (text_is(phase, "error") && number_is(get(r, reply, "code"), 7)) {
      set(r, state, "session", zx_void());
      set(r, state, "registered", zx_void());
    }
    retry(r, state, at);
    return;
  }
  ZxValue registration = get(r, reply, "registration");
  set(r, state, "registered", registration.type == ZX_NULL ? zx_void() : registration);
  ZxValue page = zx_entity_inbe_open_page(r, get(r, reply, "body"), get(r, state, "key"),
                                        get(r, state, "policy"),
                                        get(r, get(r, state, "deps"), "parseRfc3339"));
  if (page.type == ZX_VOID) {
    retry(r, state, at);
    return;
  }
  ZxRoots root = {r->roots, &page, 1};
  r->roots = &root;
  ZxValue args[] = {get(r, state, "cursor"), page};
  int staged = text_is(invoke(r, get(r, state, "exchange"), "stage", args, 2), "ok");
  ZxValue cursor = get(r, page, "cursor");
  int more = cursor.type == ZX_STRING && cursor.heap->length;
  ZxValue progress = get(r, get(r, state, "policy"), "progress");
  if (staged && more && progress.type != ZX_VOID) {
    /* Only report a validated cursor, relative to this replica's starting
     * version. Completion is signalled after the durable write, never earlier. */
    ZiranJsonHostResult read = ziran_json_host_read(r, cursor);
    ZxValue position = read.error ? zx_void() : read.value;
    double through = get(r, position, "version").number;
    double since = get(r, state, "since").number;
    double end = get(r, page, "version").number;
    if (end > since && through >= since && through <= end) {
      ZxValue percent = zx_number(fmin(99, floor(100 * (through - since) / (end - since))));
      zx_call(r, progress, &percent, 1);
    }
  }
  r->roots = root.parent;
  if (!staged) {
    retry(r, state, at);
    return;
  }
  set(r, state, "pageDelay", zx_number(0));
  if (more) {
    send_page(r, state, at);
    return;
  }
  set(r, state, "finishing", zx_boolean(1));
  finish_exchange(r, state, at);
}

static ZxValue frame(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)args;
  (void)n;
  ZxValue state = self.heap->items[0];
  if (zx_truth(get(r, state, "stopped"))) {
    return zx_void();
  }
  if (!zx_truth(zx_call(r, get(r, state, "current"), NULL, 0))) {
    stop(r, state);
    return zx_void();
  }
  double at = builtin(r, DATE_NOW).number;
  if (defined(r, state, "authenticating")) {
    ZxValue reply = invoke(r, get(r, state, "authenticating"), "poll", NULL, 0);
    ZxValue phase = get(r, reply, "state");
    if (text_is(phase, "ready")) {
      set(r, state, "session", get(r, reply, "session"));
      set(r, state, "authenticating", zx_void());
      start(r, state, at);
    } else if (!text_is(phase, "pending")) {
      retry(r, state, at);
    }
  } else if (zx_truth(get(r, state, "finishing"))) {
    finish_exchange(r, state, at);
  } else if (defined(r, state, "operation")) {
    poll_page(r, state, at);
  } else if (at >= get(r, state, "nextRun").number) {
    start(r, state, at);
  }
  return zx_void();
}

/* When frame() has work again, in Date.now() milliseconds; 0 is every frame. */
static ZxValue due(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)args;
  (void)n;
  ZxValue state = self.heap->items[0];
  if (zx_truth(get(r, state, "stopped"))) {
    return zx_number(INFINITY);
  }
  int busy = defined(r, state, "authenticating") || defined(r, state, "operation") ||
             zx_truth(get(r, state, "finishing"));
  return busy ? zx_number(0) : get(r, state, "nextRun");
}

static ZxValue request(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)args;
  (void)n;
  ZxValue state = self.heap->items[0];
  set(r, state, "requested", zx_boolean(1));
  if (!defined(r, state, "authenticating") && !defined(r, state, "operation") &&
      !defined(r, state, "exchange")) {
    set(r, state, "nextRun", zx_number(0));
  }
  return zx_void();
}

static ZxValue stop_sync(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)args;
  (void)n;
  stop(r, self.heap->items[0]);
  return zx_void();
}

static ZxValue active_session(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t n) {
  (void)args;
  (void)n;
  ZxValue state = self.heap->items[0];
  if (zx_truth(get(r, state, "stopped")) ||
      !zx_truth(zx_call(r, get(r, state, "current"), NULL, 0)) ||
      !session_current(r, state)) {
    return zx_void();
  }
  return get(r, state, "session");
}

static void forget_blob(ZxRuntime *r, ZxValue state, ZxValue operation) {
  ZxValue blobs = get(r, state, "blobOperations");
  for (size_t i = 0; i < blobs.heap->length; i++) {
    ZxValue item = zx_get(r, blobs, zx_number((double)i));
    if (item.type == operation.type && item.heap == operation.heap) {
      zx_set(r, blobs, zx_number((double)i), zx_void());
      break;
    }
  }
}

static ZxValue poll_blob(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)args;
  (void)n;
  ZxValue state = self.heap->items[0], operation = self.heap->items[1];
  if (zx_truth(get(r, state, "stopped")) ||
      !zx_truth(zx_call(r, get(r, state, "current"), NULL, 0)) ||
      !session_current(r, state)) {
    invoke(r, operation, "cancel", NULL, 0);
    forget_blob(r, state, operation);
    const char *keys[] = {"state"};
    ZxValue values[] = {zx_utf8(r, "cancelled")};
    return zx_mesh_object(r, keys, values, 1);
  }
  ZxValue result = invoke(r, operation, "poll", NULL, 0);
  if (!text_is(get(r, result, "state"), "pending")) {
    forget_blob(r, state, operation);
  }
  return result;
}

static ZxValue cancel_blob(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)args;
  (void)n;
  ZxValue operation = self.heap->items[1];
  ZxValue result = invoke(r, operation, "cancel", NULL, 0);
  forget_blob(r, self.heap->items[0], operation);
  return result;
}

static ZxValue authorize_blob(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t n) {
  ZxValue state = self.heap->items[0];
  ZxValue session = active_session(r, self, NULL, 0);
  if (session.type == ZX_VOID || !defined(r, state, "device") ||
      !defined(r, state, "client")) {
    return zx_void();
  }
  ZxValue app = n ? args[0] : zx_void(), address = n > 1 ? args[1] : zx_void();
  /* Without an action the blob is read. */
  ZxValue action = n > 2 ? args[2] : zx_void();
  int storing = text_is(action, "store"), trashing = text_is(action, "trash"),
      moving = trashing || text_is(action, "restore");
  ZxValue held[2] = {zx_utf8(r, ""), zx_void()};
  ZxRoots root = {r->roots, held, 2};
  r->roots = &root;
  if ((text_is(app, "entity") || text_is(app, "inbe")) &&
      zx_mesh_lower_hex(address, 64)) {
    held[0] = zx_binary(r, 0, zx_utf8(r, "/api/v1/blobs/"), app);
    held[0] = zx_binary(r, 0, held[0], zx_utf8(r, "/"));
    held[0] = zx_binary(r, 0, held[0], address);
    if (moving) {
      held[0] =
          zx_binary(r, 0, held[0], zx_utf8(r, trashing ? "/trash" : "/restore"));
    }
  }
  const char *account_keys[] = {"accountId", "clientId"};
  ZxValue account_values[] = {get(r, state, "accountId"), get(r, state, "client")};
  const char *keys[] = {"origin", "account", "appId",  "session", "device",
                        "sign",   "now",     "random", "path"};
  ZxValue values[] = {get(r, state, "origin"),
                      zx_mesh_object(r, account_keys, account_values, 2),
                      zx_utf8(r, "inbe"),
                      session,
                      get(r, get(r, state, "device"), "device"),
                      get(r, state, "sign"),
                      get(r, state, "now"),
                      zx_native_closure(r, random_pair, NULL, 0),
                      held[0]};
  held[0] = zx_mesh_object(r, keys, values, 9);
  if (storing || moving) {
    set(r, held[0], "method", zx_utf8(r, storing ? "PUT" : "POST"));
  }
  if (storing) {
    set(r, held[0], "bodySha256", address);
  }
  held[1] = zx_mesh_start_blob_authorization(
      r, held[0], get(r, get(r, state, "deps"), "blobTransport"));
  ZxValue blobs = get(r, state, "blobOperations");
  size_t index = 0;
  while (index < blobs.heap->length &&
         zx_get(r, blobs, zx_number((double)index)).type != ZX_VOID) {
    index++;
  }
  zx_set(r, blobs, zx_number((double)index), held[1]);
  ZxValue captured[] = {state, held[1]};
  const char *methods[] = {"poll", "cancel"};
  ZxValue functions[] = {zx_native_closure(r, poll_blob, captured, 2),
                         zx_native_closure(r, cancel_blob, captured, 2)};
  ZxValue result = zx_mesh_object(r, methods, functions, 2);
  r->roots = root.parent;
  return result;
}

static ZxValue account_sync(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)self;
  ZxValue args[8];
  for (size_t i = 0; i < 8; i++) {
    args[i] = i < n ? a[i] : zx_void();
  }
  ZxValue keys = args[1], deps = args[7];
  const char *names[] = {"origin",    "storage",      "store",     "current",
                         "change",    "policy",       "deps",      "clientRecord",
                         "now",       "accountId",    "publicKey", "cursor",
                         "stopped",   "nextRun",      "uploading", "requested",
                         "finishing", "clientWaiting"};
  ZxValue values[] = {args[0],
                      args[2],
                      args[3],
                      args[4],
                      args[5],
                      args[6],
                      deps,
                      get(r, deps, "clientRecord"),
                      get(r, deps, "now"),
                      get(r, keys, "accountId"),
                      get(r, keys, "publicKey"),
                      zx_utf8(r, ""),
                      zx_boolean(0),
                      zx_number(0),
                      zx_boolean(0),
                      zx_boolean(0),
                      zx_boolean(0),
                      zx_boolean(0)};
  ZxValue state = zx_mesh_object(r, names, values, sizeof values / sizeof *values);
  ZxRoots root = {r->roots, &state, 1};
  r->roots = &root;
  set(r, state, "uploadLimit", zx_number(INBE_UPLOAD_RECORDS));
  set(r, state, "blobOperations", zx_array(r, NULL, 0));
  set(r, state, "key", encryption_key(r, keys));
  ZxValue signer_args[] = {keys, get(r, deps, "accountKeys")};
  set(r, state, "sign", zx_mesh_account_signer(r, zx_void(), signer_args, 2));
  r->roots = root.parent;
  const char *methods[] = {"frame", "request", "stop", "session", "authorizeBlob",
                           "due"};
  ZxValue functions[] = {zx_native_closure(r, frame, &state, 1),
                         zx_native_closure(r, request, &state, 1),
                         zx_native_closure(r, stop_sync, &state, 1),
                         zx_native_closure(r, active_session, &state, 1),
                         zx_native_closure(r, authorize_blob, &state, 1),
                         zx_native_closure(r, due, &state, 1)};
  return zx_mesh_object(r, methods, functions, 6);
}

void zx_entity_register_inbe_sync(ZxRuntime *r) {
  zx_register_native(r, "entity.inbeAccountSync", account_sync);
}
