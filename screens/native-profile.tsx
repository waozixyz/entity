import { native, signal, type Element } from "ziran";
import { viewport } from "ziran";
import {
  languageCodes,
  languageDirections,
  languageNames
} from "ziran/i18n/languages";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { cancelAccount, syncScope } from "../account/state";
import { dewAccount, signedInAccount } from "../account/temporary";
import { GamePanels } from "../profile/game-panels";
import { pumpGameServices } from "../profile/game-services";
import { profileSyncStatus } from "../profile/sync";
import {
  ProfileAchievements,
  type AchievementRegistry
} from "../profile/achievements";
import { AccountSection } from "../account/section";
import { AccountIdentity } from "../account/identity-view";
import { t } from "../locale";
import { DisplaySettings } from "../profile/display";
import { hasProfileTheme } from "../profile/theme";
import { Nodes } from "../nodes/view";
import { ProfilePicture } from "../pictures/image";
import { PicturePicker, pictureGallery } from "../pictures/picker";
import { pictureAppId, pictureUnlockBit } from "../pictures/unlocks";
import type { PictureChoice } from "../pictures/choice";
import {
  chooseProfileLanguage,
  choosePicture,
  draftName,
  profile,
  profileEditable,
  profileLanguage,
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
import "../profile/profile.css";

const buildProfile = native("entity.profile") as (controls: unknown) => Element;
const buildHeader = native("entity.profileHeader") as (
  controls: unknown
) => Element;

function BackArrow(): Element {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d="M19 12L5 12M12 5L5 12L12 19"
        fill="none"
        stroke="currentColor"
        stroke-width={2}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export function NativeProfileScreen(props: {
  active: () => boolean;
  locale: () => number;
  pictureApp: () => string;
  onBack?: () => void;
  fill?: boolean;
  requireAccountForName?: boolean;
  unlocked?: (app: string) => boolean;
  achievements?: AchievementRegistry;
  actions?: Element;
  footer?: Element;
  appName?: string;
  appearanceOptions?: Element;
  customAccent?: { active: () => boolean; clear: () => void };
  onAppearanceReset?: () => void;
}): Element {
  const choosing = signal(false);
  const choosingOwner = signal("");
  const pictureGroup = signal(pictureGallery);
  const word = (key: string) => () => t(props.locale(), key);
  const disabled = () => !profileEditable.value || profileWriting.value;
  const picture = () => profilePicture(props.pictureApp());
  const dialogWidth = () =>
    Math.max(
      1,
      Math.min(viewport().width > 720 ? 552 : 440, viewport().width - 32)
    );
  const unlocked = (app: string) =>
    app === pictureAppId(props.pictureApp()) ||
    (profile.value.picture_unlocks & pictureUnlockBit(app)) !== 0 ||
    (props.unlocked !== undefined && props.unlocked(app));
  const status = (value: string) => () => profileStatus.value === value;
  return buildProfile({
    title: word("profile"),
    active: props.active,
    lang: () => languageCodes[props.locale()] || "",
    dir: () => languageDirections[props.locale()],
    hasBack: props.onBack !== undefined,
    back: () => {
      cancelAccount();
      choosing.value = false;
      if (props.onBack) {
        props.onBack();
      }
    },
    backLabel: word("back"),
    backIcon: <BackArrow />,
    nodes: <Nodes active={props.active} locale={props.locale} />,
    account: (
      <AccountSection
        locale={props.locale}
        heading={false}
        appName={props.appName}
        actions={
          props.achievements === undefined ? (
            props.actions
          ) : (
            <div className="entity-profile-actions">
              <ProfileAchievements
                registry={props.achievements}
                locale={props.locale}
                active={props.active}
              />
              {props.actions}
            </div>
          )
        }
      />
    ),
    footer: props.footer,
    display: hasProfileTheme() ? (
      <DisplaySettings
        active={props.active}
        locale={props.locale}
        disabled={disabled}
        extra={props.appearanceOptions}
        customAccent={props.customAccent}
        onReset={props.onAppearanceReset}
      />
    ) : undefined,
    language: (
      <div className="entity-language">
        <label htmlFor="entity-language">{t(props.locale(), "language")}</label>
        <select
          id="entity-language"
          value={
            profileLanguage() !== ""
              ? profileLanguage()
              : languageCodes[props.locale()] || ""
          }
          disabled={disabled()}
          onChange={chooseProfileLanguage}
        >
          {languageNames.map((name, index) => (
            <option
              key={languageCodes[index]}
              value={languageCodes[index]}
              lang={languageCodes[index]}
              dir={languageDirections[index]}
            >
              {name}
            </option>
          ))}
        </select>
      </div>
    ),
    readError: status("read-error"),
    readErrorLabel: word("read_error"),
    writeError: status("write-error"),
    writeErrorLabel: word("save_error"),
    invalid: status("invalid"),
    invalidLabel: word("invalid"),
    loaded: () =>
      profileStatus.value !== "pending" && profileStatus.value !== "read-error",
    picture: (
      <ProfilePicture
        choice={picture}
        size={112}
        label={word("picture")}
        avatar={true}
      />
    ),
    pictureLabel: word("picture"),
    identity: <AccountIdentity active={props.active} locale={props.locale} />,
    openPicker: () => {
      if (!disabled()) {
        choosingOwner.value = profile.value.owner_id;
        pictureGroup.value = pictureGallery;
        choosing.value = true;
      }
    },
    showName: () =>
      !props.requireAccountForName || signedInAccount.value !== "",
    nameLabel: word("name"),
    name: () => draftName.value,
    setName: (value: string) => {
      draftName.value = value;
    },
    nameChanged: () => draftName.value !== profile.value.name,
    disabled,
    save: saveIdentity,
    saveLabel: word("save"),
    pictureDialog: (
      <Dialog
        id="entity-picture-dialog"
        open={() =>
          choosing.value &&
          props.active() &&
          choosingOwner.value === profile.value.owner_id
        }
        width={dialogWidth}
        label={word("picture")}
        closeLabel={word("close")}
        onCancel={() => {
          choosing.value = false;
        }}
        scrollable={true}
      >
        <h2>{t(props.locale(), "picture")}</h2>
        <DialogBody>
          <PicturePicker
            id="entity-picture"
            value={() => picture() ?? profile.value}
            onChange={(choice: PictureChoice) => {
              choosePicture(choice);
              choosing.value = false;
            }}
            disabled={disabled}
            allowed={() => profile.value.pictures}
            classicLabel={word("classic")}
            abstractLabel={word("abstract")}
            backLabel={word("back")}
            group={() => pictureGroup.value}
            onGroup={(group) => {
              pictureGroup.value = group;
            }}
            width={() => dialogWidth() - 48}
            backIcon={<BackArrow />}
            unlocked={unlocked}
          />
        </DialogBody>
      </Dialog>
    )
  });
}

// Hosts opt in to the shared Dew account and purchase UI. Keep the screen
// alive for the duration of a profile visit so its dialogs retain their state.
export interface ProfileDewOptions {
  app: string;
  edition: "direct" | "fdroid" | "gplay" | "unknown";
  waltPay?: boolean;
  purchaseApp?: string;
  storage?: boolean;
  // Opens on the page that sells Dew, and Back returns to the host from there.
  purchase?: boolean;
  registerBack: (back: () => boolean) => void;
}

export function ProfileScreen(props: {
  active: () => boolean;
  locale: () => number;
  pictureApp?: string;
  onBack?: () => void;
  unlocked?: (app: string) => boolean;
  achievements?: AchievementRegistry;
  actions?: Element;
  footer?: Element;
  appName?: string;
  dew?: ProfileDewOptions;
  appearanceOptions?: Element;
  customAccent?: { active: () => boolean; clear: () => void };
  onAppearanceReset?: () => void;
}): Element {
  const screen = (active: () => boolean, actions?: Element) => (
    <NativeProfileScreen
      active={active}
      locale={props.locale}
      pictureApp={() => props.pictureApp ?? "entity"}
      onBack={props.onBack}
      unlocked={props.unlocked}
      actions={actions}
      footer={props.footer}
      appName={props.appName}
      appearanceOptions={props.appearanceOptions}
      customAccent={props.customAccent}
      onAppearanceReset={props.onAppearanceReset}
      achievements={props.achievements}
    />
  );
  const dew = props.dew;
  if (dew === undefined) {
    return screen(props.active, props.actions);
  }
  let panelBack = () => false;
  return (
    <div
      onFrame={() =>
        pumpGameServices(
          dewAccount.value === "" ? undefined : syncScope(),
          profileSyncStatus.value === "failed"
        )
      }
    >
      <GamePanels
        registerBack={(back) => {
          panelBack = back;
          dew.registerBack(() => props.active() && back());
        }}
        section={dew.purchase === true ? "buy-dew" : "profile"}
        appName={props.appName}
        edition={dew.edition}
        waltPay={dew.waltPay === true}
        purchaseApp={dew.purchaseApp}
        app={dew.app}
        storage={dew.storage === true}
        social={false}
        invitation=""
        language={() => languageCodes[props.locale()]}
        locale={props.locale}
        panelHeader={buildHeader({
          title: () => (dew.purchase === true ? "Dew" : t(props.locale(), "profile")),
          hasBack: true,
          back: () => {
            if (!panelBack()) {
              props.onBack?.();
            }
          },
          backLabel: () => t(props.locale(), "back"),
          backIcon: <BackArrow />
        })}
        profileScreen={(active, actions) =>
          screen(
            () => props.active() && active(),
            <div>
              {actions}
              {props.actions}
            </div>
          )
        }
      />
    </div>
  );
}
