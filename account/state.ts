import {signal} from "ziran/ui";
import {selectProfile,profile,profileStatus} from "../profile/state";
import type {AccountChange,AccountStore} from "./store";

let store:AccountStore|undefined;
let actionOwner="";
const listeners:((owner:string,status:string)=>void)[]=[];
export const accountsAvailable=signal(false);
export const accountOwner=signal(""),accountStatus=signal("ok");
export const accountAction=signal(""),keepLocalProfile=signal(false);
function notify() {for(let i=0;i<listeners.length;i++) listeners[i](accountOwner.value,accountStatus.value);}
export function refreshAccount() {
  if(store===undefined) return;
  const current=store.read();
  accountStatus.value=current.ok?"ok":current.error;
  if(!current.ok) {profileStatus.value="read-error";notify();return;}
  const owner=current.keys===undefined?"":current.keys.accountId;
  accountOwner.value=owner;selectProfile(owner);
  if(profileStatus.value!=="ok") accountStatus.value="profile";
  notify();
}
function accept(result:AccountChange) {
  accountStatus.value=result.ok?"ok":result.error;
  if(!result.ok) return;
  accountAction.value="";refreshAccount();
}
export function requestAccount(action:string) {
  actionOwner=accountOwner.value;accountAction.value=action;accountStatus.value="ok";
  keepLocalProfile.value=profile.value.name!=="" || profile.value.intention!=="";
}
export function createAccount() {if(store!==undefined) accept(store.create(actionOwner,keepLocalProfile.value));}
export function signOut() {if(store!==undefined) accept(store.signOut(actionOwner));}
export function cancelAccount() {accountAction.value="";}
export function connectAccounts(value:AccountStore) {
  store=value;accountsAvailable.value=true;refreshAccount();
}
export function observeAccounts(listener:(owner:string,status:string)=>void) {
  listeners.push(listener);listener(accountOwner.value,accountStatus.value);
}
