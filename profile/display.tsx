import { signal, viewport, type Element } from "ziran";
import { Switch } from "ziran/mui/switch";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { t } from "../locale";
import { ProfileAction } from "./action";
import { displayedAppearance, profile } from "./state";
import { applyProfileStyle, profileAccent, profileNight } from "./theme";
import "./display.css";

const modes = ["look_system", "look_light", "look_dark"];
const swatches = [
  [0, 1, 2, 3, 4, 5, 6, 7],
  [8, 9, 10, 11, 12, 13, 14, 15]
];
const scales = [85, 100, 115, 130];

function PaletteIcon() {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d="M12 3C6.8 3 3 7 3 12C3 17 7 21 12 21C14 21 15 19.6 14.2 18C13.3 16.2 14 15 16 15H18C20 15 21 13.6 21 11.5C21 6.9 17 3 12 3Z"
        fill="none"
        stroke="currentColor"
        stroke-width={1.8}
      />
      <path
        d="M7 12H7.1M9 8H9.1M13.5 7H13.6M17 10H17.1"
        fill="none"
        stroke="currentColor"
        stroke-width={2.7}
        stroke-linecap="round"
      />
    </svg>
  );
}

export function DisplaySettings(props: {
  active: () => boolean;
  locale: () => number;
  disabled: () => boolean;
  extra?: Element;
  customAccent?: { active: () => boolean; clear: () => void };
  onReset?: () => void;
}) {
  const opened = signal(false);
  const owner = signal("");
  const word = (key: string) => t(props.locale(), key);
  const open = () =>
    opened.value && props.active() && owner.value === profile.value.owner_id;
  const color = (index: number) => profileAccent(index, profileNight());
  const label = (index: number) =>
    index === 0 ? word("look_system") : word("look_color") + " " + color(index);
  return (
    <div className="entity-look">
      <ProfileAction
        id="entity-appearance"
        icon={<PaletteIcon />}
        label={() => word("look_title")}
        detail={() =>
          word(modes[displayedAppearance().theme]) +
          " · " +
          String(displayedAppearance().text_scale) +
          "%"
        }
        onActivate={() => {
          owner.value = profile.value.owner_id;
          opened.value = true;
        }}
      />
      <Dialog
        id="entity-appearance-dialog"
        label={() => word("look_title")}
        open={open}
        closeLabel={() => word("close")}
        width={() => Math.min(420, viewport().width - 24)}
        scrollable={true}
        onCancel={() => {
          opened.value = false;
        }}
      >
        <h2>{word("look_title")}</h2>
        <DialogBody>
          <div
            className={
              displayedAppearance() !== profile.value
                ? "entity-look-body entity-look-saving"
                : "entity-look-body"
            }
          >
            <div className="entity-look-options">
              {modes.map((key, index) => (
                <button
                  type="button"
                  key={key}
                  id={"entity-mode-" + String(index)}
                  aria-pressed={displayedAppearance().theme === index}
                  disabled={props.disabled()}
                  onClick={() => applyProfileStyle("mode", index)}
                >
                  {word(key)}
                </button>
              ))}
            </div>
            <h3>{word("look_color")}</h3>
            <div className="entity-look-colors">
              {swatches.map((row) => (
                <div className="entity-look-row" key={row[0]}>
                  {row.map((index) => (
                    <button
                      key={index}
                      type="button"
                      id={"entity-color-" + String(index)}
                      aria-label={label(index)}
                      aria-pressed={
                        !props.customAccent?.active() &&
                        displayedAppearance().accent === index
                      }
                      disabled={props.disabled()}
                      onClick={() => {
                        props.customAccent?.clear();
                        applyProfileStyle("accent", index);
                      }}
                    >
                      <span
                        className="entity-look-color"
                        style={index === 0 ? "" : "background:" + color(index) + ";"}
                      >
                        {index === 0 ? (
                          <svg
                            width={18}
                            height={18}
                            viewBox="0 0 24 24"
                            aria-hidden={true}
                          >
                            <path
                              d="M12 3A9 9 0 1 1 12 21A9 9 0 1 1 12 3Z"
                              fill="none"
                              stroke="currentColor"
                              stroke-width={2}
                            />
                            <path
                              d="M12 3A9 9 0 0 0 12 21Z"
                              fill="currentColor"
                              stroke="currentColor"
                              stroke-width={2}
                            />
                          </svg>
                        ) : undefined}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <h3>{word("look_size")}</h3>
            <div className="entity-look-options">
              {scales.map((size) => (
                <button
                  key={size}
                  type="button"
                  id={"entity-scale-" + String(size)}
                  aria-pressed={displayedAppearance().text_scale === size}
                  disabled={props.disabled()}
                  onClick={() => applyProfileStyle("scale", size)}
                >
                  {String(size) + "%"}
                </button>
              ))}
            </div>
            {props.extra}
            <div className="entity-look-toggle">
              <label htmlFor="entity-contrast">{word("look_contrast")}</label>
              <Switch
                id="entity-contrast"
                label={() => word("look_contrast")}
                disabled={props.disabled}
                checked={() => (displayedAppearance().theme_flags & 1) !== 0}
                onChange={(value) => applyProfileStyle("contrast", value ? 1 : 0)}
              />
            </div>
            <div className="entity-look-toggle">
              <label htmlFor="entity-motion">{word("look_motion")}</label>
              <Switch
                id="entity-motion"
                label={() => word("look_motion")}
                disabled={props.disabled}
                checked={() => (displayedAppearance().theme_flags & 2) !== 0}
                onChange={(value) => applyProfileStyle("motion", value ? 1 : 0)}
              />
            </div>
            <button
              type="button"
              id="entity-appearance-reset"
              className="mui-text"
              disabled={props.disabled()}
              onClick={() => {
                applyProfileStyle("reset", 0);
                if (props.onReset !== undefined) {
                  props.onReset();
                }
              }}
            >
              {word("look_reset")}
            </button>
          </div>
        </DialogBody>
      </Dialog>
    </div>
  );
}
