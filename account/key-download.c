#include "zx/runtime.h"
#include <stdlib.h>

// Firefox and Safari have no picker for saving a file. The key goes to the downloads
// there, as from any page. Its text never becomes part of an address.
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
EM_JS_DEPS(entity_download_strings, "$UTF8ToString");
// clang-format off
EM_JS(int, download_key, (const char *name, const char *text), {
  if (typeof showSaveFilePicker === 'function') {
    return 0;
  }
  const url = URL.createObjectURL(
    new Blob([UTF8ToString(text)], {type: 'application/octet-stream'}));
  const link = document.createElement('a');
  // Ziran leaves the click on such an element to the browser.
  link[Symbol.for('ziran.web.hostNode')] = true;
  link.href = url;
  link.download = UTF8ToString(name);
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
    return 1;
  } catch {
    return 0;
  } finally {
    link.remove();
    // The browser reads the file after the click has returned.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
});
// clang-format on
#endif

static ZxValue download(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t count) {
  (void)self;
  if (count != 2 || args[0].type != ZX_STRING || args[1].type != ZX_STRING) {
    zx_error("entity.downloadKey expects a name and a text");
  }
#ifdef __EMSCRIPTEN__
  char *name = zx_to_utf8(r, args[0]), *text = zx_to_utf8(r, args[1]);
  int started = download_key(name, text);
  free(name);
  free(text);
  return zx_boolean(started);
#else
  (void)r;
  return zx_boolean(0);
#endif
}

void zx_entity_download_register(ZxRuntime *r) {
  zx_register_native(r, "entity.downloadKey", download);
}
