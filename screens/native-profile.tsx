import { native, type Element } from "ziran";
import { viewport } from "ziran";
import { languageCodes, languageDirections } from "ziran/i18n/languages";
import { cancelAccount } from "../account/state";
import { AccountSection } from "../account/section";
import { t } from "../locale";
import { Nodes } from "../nodes/view";
import { ProfilePicture } from "../pictures/image";
import { PicturePicker } from "../pictures/picker";
import {
  choosePicture,
  draftIntention,
  draftName,
  profile,
  profileEditable,
  profilePicture,
  profileStatus,
  profileWriting,
  saveIdentity
} from "../profile/state";
import "ziran/mui/palette.css";
import "ziran/mui/foundation.css";
import "ziran/mui/typography.css";
import "ziran/mui/controls.css";
import "ziran/mui/selection.css";
import "ziran/mui/surfaces.css";
import "ziran/mui/navigation.css";
import "ziran/mui/layout.css";
import "ziran/mui/progress.css";
import "ziran/mui/accordion.css";
import "ziran/mui/platform.css";
import "../profile/profile.css";

const buildProfile = native("entity.profile") as (controls: unknown) => Element;

export function NativeProfileScreen(props: {
  active: () => boolean;
  locale: () => number;
  pictureApp: () => string;
  onBack?: () => void;
  heading?: boolean;
  // Hosts that give the profile its own window let it fill that window.
  fill?: boolean;
  unlocked: (app: string) => boolean;
}): Element {
  const word = (key: string) => () => t(props.locale(), key);
  const disabled = () => !profileEditable.value || profileWriting.value;
  const picture = () => profilePicture(props.pictureApp());
  const width = () =>
    Math.max(0, Math.min(640, viewport().width - (props.fill === true ? 0 : 32)));
  const status = (value: string) => () => profileStatus.value === value;
  return buildProfile({
    width,
    active: props.active,
    lang: () => languageCodes[props.locale()] || "",
    dir: () => languageDirections[props.locale()],
    heading: props.heading !== false,
    hasBack: props.onBack !== undefined,
    back: () => {
      cancelAccount();
      if (props.onBack) {
        props.onBack();
      }
    },
    backLabel: word("back"),
    profileLabel: word("profile"),
    account: <AccountSection locale={props.locale} />,
    nodes: <Nodes active={props.active} locale={props.locale} />,
    readError: status("read-error"),
    readErrorLabel: word("read_error"),
    writeError: status("write-error"),
    writeErrorLabel: word("save_error"),
    invalid: status("invalid"),
    invalidLabel: word("invalid"),
    loaded: () =>
      profileStatus.value !== "pending" && profileStatus.value !== "read-error",
    picture: <ProfilePicture choice={picture} size={96} label={word("picture")} />,
    guest: () => profile.value.owner_id === "",
    guestLabel: word("local_profile"),
    nameLabel: word("name"),
    name: () => draftName.value,
    setName: (value: string) => {
      draftName.value = value;
    },
    intentionLabel: word("intention"),
    intention: () => draftIntention.value,
    setIntention: (value: string) => {
      draftIntention.value = value;
    },
    disabled,
    save: saveIdentity,
    saveLabel: word("save"),
    pictureLabel: word("picture"),
    picker: (
      <PicturePicker
        id="entity-picture"
        value={() => picture() ?? profile.value}
        onChange={choosePicture}
        disabled={disabled}
        allowed={() => profile.value.pictures}
        classicLabel={word("classic")}
        abstractLabel={word("abstract")}
        columns={() => Math.max(1, Math.floor((width() - 66 + 8) / 72))}
        unlocked={props.unlocked}
      />
    )
  });
}
