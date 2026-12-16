import townJson from "../../assets/maps/town.json";
import { parseTownMap } from "./town-map";

// 町の地図。サーバーも画面も、読み込んだときに 1 回だけ読んだこれを使う。
export const TOWN_MAP = parseTownMap(townJson);
