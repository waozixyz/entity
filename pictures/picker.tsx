import type { Element } from "ziran";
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
  backLabel: () => string;
  group: () => number;
  onGroup: (group: number) => void;
  width: () => number;
  backIcon: Element;
  allowed: () => number;
  disabled: () => boolean;
  unlocked: (app: string) => boolean;
}

export const pictureGallery = -3;
const abstractGroup = -1;
const classicGroup = -2;

function slots(group: number, allowed: number): number[] {
  const count =
    group === abstractGroup
      ? abstractCount
      : group === classicGroup
        ? 28
        : pictureSets[group].pictures.length;
  const result: number[] = [];
  for (let index = 0; index < count; index++) {
    if (group !== classicGroup || (allowed & (1 << index)) !== 0) {
      result.push(index);
    }
  }
  return result;
}

function choice(current: PictureChoice, group: number, index: number): PictureChoice {
  if (group === abstractGroup) {
    return withPublicIcon(current, 127 + index);
  }
  if (group === classicGroup) {
    return withPublicIcon(current, index < 25 ? 41 + index : 124 + index - 25);
  }
  return withSetPicture(current, pictureSets[group].pictures[index]);
}

function selected(current: PictureChoice, group: number, index: number): boolean {
  if (group === abstractGroup) {
    return current.picture_kind === 1 && current.abstract_picture === index;
  }
  if (group === classicGroup) {
    return current.picture_kind === 0 && current.picture === index;
  }
  return (
    current.picture_kind === 3 &&
    current.set_picture === pictureSets[group].pictures[index]
  );
}

export function PicturePicker(props: PickerProps) {
  const title = (group: number) =>
    group === abstractGroup
      ? props.abstractLabel()
      : group === classicGroup
        ? props.classicLabel()
        : pictureSets[group].title;
  const groups = () => {
    const result = [abstractGroup, classicGroup];
    for (let group = 0; group < pictureSets.length; group++) {
      if (props.unlocked(pictureSets[group].app)) {
        result.push(group);
      }
    }
    return result;
  };
  const active = () => {
    const group = props.group();
    return group < 0 || props.unlocked(pictureSets[group].app) ? group : pictureGallery;
  };
  const wide = () => props.width() > 400;
  const categorySize = () => (wide() ? 156 : 96);
  const choiceSize = () => (wide() ? 92 : 64);
  const columns = (cell: number) => {
    const gap = wide() ? 12 : 8;
    return Math.max(1, Math.floor((props.width() + gap) / (cell + gap)));
  };
  const illustration = (group: number) =>
    group === abstractGroup
      ? 8
      : group === classicGroup
        ? slots(group, props.allowed())[0]
        : 0;

  const gallery = () => (
    <div key="gallery">
      {gridRows(groups(), columns(categorySize())).map((row, index) => (
        <div className="entity-picture-row" key={index}>
          {row.map((group) => (
            <button
              id={`${props.id}-category-${group}`}
              key={group}
              className="entity-picture-category"
              style={`width:${categorySize()}px`}
              onClick={() => props.onGroup(group)}
            >
              <ProfilePicture
                choice={() => choice(props.value(), group, illustration(group))}
                size={wide() ? 84 : 56}
                label={() => ""}
                avatar={true}
              />
              <span>{title(group)}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
  const category = (group: number) => (
    <div key={group}>
      <div className="entity-picture-category-heading">
        <button
          id={`${props.id}-back`}
          className="mui-icon-button"
          aria-label={props.backLabel()}
          title={props.backLabel()}
          onClick={() => props.onGroup(pictureGallery)}
        >
          {props.backIcon}
        </button>
        <h3>{title(group)}</h3>
        <div aria-hidden={true} />
      </div>
      {gridRows(slots(group, props.allowed()), columns(choiceSize())).map(
        (row, rowIndex) => (
          <div className="entity-picture-row" key={rowIndex}>
            {row.map((index) => {
              const label = () => `${title(group)} ${index + 1}`;
              return (
                <button
                  id={`${props.id}-picture-${group}-${index}`}
                  key={index}
                  className="entity-picture-choice"
                  style={`width:${choiceSize()}px;height:${choiceSize()}px`}
                  aria-label={label()}
                  aria-pressed={selected(props.value(), group, index)}
                  disabled={props.disabled()}
                  onClick={() => {
                    if (active() === group && !props.disabled()) {
                      props.onChange(choice(props.value(), group, index));
                    }
                  }}
                >
                  <ProfilePicture
                    choice={() => choice(props.value(), group, index)}
                    size={
                      choiceSize() - (selected(props.value(), group, index) ? 6 : 4)
                    }
                    label={() => ""}
                    avatar={true}
                  />
                </button>
              );
            })}
          </div>
        )
      )}
    </div>
  );
  const contents = () => {
    const group = active();
    return group === pictureGallery ? gallery() : category(group);
  };
  return (
    <section id={props.id} className="entity-pictures">
      {contents()}
    </section>
  );
}
