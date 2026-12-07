import type {DocumentStorage} from "../../../modules/storage/documents";
import {defaultProfile,readProfile,writeProfile} from "./model";
import type {Profile} from "./model";
import type {PictureChoice} from "../pictures/choice";
import {stampAppearance} from "../appearance";

// The host supplies a scope. This store never chooses an account, reads keys
// or copies a guest profile into an account.
export function profileStore(storage:DocumentStorage) {
  function read() {
    const document=storage.read("entity.json");
    if (!document.ok) return {ok:false,missing:false,value:defaultProfile()};
    if (document.missing) return {ok:true,missing:true,value:defaultProfile()};
    const value=readProfile(document.text);
    return {ok:value!==undefined,missing:false,value:value ?? defaultProfile()};
  }
  function write(profile:Profile):boolean {
    const document=writeProfile(profile);
    return document!==undefined && storage.write("entity.json",document);
  }
  return {read,write,
    choose:(choice:PictureChoice,now:number)=>{
      const current=read();
      if (!current.ok) return undefined;
      const appearance=stampAppearance(current.value,choice,now);
      if (!appearance) return undefined;
      const value=current.value;
      value.picture_kind=appearance.picture_kind;value.picture=appearance.picture;
      value.abstract_picture=appearance.abstract_picture;value.set_picture=appearance.set_picture;
      value.appearance_changed=appearance.appearance_changed;
      return write(value) ? value : undefined;
    },
  };
}
