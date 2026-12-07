export interface PictureSet {name:string;app:string;title:string;first:number;count:number;desktopId:string;unlockId:string}

// Persisted offsets and unlock identities match Entity; append new sets and images.
export const pictureSets:PictureSet[] = [
  {"name":"werk","app":"werk","title":"Werkzeug","first":12,"count":28,"desktopId":"xyz.waozi.werk.desktop","unlockId":"00000000000000000000000000000006"},
  {"name":"shovey","app":"shovey","title":"Shovey","first":0,"count":8,"desktopId":"xyz.waozi.shovey.desktop","unlockId":"00000000000000000000000000000003"},
  {"name":"jungle","app":"jungle","title":"Jungle","first":8,"count":2,"desktopId":"xyz.waozi.jungle.desktop","unlockId":"00000000000000000000000000000002"},
  {"name":"wurm","app":"wurm","title":"Wurm","first":10,"count":1,"desktopId":"xyz.waozi.wurm.desktop","unlockId":"00000000000000000000000000000004"},
  {"name":"breeze","app":"breeze","title":"Inner Breeze","first":11,"count":1,"desktopId":"xyz.waozi.inbe.desktop","unlockId":"00000000000000000000000000000005"},
  {"name":"habits","app":"habits","title":"Habits","first":40,"count":8,"desktopId":"xyz.waozi.habits.desktop","unlockId":"00000000000000000000000000000007"},
];
export const setImages:string[] = [
  "assets/entity/shovey-0.png",
  "assets/entity/shovey-1.png",
  "assets/entity/shovey-2.png",
  "assets/entity/shovey-3.png",
  "assets/entity/shovey-4.png",
  "assets/entity/shovey-5.png",
  "assets/entity/shovey-6.png",
  "assets/entity/shovey-7.png",
  "assets/entity/jungle-tiger.png",
  "assets/entity/jungle-toucan.png",
  "assets/entity/wurm.png",
  "assets/entity/flowers.webp",
  "assets/entity/werk-0.png",
  "assets/entity/werk-1.png",
  "assets/entity/werk-2.png",
  "assets/entity/werk-3.png",
  "assets/entity/werk-4.png",
  "assets/entity/werk-5.png",
  "assets/entity/werk-6.png",
  "assets/entity/werk-7.png",
  "assets/entity/werk-8.png",
  "assets/entity/werk-9.png",
  "assets/entity/werk-10.png",
  "assets/entity/werk-11.png",
  "assets/entity/werk-12.png",
  "assets/entity/werk-13.png",
  "assets/entity/werk-14.png",
  "assets/entity/werk-15.png",
  "assets/entity/werk-16.png",
  "assets/entity/werk-17.png",
  "assets/entity/werk-18.png",
  "assets/entity/werk-19.png",
  "assets/entity/werk-20.png",
  "assets/entity/werk-21.png",
  "assets/entity/werk-22.png",
  "assets/entity/werk-23.png",
  "assets/entity/werk-24.png",
  "assets/entity/werk-25.png",
  "assets/entity/werk-26.png",
  "assets/entity/werk-27.png",
  "assets/entity/habits-0.png",
  "assets/entity/habits-1.png",
  "assets/entity/habits-2.png",
  "assets/entity/habits-3.png",
  "assets/entity/habits-4.png",
  "assets/entity/habits-5.png",
  "assets/entity/habits-6.png",
  "assets/entity/habits-7.png",
];

export function setForApp(app:string):number {
  for (let i=0;i<pictureSets.length;i++) if (pictureSets[i].app===app) return i;
  return -1;
}
export function setImage(set:number,index:number):string | undefined {
  if (Math.floor(set)!==set || set<0 || set>=pictureSets.length) return undefined;
  const choice=pictureSets[set];
  if (Math.floor(index)!==index || index<0 || index>=choice.count) return undefined;
  return setImages[choice.first+index];
}
export function findSetImage(path:string):{set:number;index:number} | undefined {
  for (let set=0;set<pictureSets.length;set++) {
    const choice=pictureSets[set];
    for (let i=0;i<choice.count;i++) if (setImages[choice.first+i]===path) return {set,index:i};
  }
  return undefined;
}
