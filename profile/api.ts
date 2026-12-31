import {
  connectPairingScanner as registerScanner,
  offerDirectPairing as registerDirectPairing,
  offerPairing as registerPairing
} from "../account/server";
export type { PairingProtocol, PairingScanner, ScanStatus } from "../account/server";
import { AccountSection as Account } from "../account/section";
import { accountOrigin as origin } from "../account/origin";
import { accountUsername as username } from "../account/known";
import {
  standaloneAccountsDue as startedDue,
  startStandaloneAccounts as start
} from "../account/standalone";
import {
  accountLocal as local,
  dewAccount as dew,
  hostAccount as owner,
  signedInAccount as signedIn
} from "../account/temporary";
import {
  allowGuestDew as allowDew,
  openGuestDew as openDew,
  hostSession as session,
  accountStatus as status,
  cancelAccount as cancel,
  observeHostAccounts as observe,
  refreshAccount as refresh,
} from "../account/state";
import { pictureFromHost as decodePicture } from "../pictures/host";
import { ProfilePicture as Picture } from "../pictures/image";
import { ProfileScreen as Screen } from "../screens/native-profile";
import {
  chooseProfileLanguage as chooseLanguage,
  migrateProfileLanguage as migrateLanguage,
  migrateProfileStyle as migrateStyle,
  profile as current,
  profileLanguage as language,
  profileLanguageReady as languageReady,
  profilePicture as picture,
} from "./state";
import { profileStore as store } from "./store";
import {
  guestDewConnected as guestConnected,
  guestDewScope as guestScope,
  guestDewSession as guestSession
} from "./guest-dew";
import { knownAward } from "./award-ledger";

export type {
  AwardRule,
  AwardLedger,
  AwardSource,
  AwardMeasurements,
} from "./award-ledger";
export const registeredAward = knownAward;
import { createAchievements as registry } from "./achievements";

export type {
  Achievement,
  AchievementRegistry,
  AchievementApp,
} from "./achievements";
import { applyProfileStyle as applyStyle, profileTheme as theme } from "./theme";
import { ProfileAction as Action } from "./action";

export type { PictureChoice } from "../pictures/choice";
export type { ProfileActionProps } from "./action";
export type { ProfileDewOptions } from "../screens/native-profile";

// One compiled library keeps account and profile signals shared by all consumers.
export const AccountSection = Account;
export const offerPairing = registerPairing;
export const connectPairingScanner = registerScanner;
export const offerDirectPairing = registerDirectPairing;
export const startStandaloneAccounts = start;
export const standaloneAccountsDue = startedDue;
export const accountOwner = owner;
export const accountLocal: { readonly value: boolean } = local;
export const signedInAccount: { readonly value: string } = signedIn;
/** The account whose Dew is shown and spent here: signed in, or a guest. */
export const dewAccount: { readonly value: string } = dew;
export const allowGuestDew = allowDew;
export const openGuestDew = openDew;
export const guestDewConnected = guestConnected;
export const guestDewScope = guestScope;
export const guestDewSession = guestSession;
export const accountUsername: { readonly value: string } = username;
export const accountOrigin = origin;
export const accountSession = session;
export const accountStatus = status;
export const cancelAccount = cancel;
export const observeAccounts = observe;
export const refreshAccount = refresh;
export const pictureFromHost = decodePicture;
export const ProfilePicture = Picture;
export const ProfileScreen = Screen;
export const ProfileAction = Action;
export const profileTheme = theme;
export const applyProfileStyle = applyStyle;
export const createAchievements = registry;
export const profile = current;
export const profilePicture = picture;
export const profileLanguage = language;
export const profileLanguageReady = languageReady;
export const chooseProfileLanguage = chooseLanguage;
export const migrateProfileLanguage = migrateLanguage;
export const migrateProfileStyle = migrateStyle;
export const profileStore = store;
import {
  askLumi as ask,
  lumiTurn as turn,
  sendFeedback as feedback,
  canUseLumi as chatReady,
  canTranscribeVoice as voiceReady,
  transcribeVoice as voiceText,
} from "./lumi";

export const askLumi = ask;
export const lumiTurn = turn;
export const sendFeedback = feedback;
export const canUseLumi = chatReady;
export const canTranscribeVoice = voiceReady;
export const transcribeVoice = voiceText;
