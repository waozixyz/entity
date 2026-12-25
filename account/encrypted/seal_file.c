#include "encryption.h"
#include "ziran_crypto.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef __EMSCRIPTEN__
#include <pthread.h>
#endif

enum { CHUNK_LIMIT = 8388608, TAG_SIZE = 16, NONCE_SIZE = 12, HASH_TEXT = 65 };

typedef struct {
  uint8_t key[32];
  char *aad, *source, *target;
  size_t aad_length, size;
  char expected[HASH_TEXT], address[HASH_TEXT];
  int done, ok;
#ifndef __EMSCRIPTEN__
  int running;
  pthread_t thread;
  pthread_mutex_t mutex;
#endif
} Sealing;

static void hash_text(const uint8_t *bytes, size_t size, char out[HASH_TEXT]) {
  uint8_t digest[32];
  ZxCryptoBytes content = {bytes, size};
  zx_crypto_digest(ZX_CRYPTO_SHA256, &content, 1, digest);
  zx_hex_encode(digest, out, sizeof digest);
  out[HASH_TEXT - 1] = 0;
}

static uint8_t *read_content(const char *path, size_t *size) {
  FILE *file = fopen(path, "rb");
  uint8_t *bytes = file ? malloc(CHUNK_LIMIT + 1) : NULL;
  *size = bytes ? fread(bytes, 1, CHUNK_LIMIT + 1, file) : 0;
  int whole = *size && *size <= CHUNK_LIMIT && !ferror(file);
  if (file) {
    fclose(file);
  }
  if (!whole) {
    free(bytes);
    return NULL;
  }
  return bytes;
}

static int write_content(const char *path, const uint8_t *bytes, size_t size) {
  FILE *file = fopen(path, "wb");
  if (!file) {
    return 0;
  }
  int written = fwrite(bytes, 1, size, file) == size;
  return !fclose(file) && written;
}

/* The key belongs to this content alone, so its nonce is zero and the same picture
 * always becomes the same blob. */
static int seal(Sealing *s) {
  static const uint8_t nonce[NONCE_SIZE] = {0};
  size_t size = 0;
  uint8_t *plain = read_content(s->source, &size), *sealed = NULL;
  char hash[HASH_TEXT];
  int ok = 0;
  if (plain) {
    if (s->expected[0]) {
      hash_text(plain, size, hash);
    }
    sealed =
        s->expected[0] && strcmp(hash, s->expected) ? NULL : malloc(size + TAG_SIZE);
  }
  if (sealed) {
    zx_crypto_seal(s->key, (ZxCryptoBytes){nonce, sizeof nonce},
                   (ZxCryptoBytes){plain, size},
                   (ZxCryptoBytes){(const uint8_t *)s->aad, s->aad_length}, sealed);
    s->size = size + TAG_SIZE;
    hash_text(sealed, s->size, s->address);
    ok = write_content(s->target, sealed, s->size);
  }
  zx_crypto_clear(s->key, sizeof s->key);
  free(plain);
  free(sealed);
  return ok;
}

#ifndef __EMSCRIPTEN__
static void *work(void *opaque) {
  Sealing *s = opaque;
  int ok = seal(s);
  pthread_mutex_lock(&s->mutex);
  s->ok = ok;
  s->done = 1;
  pthread_mutex_unlock(&s->mutex);
  return NULL;
}
#endif

static void destroy(void *opaque) {
  Sealing *s = opaque;
#ifndef __EMSCRIPTEN__
  if (s->running) {
    pthread_join(s->thread, NULL);
  }
  pthread_mutex_destroy(&s->mutex);
#endif
  zx_crypto_clear(s->key, sizeof s->key);
  free(s->aad);
  free(s->source);
  free(s->target);
  free(s);
}

static const ZxClass sealing_class = {.name = "file sealing", .finalize = destroy};

static ZxValue state(ZxRuntime *r, const char *name) {
  const char *names[] = {"state"};
  ZxValue values[] = {zx_utf8(r, name)};
  return zx_mesh_object(r, names, values, 1);
}

static ZxValue poll(ZxRuntime *r, ZxValue self, const ZxValue *a, size_t n) {
  (void)a;
  (void)n;
  Sealing *s = zx_userdata_data(self.heap->items[0], &sealing_class);
#ifndef __EMSCRIPTEN__
  pthread_mutex_lock(&s->mutex);
  int done = s->done;
  pthread_mutex_unlock(&s->mutex);
#else
  int done = s->done;
#endif
  if (!done) {
    return state(r, "pending");
  }
  if (!s->ok) {
    return state(r, "failed");
  }
  const char *names[] = {"state", "address", "size"};
  ZxValue values[] = {zx_utf8(r, "sealed"), zx_utf8(r, s->address),
                      zx_number((double)s->size)};
  return zx_mesh_object(r, names, values, 3);
}

ZxValue zx_entity_seal_file(ZxRuntime *r, const uint8_t key[32], ZxValue aad,
                            const char *hash, ZxValue source, ZxValue target) {
  Sealing *s = calloc(1, sizeof *s);
  if (!s) {
    zx_error("cannot seal a file");
  }
#ifndef __EMSCRIPTEN__
  if (pthread_mutex_init(&s->mutex, NULL)) {
    free(s);
    zx_error("cannot seal a file");
  }
#endif
  memcpy(s->key, key, sizeof s->key);
  snprintf(s->expected, sizeof s->expected, "%s", hash ? hash : "");
  s->aad = zx_to_utf8_bytes(r, aad, &s->aad_length);
  s->source = zx_to_utf8(r, source);
  s->target = zx_to_utf8(r, target);
  ZxValue held = zx_userdata(r, &sealing_class, s, zx_void());
#ifndef __EMSCRIPTEN__
  s->running = !pthread_create(&s->thread, NULL, work, s);
  s->done = !s->running;
#else
  s->ok = seal(s);
  s->done = 1;
#endif
  return zx_native_closure(r, poll, &held, 1);
}
