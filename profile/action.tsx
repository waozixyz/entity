import type { Element } from "ziran";
import "ziran/mui/settings.css";

export interface ProfileActionProps {
  id: string;
  label: () => string;
  icon?: Element;
  detail?: () => string;
  onActivate: () => void;
  when?: () => boolean;
  disabled?: () => boolean;
}

// Hosts retain their own labels, visibility, account scope, and navigation.
export function ProfileAction(props: ProfileActionProps): Element {
  const visible = () => props.when === undefined || props.when();
  const disabled = () => props.disabled !== undefined && props.disabled();
  return (
    <button
      type="button"
      id={props.id}
      className="mui-setting-row"
      when={visible()}
      disabled={disabled()}
      onClick={() => {
        if (visible() && !disabled()) {
          props.onActivate();
        }
        return true;
      }}
    >
      <span aria-hidden={true} when={props.icon !== undefined}>
        {props.icon}
      </span>
      <span className="mui-setting-content">
        {props.label()}
        <small className="mui-setting-detail" when={props.detail !== undefined}>
          {props.detail ? props.detail() : ""}
        </small>
      </span>
      <span className="mui-setting-chevron" aria-hidden={true}>
        ›
      </span>
    </button>
  );
}
