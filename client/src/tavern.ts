import type Phaser from "phaser";
import { tables } from "@nutmeg/shared";

type Brush = { rect(x:number,y:number,w:number,h:number,c:number,alpha?:number):void };

export function drawTavern(scene: Phaser.Scene, x:number, y:number, inside:boolean) {
  const g = scene.add.graphics({x,y}).setScale(2);
  const brush: Brush = {
    rect(x,y,w,h,c,alpha=1) { g.fillStyle(c,alpha).fillRect(x,y,w,h); },
  };
  if (inside) tavernInside(brush);
  else tavernOutside(brush);
}

function floor(s:Brush,x:number,y:number,w:number,h:number,base:number,line:number){ s.rect(x,y,w,h,base); for(let i=0;i<h;i+=4){ s.rect(x,y+i+3,w,1,line); for(let j=(i/4*5)%12;j<w;j+=12) s.rect(x+j,y+i,1,3,line);} }
function disc(s:Brush,cx:number,cy:number,r:number,c:number,alpha=1){ for(let dy=-r;dy<r;dy++){ const w=Math.round(Math.sqrt(r*r-(dy+0.5)*(dy+0.5))); s.rect(cx-w,cy+dy,2*w,1,c,alpha);} }
// 酒場の中: 22×15 マス。上 2 マスが壁。丸テーブル 10 卓（椅子 4 脚）とカウンター 6 席
function tavernInside(s:Brush){
  const T=16, W=22*T, H=15*T;
  floor(s,0,32,W,H-32,0x8a5c38,0x6a4426);
  s.rect(0,32,W,3,0x4a2e1c); // 壁ぎわの影
  // 壁: 下は石、上は板張りと梁
  s.rect(0,0,W,32,0x6e4a2c); for(let i=0;i<W;i+=8) s.rect(i,0,1,20,0x5a3a22); s.rect(0,0,W,3,0x3a2414); s.rect(0,8,W,2,0x4a2e1c);
  for(let i=0;i<W;i+=12){ s.rect(i,20,11,5,0x8f877e); s.rect(i+6,26,11,5,0x8f877e);} s.rect(0,20,W,1,0x5e574f); s.rect(0,25,W,1,0x5e574f); s.rect(0,31,W,1,0x4a443d);
  // 窓（夜の青と、窓辺の花）
  for(const wx of [92,140,176]){ s.rect(wx,4,20,14,0x3a2414); s.rect(wx+2,6,16,10,0x2c3e6a); s.rect(wx+2,6,16,3,0x3d568a); s.rect(wx+9,6,2,10,0x3a2414); s.rect(wx+1,17,18,3,0x6e4a2c); for(let i=0;i<4;i++) s.rect(wx+2+i*4,15,3,3,[0xe86a7a,0xf0c94a,0xe86a7a,0x8ad07a][i]!); }
  // 暖炉（石組み、火、薪）と前の敷物
  s.rect(10,-0,44,36,0x77706a); for(let i=0;i<4;i++) for(let j=0;j<5;j++) s.rect(12+j*8+(i%2)*4,2+i*8,7,7,0x8f877e);
  s.rect(6,30,52,6,0x5e574f); s.rect(20,14,24,20,0x1e140e); s.rect(22,24,20,10,0xff7a2a); s.rect(26,20,12,8,0xffb347); s.rect(30,18,4,4,0xffe08a); s.rect(22,32,20,2,0x5a3a22);
  s.rect(8,40,56,30,0x7a2e2e); s.rect(10,42,52,26,0x9a3a34); s.rect(14,46,44,18,0x7a2e2e); for(let i=0;i<5;i++) s.rect(18+i*9,54,4,2,0xe0b84a);
  // グランドピアノ（鍵盤は左向き、左に椅子）
  { const px=114, py=40;
    const cols: [number,number][]=[[0,34],[0,34],[0,34],[0,34],[0,34],[0,34],[0,34],[0,34],[0,34],[0,34],[0,34],[0,33],[0,32],[0,30],[0,27],[0,23],[0,19],[0,15],[0,12],[1,8]];
    s.rect(px+3,py+34,42,3,0x0,0.25);
    cols.forEach(([t,b],j)=>{ s.rect(px+6+j*2,py+t,2,b-t,0x16161a); });
    cols.forEach(([t,b],j)=>{ if(j>0 && j<19) s.rect(px+6+j*2,py+t+2,2,Math.max(0,b-t-4),0x24242c); });
    for(let i=2;i<18;i++) s.rect(px+6+(19-i)*2-2,py+6+i,1,1,0x4a4a58);
    s.rect(px+24,py+4,1,26,0x3a3a46);
    s.rect(px,py,6,34,0x16161a); s.rect(px+1,py+2,4,30,0xf4f0e6); for(let i=0;i<10;i++) if(i%7!==2 && i%7!==6) s.rect(px+1,py+3+i*3,2,2,0x16161a);
    s.rect(px+8,py+12,6,10,0xf0ead8); s.rect(px+9,py+13,1,8,0x8a8478); s.rect(px+11,py+13,1,8,0x8a8478);
    s.rect(px-12,py+8,6,18,0x16161a); s.rect(px-11,py+9,4,16,0x5a3a6a);
  }
  // カウンター（L 字）と酒の棚、腰かけ 6 脚
  s.rect(204,4,140,16,0x3a2414); for(let i=0;i<22;i++) s.rect(207+i*6,6+(i%2)*6,3,5,[0x6ea05c,0xc85a4a,0xe0b84a,0x5b8fc4,0xd8d0c0][i%5]!); s.rect(204,11,140,1,0x5a3a22);
  s.rect(200,40,148,14,0x4a2e1c); s.rect(201,40,146,10,0xb07a46); s.rect(201,41,146,1,0xd29c62); s.rect(200,40,14,30,0x4a2e1c); s.rect(201,40,12,28,0xb07a46);
  for(const mx of [230,262,300]){ s.rect(mx,42,5,6,0xe8d8b0); s.rect(mx+1,41,3,2,0xfff4d0); }
  for(let i=0;i<6;i++) disc(s,228+i*20,64,5,0x5a3822), disc(s,228+i*20,64,3,0xa06a3c);
  // 丸テーブル 10 卓
  tables.forEach(([x,y],k)=>{
    const tx=x*16+8, ty=y*16+8;
    disc(s,tx,ty,30,0xffbe6e,0.08); disc(s,tx,ty,20,0xffbe6e,0.08);
    const turn=(k*30%90)*Math.PI/180;
    for(const [cx,cy] of [0,1,2,3].map(q=>{ const a=turn+q*Math.PI/2; return [Math.round(17*Math.sin(a)),Math.round(-17*Math.cos(a))] as const; })){ disc(s,tx+cx,ty+cy,5,0x4a2e1c); disc(s,tx+cx,ty+cy,4,0x8a5a34); }
    disc(s,tx,ty+1,11,0x3a2414); disc(s,tx,ty,11,0x6e4a2c); disc(s,tx,ty,10,0xb07a46); disc(s,tx-2,ty-2,6,0xc28a52);
    s.rect(tx-1,ty-4,2,4,0xf4ecd8); s.rect(tx-1,ty-5,2,1,0xffb347); s.rect(tx-7,ty+2,3,4,0xe8d8b0); s.rect(tx+4,ty-1,3,4,0xe8d8b0); s.rect(tx+1,ty+4,4,2,0xc85a4a);
  });
  // 植木、奥の部屋の扉、入口
  for(const [gx,gy] of [[4,214],[340,100]] as const){ s.rect(gx,gy+6,12,10,0x6e4a2c); disc(s,gx+6,gy+4,7,0x3e6b3a); disc(s,gx+5,gy+2,4,0x5e8f4a); }
  s.rect(W-6,128,6,28,0x3a2414); s.rect(W-5,130,5,24,0x6e4a2c); s.rect(W-5,141,2,2,0xe0b84a);
  s.rect(160,H-10,32,10,0x3a2414); s.rect(164,H-8,24,8,0x7a2e2e); s.rect(166,H-6,20,4,0x9a3a34);
}
// 酒場の外: 6×6 マス（下の地面）に、屋根と煙突が上に 2 マスはみ出す
function tavernOutside(s:Brush){
  const W=96, H=128, B=32;
  s.rect(0,B,W,96,0x6ea05c); for(let i=0;i<14;i++) s.rect((i*29)%92,B+4+(i*17)%88,2,1,0x5e8f4a);
  s.rect(0,H-14,W,14,0xc9b48a); s.rect(0,H-14,W,1,0xb09a70);
  // 煙突と煙
  s.rect(70,6,10,22,0x77706a); s.rect(69,4,12,4,0x5e574f); for(const [x,y,r] of [[76,2,4],[80,-3,3],[84,-8,2]] as const) if(y-r>=0) disc(s,x,y,r,0xdcdcdc,0.6);
  // 屋根（急な切妻、屋根窓）
  for(let i=0;i<14;i++){ const inset=Math.max(0,12-i); s.rect(2+inset,14+i*3,W-4-2*inset,3, i%2?0x8e3b2a:0xa4483a); for(let j=2+inset+(i%2)*4;j<W-4-inset;j+=8) s.rect(j,14+i*3,1,3,0x6a2a1e); }
  s.rect(0,54,W,3,0x5a2018);
  s.rect(40,20,16,16,0x6a2a1e); s.rect(42,22,12,12,0xd9c7a0); s.rect(44,24,8,8,0xffd27a); s.rect(47,24,2,8,0x5a3a22); s.rect(38,18,20,3,0x8e3b2a);
  // 2 階: 漆喰と梁、窓と花箱
  s.rect(6,57,84,25,0xe6d6b0); for(const x of [6,26,48,68,88]) s.rect(x,57,2,25,0x5a3a22); s.rect(6,57,84,2,0x5a3a22); s.rect(6,80,84,2,0x5a3a22);
  for(let i=0;i<4;i++){ s.rect(8+i*20,59,1,21,0x5a3a22); }
  for(const x of [12,32,54,74]){ s.rect(x,61,10,10,0x3a2414); s.rect(x+1,62,8,8,0xffd27a); s.rect(x+4,62,1,8,0x3a2414); s.rect(x+1,65,8,1,0x3a2414); s.rect(x-1,71,12,3,0x6e4a2c); s.rect(x,70,3,2,0xe86a7a); s.rect(x+4,70,3,2,0xf0c94a); s.rect(x+8,70,2,2,0xe86a7a); }
  // 1 階: 石積み、大きな窓、扉とひさし
  s.rect(4,82,88,32,0x8f877e); for(let i=0;i<4;i++) for(let j=0;j<11;j++) s.rect(5+j*8+(i%2)*4,83+i*8,7,7,0xa49c92);
  for(const x of [10,64]){ s.rect(x,88,22,16,0x3a2414); s.rect(x+2,90,18,12,0xffc86a); s.rect(x+10,90,2,12,0x3a2414); s.rect(x+2,95,18,1,0x3a2414); }
  s.rect(36,84,24,6,0x7a2e2e); for(let i=0;i<6;i++) s.rect(36+i*4,84,2,6,0xe8d8b0); s.rect(36,90,24,1,0x5a2018);
  s.rect(40,91,16,23,0x3a2414); s.rect(42,93,12,21,0x7a4a2a); s.rect(47,93,1,21,0x5a3a22); s.rect(51,103,2,2,0xe0b84a);
  // 角灯
  for(const x of [35,58]){ s.rect(x,94,3,5,0x2a2a2a); s.rect(x,95,3,3,0xffd36a); disc(s,x+1,96,6,0xffd278,0.18); }
  // 看板（ジョッキ）
  s.rect(88,62,8,2,0x2a2a2a); s.rect(92,64,1,4,0x2a2a2a); s.rect(84,68,12,11,0x5e3b1c); s.rect(85,69,10,9,0x8a5a34); s.rect(87,71,5,6,0xe0b84a); s.rect(92,72,2,3,0xe0b84a); s.rect(87,70,5,2,0xfff4d0);
  // 外の樽と腰かけ
  s.rect(4,112,10,12,0x6e4a2c); s.rect(5,113,8,10,0x9a6a3c); s.rect(4,116,10,1,0x3a2a1a); s.rect(4,120,10,1,0x3a2a1a);
  s.rect(70,116,18,4,0x6e4a2c); s.rect(72,120,2,4,0x4a2e1c); s.rect(84,120,2,4,0x4a2e1c);
}
