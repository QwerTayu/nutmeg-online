import belfry from "../../assets/maps/belfry.json";
import top from "../../assets/maps/belfry-top.json";
import library from "../../assets/maps/library.json";
import market from "../../assets/maps/market.json";
import arena from "../../assets/maps/arena.json";
import tavern from "../../assets/maps/tavern.json";
import harborOfficeJson from "../../assets/maps/harbor-office.json";
import townJson from "../../assets/maps/town.json";
import { mapOf, parseTown } from "./town-map";

// 町の地図の JSON。キーがマップの ID（assets/maps/<ID>.json）。画面は、これを Phaser に読ませて描く。建物の中のマップを足したら、ここにも足す。
export const TOWN_JSON = { town: townJson, arena, tavern, "harbor-office": harborOfficeJson, library, market, belfry, "belfry-top": top } as const;
// 町の地図。サーバーも画面も、読み込んだときに 1 回だけ読んだこれを使う。
export const TOWN = parseTown(TOWN_JSON);
// 屋外の港町。船着場・広場の鐘楼とモニターがある。
export const OUTDOOR = mapOf(TOWN, TOWN.spawn.map);
