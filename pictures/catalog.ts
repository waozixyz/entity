export interface ClassicPicture {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Original profile picture IDs and source rectangles; unrelated to UI icon IDs.
export const classicPictures: ClassicPicture[] = [
  { id: 41, name: "pfp/bambus", x: 0, y: 0, width: 128, height: 128 },
  { id: 42, name: "pfp/bird", x: 128, y: 0, width: 128, height: 128 },
  { id: 43, name: "pfp/bowl", x: 256, y: 0, width: 128, height: 128 },
  { id: 44, name: "pfp/bush", x: 384, y: 0, width: 128, height: 128 },
  { id: 45, name: "pfp/butterfly", x: 512, y: 0, width: 128, height: 128 },
  { id: 46, name: "pfp/cactus", x: 0, y: 128, width: 128, height: 128 },
  { id: 47, name: "pfp/coffee", x: 128, y: 128, width: 128, height: 128 },
  { id: 48, name: "pfp/dragonfly", x: 256, y: 128, width: 128, height: 128 },
  { id: 49, name: "pfp/fireplace", x: 384, y: 128, width: 128, height: 128 },
  { id: 50, name: "pfp/flower1", x: 512, y: 128, width: 128, height: 128 },
  { id: 51, name: "pfp/flower2", x: 0, y: 256, width: 128, height: 128 },
  { id: 52, name: "pfp/fox", x: 128, y: 256, width: 128, height: 128 },
  { id: 53, name: "pfp/heart", x: 256, y: 256, width: 128, height: 128 },
  { id: 54, name: "pfp/incense", x: 384, y: 256, width: 128, height: 128 },
  { id: 55, name: "pfp/lotus", x: 512, y: 256, width: 128, height: 128 },
  { id: 56, name: "pfp/mountain", x: 0, y: 384, width: 128, height: 128 },
  { id: 57, name: "pfp/mushroom", x: 128, y: 384, width: 128, height: 128 },
  { id: 58, name: "pfp/palm", x: 256, y: 384, width: 128, height: 128 },
  { id: 59, name: "pfp/person1", x: 384, y: 384, width: 128, height: 128 },
  { id: 60, name: "pfp/rainbow", x: 512, y: 384, width: 128, height: 128 },
  { id: 61, name: "pfp/tent", x: 0, y: 512, width: 128, height: 128 },
  { id: 62, name: "pfp/tree1", x: 128, y: 512, width: 128, height: 128 },
  { id: 63, name: "pfp/tree2", x: 256, y: 512, width: 128, height: 128 },
  { id: 64, name: "pfp/tree3", x: 384, y: 512, width: 128, height: 128 },
  { id: 65, name: "pfp/tree4", x: 512, y: 512, width: 128, height: 128 },
  { id: 124, name: "pfp/cat", x: 0, y: 640, width: 128, height: 128 },
  { id: 125, name: "pfp/turtle", x: 128, y: 640, width: 128, height: 128 },
  { id: 126, name: "pfp/moon", x: 256, y: 640, width: 128, height: 128 }
];
