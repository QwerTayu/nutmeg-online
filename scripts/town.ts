import { readdirSync, readFileSync } from "node:fs";
import { mapOf, parseTown } from "../shared/src/town-map.ts";

const MAPS = new URL("../assets/maps/", import.meta.url);

// 町の地図。assets/maps の JSON を全部読む。ファイル名がマップの ID。
export const TOWN = parseTown(
  Object.fromEntries(
    readdirSync(MAPS)
      .filter((file) => file.endsWith(".json"))
      .map((file) => [file.replace(/\.json$/, ""), JSON.parse(readFileSync(new URL(file, MAPS), "utf8"))]),
  ),
);
// 屋外の港町。
export const OUTDOOR = mapOf(TOWN, TOWN.spawn.map);
