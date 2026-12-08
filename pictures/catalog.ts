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
  { id: 41, name: "pfp/bambus", x: 0, y: 0, width: 64, height: 64 },
  { id: 42, name: "pfp/bird", x: 64, y: 0, width: 64, height: 64 },
  { id: 43, name: "pfp/bowl", x: 128, y: 0, width: 64, height: 64 },
  { id: 44, name: "pfp/bush", x: 192, y: 0, width: 64, height: 64 },
  { id: 45, name: "pfp/butterfly", x: 256, y: 0, width: 64, height: 64 },
  { id: 46, name: "pfp/cactus", x: 0, y: 64, width: 64, height: 64 },
  { id: 47, name: "pfp/coffee", x: 64, y: 64, width: 64, height: 64 },
  { id: 48, name: "pfp/dragonfly", x: 128, y: 64, width: 64, height: 64 },
  { id: 49, name: "pfp/fireplace", x: 192, y: 64, width: 64, height: 64 },
  { id: 50, name: "pfp/flower1", x: 256, y: 64, width: 64, height: 64 },
  { id: 51, name: "pfp/flower2", x: 0, y: 128, width: 64, height: 64 },
  { id: 52, name: "pfp/fox", x: 64, y: 128, width: 64, height: 64 },
  { id: 53, name: "pfp/heart", x: 128, y: 128, width: 64, height: 64 },
  { id: 54, name: "pfp/incense", x: 192, y: 128, width: 64, height: 64 },
  { id: 55, name: "pfp/lotus", x: 256, y: 128, width: 64, height: 64 },
  { id: 56, name: "pfp/mountain", x: 0, y: 192, width: 64, height: 64 },
  { id: 57, name: "pfp/mushroom", x: 64, y: 192, width: 64, height: 64 },
  { id: 58, name: "pfp/palm", x: 128, y: 192, width: 64, height: 64 },
  { id: 59, name: "pfp/person1", x: 192, y: 192, width: 64, height: 64 },
  { id: 60, name: "pfp/rainbow", x: 256, y: 192, width: 64, height: 64 },
  { id: 61, name: "pfp/tent", x: 0, y: 256, width: 64, height: 64 },
  { id: 62, name: "pfp/tree1", x: 64, y: 256, width: 64, height: 64 },
  { id: 63, name: "pfp/tree2", x: 128, y: 256, width: 64, height: 64 },
  { id: 64, name: "pfp/tree3", x: 192, y: 256, width: 64, height: 64 },
  { id: 65, name: "pfp/tree4", x: 256, y: 256, width: 64, height: 64 },
  { id: 124, name: "pfp/cat", x: 0, y: 320, width: 64, height: 64 },
  { id: 125, name: "pfp/turtle", x: 64, y: 320, width: 64, height: 64 },
  { id: 126, name: "pfp/moon", x: 128, y: 320, width: 64, height: 64 }
];
