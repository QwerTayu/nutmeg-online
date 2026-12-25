// next.html の一覧。まだ建っていない建物の中と、これから町に足す物。
// 各ファイルは rooms(ctx) と yards(ctx) を書き出し、{ 名前: [札, 組み立てる関数] } を返す。
import * as halls from "./halls.js";
import * as dens from "./dens.js";
import * as arena from "./arena.js";
import * as npc from "./npc.js";
import * as creatures from "./creatures.js";
import * as fishing from "./fishing.js";
const parts = [halls, dens, arena, npc, creatures, fishing];
const list = (k, ctx) => Object.assign({}, ...parts.map(p => p[k]?.(ctx)));
export const places = ctx => ({ rooms: list("rooms", ctx), yards: list("yards", ctx) });
