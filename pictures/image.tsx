import type {PictureChoice} from "./choice";
import {validPicture} from "./choice";
import {classicPictures} from "./catalog";
import {classicAtlas,abstracts,collectionImages} from "./images";

export function pictureImage(choice:PictureChoice) {
  if (!validPicture(choice)) return undefined;
  if (choice.picture_kind===1) return {image:abstracts[choice.abstract_picture],x:0,y:0,width:0,height:0,round:true};
  if (choice.picture_kind===3) return {image:collectionImages[choice.set_picture],x:0,y:0,width:0,height:0,round:true};
  // Entity renders this Classic selection with its detailed flower artwork.
  if (choice.picture===9) return {image:collectionImages[11],x:0,y:0,width:0,height:0,round:false};
  const crop=classicPictures[choice.picture];
  return {image:classicAtlas,x:crop.x,y:crop.y,width:crop.width,height:crop.height,round:false};
}
export function ProfilePicture(props:{choice:()=>PictureChoice;size?:number;label:()=>string}) {
  return <img when={validPicture(props.choice())} src={pictureImage(props.choice())!.image}
    srcX={pictureImage(props.choice())!.x} srcY={pictureImage(props.choice())!.y}
    srcWidth={pictureImage(props.choice())!.width} srcHeight={pictureImage(props.choice())!.height}
    width={props.size ?? 64} height={props.size ?? 64} alt={props.label()}
    style={`border-radius:${pictureImage(props.choice())!.round ? Math.floor((props.size ?? 64)/2) : 0}px`}/>;
}
