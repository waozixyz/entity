#include "zx/ui/builder.h"

#define COUNT(items) (sizeof(items) / sizeof((items)[0]))

static ZxValue field(ZxRuntime *r, ZxValue object, const char *name) {
  return zx_get(r, object, zx_utf8(r, name));
}

static ZxValue label(ZxRuntime *r, const char *target, ZxValue text) {
  ZxUiProperty props[] = {{"for", zx_utf8(r, target)}};
  return zx_ui_element(r, "label", props, COUNT(props), &text, 1);
}

static ZxValue heading(ZxRuntime *r, const char *tag, ZxValue text) {
  ZxUiProperty props[] = {{"className", zx_utf8(r, "mui-h6")}};
  return zx_ui_element(r, tag, props, COUNT(props), &text, 1);
}

static ZxValue message(ZxRuntime *r, ZxValue when, ZxValue text) {
  ZxUiProperty props[] = {{"role", zx_utf8(r, "alert")}, {"when", when}};
  return zx_ui_element(r, "p", props, COUNT(props), &text, 1);
}

static ZxValue paragraph(ZxRuntime *r, ZxValue when, ZxValue text) {
  ZxUiProperty props[] = {{"when", when}};
  return zx_ui_element(r, "p", props, COUNT(props), &text, 1);
}

static ZxValue group(ZxRuntime *r, const char *class_name, const ZxValue *children,
                     size_t count) {
  ZxUiProperty props[] = {{"className", zx_utf8(r, class_name)}};
  return zx_ui_element(r, "div", props, COUNT(props), children, count);
}

static ZxValue profile_screen(ZxRuntime *r, ZxValue self, const ZxValue *args,
                              size_t count) {
  (void)self;
  if (count != 1 || args[0].type != ZX_OBJECT) {
    zx_error("entity.profile expects profile controls");
  }
  ZxValue state = args[0];
  ZxValue disabled = field(r, state, "disabled");
  ZxValue back_text = field(r, state, "backLabel");
  ZxUiProperty back_props[] = {{"when", field(r, state, "hasBack")},
                               {"onClick", field(r, state, "back")}};
  ZxValue header_children[] = {
      zx_ui_element(r, "button", back_props, COUNT(back_props), &back_text, 1),
      heading(r, "h1", field(r, state, "profileLabel")),
  };
  ZxUiProperty header_props[] = {{"className", zx_utf8(r, "entity-profile-heading")},
                                 {"when", field(r, state, "heading")}};
  ZxValue header = zx_ui_element(r, "div", header_props, COUNT(header_props),
                                 header_children, COUNT(header_children));

  ZxUiProperty name_props[] = {
      {"id", zx_utf8(r, "entity-name")},
      {"type", zx_utf8(r, "text")},
      {"autocomplete", zx_utf8(r, "nickname")},
      {"value", field(r, state, "name")},
      {"disabled", disabled},
      {"onInput", field(r, state, "setName")},
  };
  ZxUiProperty intention_props[] = {
      {"id", zx_utf8(r, "entity-intention")},       {"rows", zx_number(3)},
      {"value", field(r, state, "intention")},      {"disabled", disabled},
      {"onInput", field(r, state, "setIntention")},
  };
  ZxUiProperty save_props[] = {
      {"className", zx_utf8(r, "mui-filled")},
      {"id", zx_utf8(r, "entity-save")},
      {"disabled", disabled},
      {"onClick", field(r, state, "save")},
  };
  ZxValue save_text = field(r, state, "saveLabel");
  ZxValue identity[] = {
      field(r, state, "picture"),
      paragraph(r, field(r, state, "guest"), field(r, state, "guestLabel")),
  };
  ZxValue details[] = {
      group(r, "entity-profile-identity", identity, COUNT(identity)),
      label(r, "entity-name", field(r, state, "nameLabel")),
      zx_ui_element(r, "input", name_props, COUNT(name_props), NULL, 0),
      label(r, "entity-intention", field(r, state, "intentionLabel")),
      zx_ui_element(r, "textarea", intention_props, COUNT(intention_props), NULL, 0),
      zx_ui_element(r, "button", save_props, COUNT(save_props), &save_text, 1),
  };
  ZxValue pictures[] = {
      heading(r, "h2", field(r, state, "pictureLabel")),
      field(r, state, "picker"),
  };
  ZxValue body_children[] = {
      group(r, "entity-profile-card", details, COUNT(details)),
      group(r, "entity-profile-card", pictures, COUNT(pictures)),
  };
  ZxUiProperty body_props[] = {{"when", field(r, state, "loaded")}};
  ZxValue connection[] = {field(r, state, "account"), field(r, state, "nodes")};
  ZxValue children[] = {
      header,
      group(r, "entity-profile-card", connection, COUNT(connection)),
      message(r, field(r, state, "readError"), field(r, state, "readErrorLabel")),
      message(r, field(r, state, "writeError"), field(r, state, "writeErrorLabel")),
      message(r, field(r, state, "invalid"), field(r, state, "invalidLabel")),
      zx_ui_element(r, "div", body_props, COUNT(body_props), body_children,
                    COUNT(body_children)),
  };
  ZxUiProperty props[] = {
      {"id", zx_utf8(r, "entity-profile")}, {"className", zx_utf8(r, "entity-profile")},
      {"width", field(r, state, "width")},  {"when", field(r, state, "active")},
      {"lang", field(r, state, "lang")},    {"dir", field(r, state, "dir")}};
  return zx_ui_element(r, "section", props, COUNT(props), children, COUNT(children));
}

void zx_entity_register(ZxRuntime *r, void *host) {
  (void)host;
  zx_register_native(r, "entity.profile", profile_screen);
}
