import type {RemovableDocuments} from "../../../modules/storage/documents";
import {createKeys,readKeys,validate,writeKeys} from "../../../modules/mesh/keys";
import type {AccountKeys,KeyProvider} from "../../../modules/mesh/keys";
import {profileStore} from "../profile/store";
import {initialPicture} from "../pictures/choice";

export type AccountRead={ok:true;keys:AccountKeys|undefined}|{ok:false;error:string};
export type AccountChange={ok:true;owner:string}|{ok:false;error:string};
export interface Selection {expectedOwner:string;keepProfile:boolean;created:boolean}
export interface AccountStore {
  read:()=>AccountRead;
  select:(keys:AccountKeys,choice:Selection)=>AccountChange;
  create:(expectedOwner:string,keepProfile:boolean)=>AccountChange;
  restore:(text:string,expectedOwner:string,keepProfile:boolean)=>AccountChange;
  signOut:(expectedOwner:string)=>AccountChange;
}
// Entity owns the selection. Hosts supply private documents and key operations;
// importing this store does not bind a provider or start a network operation.
export function accountStore(storage:RemovableDocuments,provider:KeyProvider):AccountStore {
  function read():AccountRead {
    const saved=storage.read("account.key");
    if(!saved.ok) return {ok:false,error:"read"};
    if(saved.missing) return {ok:true,keys:undefined};
    const decoded=readKeys(saved.text,provider);
    return decoded.ok?decoded:{ok:false,error:decoded.error};
  }
  function select(keys:AccountKeys,choice:Selection):AccountChange {
    const next=validate(keys,provider);if(!next.ok) return next;
    const current=read();if(!current.ok) return current;
    const previous=current.keys===undefined?"":current.keys.accountId;
    if(previous!==choice.expectedOwner) return {ok:false,error:"changed"};
    const owner=next.keys.accountId,target=profileStore(storage,owner),saved=target.read();
    if(!saved.ok) return {ok:false,error:"profile"};
    if(previous!==owner && (saved.missing || choice.keepProfile)) {
      let value=saved.value;
      if(choice.keepProfile) {
        const local=profileStore(storage,previous).read();
        if(!local.ok) return {ok:false,error:"profile"};
        value=local.value;value.owner_id=owner;
      }
      if(choice.created) {value.picture_kind=0;value.picture=initialPicture(owner,value.pictures);}
      if(!target.write(value)) return {ok:false,error:"write"};
    }
    const text=writeKeys(next.keys);
    if(text===undefined || !storage.write("account.key",text)) return {ok:false,error:"write"};
    return {ok:true,owner};
  }
  function create(expectedOwner:string,keepProfile:boolean):AccountChange {
    const generated=createKeys(provider);
    return generated.ok?select(generated.keys,{expectedOwner,keepProfile,created:true}):generated;
  }
  function restore(text:string,expectedOwner:string,keepProfile:boolean):AccountChange {
    const decoded=readKeys(text,provider);
    return decoded.ok?select(decoded.keys,{expectedOwner,keepProfile,created:false}):decoded;
  }
  function signOut(expectedOwner:string):AccountChange {
    const current=read();if(!current.ok) return current;
    const owner=current.keys===undefined?"":current.keys.accountId;
    if(owner!==expectedOwner) return {ok:false,error:"changed"};
    return storage.remove("account.key")?{ok:true,owner:""}:{ok:false,error:"write"};
  }
  return {read,select,create,restore,signOut};
}
