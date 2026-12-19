#include "backup.h"

static int lower_case(uint16_t code) {
  if ((code >= 97 && code <= 122) || (code >= 223 && code <= 255 && code != 247)) {
    return 1;
  }
  if ((code >= 256 && code <= 311) || (code >= 330 && code <= 375) ||
      (code >= 1120 && code <= 1153) || (code >= 1162 && code <= 1215)) {
    return code % 2 == 1;
  }
  if ((code >= 313 && code <= 328) || (code >= 377 && code <= 382)) {
    return code % 2 == 0;
  }
  return code == 312 || code == 383 || (code >= 940 && code <= 974) ||
         (code >= 1072 && code <= 1119) || (code >= 1377 && code <= 1415) ||
         (code >= 65345 && code <= 65370);
}

static int decimal_digit(uint16_t code) {
  return (code >= 48 && code <= 57) || (code >= 1632 && code <= 1641) ||
         (code >= 1776 && code <= 1785) || (code >= 2406 && code <= 2415) ||
         (code >= 3664 && code <= 3673) || (code >= 65296 && code <= 65305);
}

// Apply the released creation policy only when making a new backup.
int zx_entity_password(ZxValue text, int creating) {
  if (text.type != ZX_STRING || !text.heap->length || text.heap->length > 511) {
    return 0;
  }
  const uint16_t *units = text.heap->text;
  size_t size = text.heap->length, bytes = 0, count = 0;
  int digit = 0, lower = 0;
  for (size_t i = 0; i < size; i++, count++) {
    uint16_t code = units[i];
    if (code >= 0xd800 && code <= 0xdbff) {
      if (++i >= size || units[i] < 0xdc00 || units[i] > 0xdfff) {
        return 0;
      }
      bytes += 4;
    } else {
      if (code >= 0xdc00 && code <= 0xdfff) {
        return 0;
      }
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
      digit = digit || decimal_digit(code);
      lower = lower || lower_case(code);
    }
    if (bytes > 511) {
      return 0;
    }
  }
  return !creating || (count >= 8 && digit && lower);
}

static ZxValue valid_password(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t n) {
  (void)r;
  (void)self;
  return zx_boolean(n && zx_entity_password(args[0], 0));
}

static ZxValue new_password(ZxRuntime *r, ZxValue self, const ZxValue *args, size_t n) {
  (void)r;
  (void)self;
  return zx_boolean(n && zx_entity_password(args[0], 1));
}

void zx_entity_register_passphrase(ZxRuntime *r) {
  zx_register_native(r, "entity.validPasswordText", valid_password);
  zx_register_native(r, "entity.newBackupPassword", new_password);
}
