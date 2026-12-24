#include "../account/encrypted/backup.h"
#include "../account/encrypted/encryption.h"
#include "../profile/inbe.h"
#include "zx/ui/builder.h"

#define COUNT(items) (sizeof(items) / sizeof((items)[0]))

static ZxValue field(ZxRuntime *r, ZxValue object, const char *name) {
  return zx_get(r, object, zx_utf8(r, name));
}

static ZxValue label(ZxRuntime *r, const char *target, ZxValue text, ZxValue visible) {
  ZxUiProperty props[] = {{"for", zx_utf8(r, target)}, {"when", visible}};
  return zx_ui_element(r, "label", props, COUNT(props), &text, 1);
}

static ZxValue message(ZxRuntime *r, ZxValue when, ZxValue text) {
  ZxUiProperty props[] = {{"role", zx_utf8(r, "alert")}, {"when", when}};
  return zx_ui_element(r, "p", props, COUNT(props), &text, 1);
}

static ZxValue top_bar(ZxRuntime *r, ZxValue state) {
  ZxValue icon = field(r, state, "backIcon");
  ZxUiProperty back_props[] = {
      {"id", zx_utf8(r, "entity-profile-back")},
      {"className", zx_utf8(r, "mui-icon-button")},
      {"aria-label", field(r, state, "backLabel")},
      {"title", field(r, state, "backLabel")},
      {"when", field(r, state, "hasBack")},
      {"onClick", field(r, state, "back")},
  };
  ZxValue title = field(r, state, "title");
  ZxUiProperty title_props[] = {{"className", zx_utf8(r, "entity-profile-title")}};
  ZxUiProperty slot[] = {{"className", zx_utf8(r, "entity-profile-tool")}};
  ZxValue back = zx_ui_element(r, "button", back_props, COUNT(back_props), &icon, 1);
  ZxValue nodes = field(r, state, "nodes");
  ZxValue children[] = {
      zx_ui_element(r, "div", slot, COUNT(slot), &back, 1),
      zx_ui_element(r, "h1", title_props, COUNT(title_props), &title, 1),
      zx_ui_element(r, "div", slot, COUNT(slot), &nodes, 1),
  };
  ZxUiProperty props[] = {{"className", zx_utf8(r, "entity-profile-top")}};
  return zx_ui_element(r, "div", props, COUNT(props), children, COUNT(children));
}

static ZxValue identity(ZxRuntime *r, ZxValue state) {
  ZxValue disabled = field(r, state, "disabled");
  ZxValue picture = field(r, state, "picture");
  ZxValue show_name = field(r, state, "showName");
  ZxUiProperty picture_props[] = {
      {"id", zx_utf8(r, "entity-picture-open")},
      {"className", zx_utf8(r, "entity-profile-picture")},
      {"aria-label", field(r, state, "pictureLabel")},
      {"title", field(r, state, "pictureLabel")},
      {"disabled", disabled},
      {"onClick", field(r, state, "openPicker")},
  };
  ZxUiProperty name_props[] = {
      {"id", zx_utf8(r, "entity-name")},
      {"when", show_name},
      {"type", zx_utf8(r, "text")},
      {"autocomplete", zx_utf8(r, "nickname")},
      {"value", field(r, state, "name")},
      {"disabled", disabled},
      {"onInput", field(r, state, "setName")},
  };
  ZxUiProperty save_props[] = {
      {"className", zx_utf8(r, "mui-filled")},  {"id", zx_utf8(r, "entity-save")},
      {"when", field(r, state, "nameChanged")}, {"disabled", disabled},
      {"onClick", field(r, state, "save")},
  };
  ZxValue avatar =
      zx_ui_element(r, "button", picture_props, COUNT(picture_props), &picture, 1);
  ZxValue avatar_children[] = {avatar, field(r, state, "identity")};
  ZxUiProperty avatar_props[] = {{"className", zx_utf8(r, "entity-profile-avatar")}};
  ZxValue save_text = field(r, state, "saveLabel");
  ZxValue fields[] = {
      label(r, "entity-name", field(r, state, "nameLabel"), show_name),
      zx_ui_element(r, "input", name_props, COUNT(name_props), NULL, 0),
      zx_ui_element(r, "button", save_props, COUNT(save_props), &save_text, 1),
      field(r, state, "language"),
      field(r, state, "display"),
      field(r, state, "account"),
      field(r, state, "footer"),
  };
  ZxUiProperty form[] = {{"className", zx_utf8(r, "entity-profile-form")}};
  ZxValue children[] = {
      zx_ui_element(r, "div", avatar_props, COUNT(avatar_props), avatar_children,
                    COUNT(avatar_children)),
      zx_ui_element(r, "div", form, COUNT(form), fields, COUNT(fields)),
  };
  ZxUiProperty props[] = {{"className", zx_utf8(r, "entity-profile-body")},
                          {"when", field(r, state, "loaded")}};
  return zx_ui_element(r, "div", props, COUNT(props), children, COUNT(children));
}

static ZxValue profile_screen(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)self;
  if (count != 1 || args[0].type != ZX_OBJECT) {
    zx_error("entity.profile expects profile controls");
  }
  ZxValue state = args[0];
  ZxValue children[] = {
      top_bar(r, state),
      message(r, field(r, state, "readError"), field(r, state, "readErrorLabel")),
      message(r, field(r, state, "writeError"), field(r, state, "writeErrorLabel")),
      message(r, field(r, state, "invalid"), field(r, state, "invalidLabel")),
      identity(r, state),
      field(r, state, "pictureDialog"),
  };
  ZxUiProperty props[] = {{"id", zx_utf8(r, "entity-profile")},
                          {"className", zx_utf8(r, "entity-profile")},
                          {"when", field(r, state, "active")},
                          {"lang", field(r, state, "lang")},
                          {"dir", field(r, state, "dir")}};
  return zx_ui_element(r, "section", props, COUNT(props), children, COUNT(children));
}

void zx_entity_shared_register(ZxRuntime *r);
void zx_entity_download_register(ZxRuntime *r);

static ZxValue profile_header(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)self;
  if (count != 1 || args[0].type != ZX_OBJECT) {
    zx_error("entity.profileHeader expects header controls");
  }
  return top_bar(r, args[0]);
}

void zx_entity_register(ZxRuntime *r, void *host) {
  (void)host;
  zx_register_native(r, "entity.profile", profile_screen);
  zx_register_native(r, "entity.profileHeader", profile_header);
  zx_entity_shared_register(r);
  zx_entity_download_register(r);
  zx_entity_register_record(r);
  zx_entity_register_entity(r);
  zx_entity_register_seed(r);
  zx_entity_register_passphrase(r);
  zx_entity_register_backup(r);
  zx_entity_register_backup_operation(r);
  zx_entity_register_backup_wire(r);
  zx_entity_register_inbe(r);
  zx_entity_register_inbe_sync(r);
}
