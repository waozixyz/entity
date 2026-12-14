export const abstractCount = 16;

export interface PictureSet {
  name: string;
  app: string;
  title: string;
  pictures: number[];
  columns: number;
  desktopId: string;
  unlockId: string;
}

// Persisted offsets and unlock identities match Entity; append new sets and images.
export const pictureSets: PictureSet[] = [
  {
    name: "werk",
    app: "werk",
    title: "Werkzeug",
    pictures: [
      12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
      32, 33, 34, 35, 36, 37, 38, 39
    ],
    columns: 8,
    desktopId: "xyz.waozi.werk.desktop",
    unlockId: "00000000000000000000000000000006"
  },
  {
    name: "shovey",
    app: "shovey",
    title: "Shovey",
    pictures: [0, 1, 2, 3, 4, 5, 6, 7],
    columns: 8,
    desktopId: "xyz.waozi.shovey.desktop",
    unlockId: "00000000000000000000000000000003"
  },
  {
    name: "jungle",
    app: "jungle",
    title: "Jungle",
    pictures: [8, 9],
    columns: 2,
    desktopId: "xyz.waozi.jungle.desktop",
    unlockId: "00000000000000000000000000000002"
  },
  {
    name: "wurm",
    app: "wurm",
    title: "Wurm",
    pictures: [10],
    columns: 1,
    desktopId: "xyz.waozi.wurm.desktop",
    unlockId: "00000000000000000000000000000004"
  },
  {
    name: "practice",
    app: "practice",
    title: "Practice",
    pictures: [11, 48, 49, 50, 51, 52, 53, 54],
    columns: 4,
    desktopId: "xyz.waozi.practice.desktop",
    unlockId: "00000000000000000000000000000005"
  },
  {
    name: "habits",
    app: "habits",
    title: "Habits",
    pictures: [40, 41, 42, 43, 44, 45, 46, 47],
    columns: 8,
    desktopId: "xyz.waozi.habits.desktop",
    unlockId: "00000000000000000000000000000007"
  }
];
export const setImages: string[] = [
  "shovey/0",
  "shovey/1",
  "shovey/2",
  "shovey/3",
  "shovey/4",
  "shovey/5",
  "shovey/6",
  "shovey/7",
  "jungle/tiger",
  "jungle/toucan",
  "wurm",
  "practice/taichi-embrace-tree",
  "werk/0",
  "werk/1",
  "werk/2",
  "werk/3",
  "werk/4",
  "werk/5",
  "werk/6",
  "werk/7",
  "werk/8",
  "werk/9",
  "werk/10",
  "werk/11",
  "werk/12",
  "werk/13",
  "werk/14",
  "werk/15",
  "werk/16",
  "werk/17",
  "werk/18",
  "werk/19",
  "werk/20",
  "werk/21",
  "werk/22",
  "werk/23",
  "werk/24",
  "werk/25",
  "werk/26",
  "werk/27",
  "habits/0",
  "habits/1",
  "habits/2",
  "habits/3",
  "habits/4",
  "habits/5",
  "habits/6",
  "habits/7",
  "practice/single-whip",
  "practice/brush-knee",
  "practice/yoga-tree",
  "practice/warrior-two",
  "practice/meditation-ivory",
  "practice/meditation-indigo",
  "practice/mindful-breathing"
];
