import { signal } from "ziran";
import { Tabs, TabPanel } from "ziran/mui/tabs";
import { gridRows } from "ziran/ui/grid";
import { pictureSets, abstractCount } from "./sets";
import { withPublicIcon, withSetPicture } from "./choice";
import type { PictureChoice } from "./choice";
import { ProfilePicture } from "./image";
import "./picker.css";

interface PickerProps {
  id: string;
  value: () => PictureChoice;
  onChange: (value: PictureChoice) => void;
  classicLabel: () => string;
  abstractLabel: () => string;
  columns: () => number;
  allowed?: () => number;
  disabled?: () => boolean;
  unlocked: (app: string) => boolean;
}

function slots(group: number, allowed: number): number[] {
  const count =
    group === -1
      ? abstractCount
      : group === -2
        ? 28
        : pictureSets[group].pictures.length;
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    if (group !== -2 || (allowed & (1 << i)) !== 0) {
      result.push(i);
    }
  }
  return result;
}

function choice(current: PictureChoice, group: number, index: number): PictureChoice {
  if (group === -1) {
    return withPublicIcon(current, 127 + index);
  }
  if (group === -2) {
    return withPublicIcon(current, index < 25 ? 41 + index : 124 + index - 25);
  }
  return withSetPicture(current, pictureSets[group].pictures[index]);
}

function selected(current: PictureChoice, group: number, index: number): boolean {
  if (group === -1) {
    return current.picture_kind === 1 && current.abstract_picture === index;
  }
  if (group === -2) {
    return current.picture_kind === 0 && current.picture === index;
  }
  return (
    current.picture_kind === 3 &&
    current.set_picture === pictureSets[group].pictures[index]
  );
}

function groupOf(current: PictureChoice): number {
  if (current.picture_kind === 0) {
    return -2;
  }
  if (current.picture_kind === 3) {
    for (let group = 0; group < pictureSets.length; group++) {
      const pictures = pictureSets[group].pictures;
      for (let index = 0; index < pictures.length; index++) {
        if (pictures[index] === current.set_picture) {
          return group;
        }
      }
    }
  }
  return -1;
}

export function PicturePicker(props: PickerProps) {
  const chosen = signal("");
  const title = (group: number) =>
    group === -1
      ? props.abstractLabel()
      : group === -2
        ? props.classicLabel()
        : pictureSets[group].title;
  const groups = () => {
    const result = [-1, -2];
    for (let group = 0; group < pictureSets.length; group++) {
      if (props.unlocked(pictureSets[group].app)) {
        result.push(group);
      }
    }
    return result;
  };
  const active = (): number => {
    const available = groups();
    const wanted = chosen.value === "" ? groupOf(props.value()) : Number(chosen.value);
    for (let at = 0; at < available.length; at++) {
      if (available[at] === wanted) {
        return wanted;
      }
    }
    return -1;
  };
  const tabs = props.id + "-tabs";
  return (
    <section id={props.id} className="entity-pictures">
      <Tabs
        id={tabs}
        label={() => title(active())}
        items={() =>
          groups().map((group) => ({ id: String(group), label: title(group) }))
        }
        value={() => String(active())}
        onChange={(value) => {
          chosen.value = value;
        }}
      />
      {groups().map((group) => (
        <TabPanel tabs={tabs} value={String(group)} selected={() => String(active())}>
          <div key={String(group)} role="group" aria-label={title(group)}>
            {gridRows(
              slots(group, props.allowed ? props.allowed() : 268435455),
              Math.max(1, Math.floor(props.columns()))
            ).map((row, rowIndex) => (
              <div className="entity-picture-row" key={rowIndex}>
                {row.map((index) => (
                  <button
                    id={`${props.id}-picture-${group}-${index}`}
                    key={index}
                    className="entity-picture-choice"
                    aria-label={`${title(group)} ${index + 1}`}
                    aria-pressed={selected(props.value(), group, index)}
                    disabled={props.disabled !== undefined && props.disabled()}
                    onClick={() => {
                      chosen.value = "";
                      props.onChange(choice(props.value(), group, index));
                    }}
                  >
                    <ProfilePicture
                      choice={() => choice(props.value(), group, index)}
                      size={64 - (selected(props.value(), group, index) ? 6 : 4)}
                      label={() => `${title(group)} ${index + 1}`}
                      avatar={true}
                    />
                  </button>
                ))}
              </div>
            ))}
          </div>
        </TabPanel>
      ))}
    </section>
  );
}
