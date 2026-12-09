import { signal } from "ziran/ui";
import { gridRows } from "../../../../modules/ui/grid";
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

export function PicturePicker(props: PickerProps) {
  const expanded = signal([true, false, false, false, false, false, false, false]);
  // Original picker order: Werkzeug, Abstract, Classic, then other app sets.
  const groups = [0, -1, -2, 1, 2, 3, 4, 5];
  const title = (group: number) =>
    group === -1
      ? props.abstractLabel()
      : group === -2
        ? props.classicLabel()
        : pictureSets[group].title;
  return (
    <section id={props.id} className="entity-pictures">
      {groups.map((group, position) => (
        <section key={group} when={group < 0 || props.unlocked(pictureSets[group].app)}>
          <button
            id={`${props.id}-group-${position}`}
            className="entity-picture-heading"
            aria-expanded={expanded.value[position]}
            onClick={() => {
              expanded.value[position] = !expanded.value[position];
            }}
          >
            {title(group)}
          </button>
          <div when={expanded.value[position]} role="group" aria-label={title(group)}>
            {gridRows(
              slots(group, props.allowed ? props.allowed() : 268435455),
              Math.max(1, Math.floor(props.columns()))
            ).map((row, rowIndex) => (
              <div className="entity-picture-row" key={rowIndex}>
                {row.map((index) => (
                  <button
                    id={`${props.id}-picture-${position}-${index}`}
                    key={index}
                    className="entity-picture-choice"
                    aria-label={`${title(group)} ${index + 1}`}
                    aria-pressed={selected(props.value(), group, index)}
                    border={
                      selected(props.value(), group, index)
                        ? "2px solid #00864b"
                        : "2px solid #dddddd"
                    }
                    disabled={props.disabled !== undefined && props.disabled()}
                    onClick={() => props.onChange(choice(props.value(), group, index))}
                  >
                    <ProfilePicture
                      choice={() => choice(props.value(), group, index)}
                      size={48}
                      label={() => `${title(group)} ${index + 1}`}
                    />
                  </button>
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}
