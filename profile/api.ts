import { startStandaloneAccounts as start } from "../account/standalone";
import {
  accountOwner as owner,
  accountSession as session,
  accountStatus as status,
  observeAccounts as observe,
  refreshAccount as refresh
} from "../account/state";
import { pictureFromHost as decodePicture } from "../pictures/host";
import { ProfilePicture as Picture } from "../pictures/image";
import { ProfileScreen as Screen } from "../screens/profile";
import { profile as current, profilePicture as picture } from "./state";

export type { PictureChoice } from "../pictures/choice";

// One compiled library keeps account and profile signals shared by all consumers.
export const startStandaloneAccounts = start;
export const accountOwner = owner;
export const accountSession = session;
export const accountStatus = status;
export const observeAccounts = observe;
export const refreshAccount = refresh;
export const pictureFromHost = decodePicture;
export const ProfilePicture = Picture;
export const ProfileScreen = Screen;
export const profile = current;
export const profilePicture = picture;
