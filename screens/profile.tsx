import { viewport } from "ziran";
import { t } from "../locale";
import { languageCodes, languageDirections } from "ziran/i18n/languages";
import { cancelAccount } from "../account/state";
import { AccountSection } from "../account/section";
import { Nodes } from "../nodes/view";
import { ProfilePicture } from "../pictures/image";
import { PicturePicker } from "../pictures/picker";
import {
  profile,
  profilePicture,
  profileStatus,
  profileEditable,
  profileWriting,
  draftName,
  draftIntention,
  choosePicture,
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

// Entity owns the screen. A host supplies navigation, language and verified
// unlocks, without importing Habits or owning profile business rules here.
export function ProfileScreen(props: {
  active: () => boolean;
  locale: () => number;
  pictureApp?: string;
  onBack?: () => void;
  unlocked: (app: string) => boolean;
}) {
  const disabled = () => !profileEditable.value || profileWriting.value;
  const picture = () => profilePicture(props.pictureApp ?? "entity");
  return (
    <section
      id="entity-profile"
      className="entity-profile"
      width={Math.max(0, Math.min(640, viewport().width - 32))}
      when={props.active()}
      lang={languageCodes[props.locale()] || ""}
      dir={languageDirections[props.locale()]}
    >
      <div className="entity-profile-heading">
        <button
          when={props.onBack !== undefined}
          onClick={() => {
            cancelAccount();
            if (props.onBack) {
              props.onBack();
            }
          }}
        >
          {t(props.locale(), "back")}
        </button>
        <h1 className="mui-h6">{t(props.locale(), "profile")}</h1>
      </div>
      <AccountSection locale={props.locale} />
      <Nodes active={props.active} locale={props.locale} />
      <p role="alert" when={profileStatus.value === "read-error"}>
        {t(props.locale(), "read_error")}
      </p>
      <p role="alert" when={profileStatus.value === "write-error"}>
        {t(props.locale(), "save_error")}
      </p>
      <p role="alert" when={profileStatus.value === "invalid"}>
        {t(props.locale(), "invalid")}
      </p>
      <div
        when={profileStatus.value !== "pending" && profileStatus.value !== "read-error"}
      >
        <ProfilePicture
          choice={picture}
          size={96}
          label={() => t(props.locale(), "picture")}
        />
        <p when={profile.value.owner_id === ""}>{t(props.locale(), "local_profile")}</p>
        <p when={profile.value.owner_id !== ""}>{profile.value.owner_id}</p>
        <label htmlFor="entity-name">{t(props.locale(), "name")}</label>
        <input
          id="entity-name"
          type="text"
          autocomplete="nickname"
          value={draftName.value}
          disabled={disabled()}
          onInput={(value) => {
            draftName.value = value;
          }}
        />
        <label htmlFor="entity-intention">{t(props.locale(), "intention")}</label>
        <textarea
          id="entity-intention"
          rows={3}
          value={draftIntention.value}
          disabled={disabled()}
          onInput={(value) => {
            draftIntention.value = value;
          }}
        />
        <button
          className="mui-filled"
          id="entity-save"
          disabled={disabled()}
          onClick={saveIdentity}
        >
          {t(props.locale(), "save")}
        </button>
        <h2 className="mui-h6">{t(props.locale(), "picture")}</h2>
        <PicturePicker
          id="entity-picture"
          value={() => picture() ?? profile.value}
          onChange={choosePicture}
          disabled={disabled}
          allowed={() => profile.value.pictures}
          classicLabel={() => t(props.locale(), "classic")}
          abstractLabel={() => t(props.locale(), "abstract")}
          columns={() =>
            Math.max(1, Math.floor((Math.min(640, viewport().width - 32) - 32) / 60))
          }
          unlocked={props.unlocked}
        />
      </div>
    </section>
  );
}
