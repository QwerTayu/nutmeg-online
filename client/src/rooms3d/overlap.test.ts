import { type MapId, TOWN, type Workshop, mapOf, withBuildings, workshopId } from "@nutmeg/shared";
import { BufferAttribute, BufferGeometry, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { expect, test } from "vitest";
import { feetAt } from "../town3d-world/relief";
import { EYE_HEIGHT } from "../view3d";
import { type PackedPart, type RoomOrder, packRoom, roomExtras } from "./pack";

// 自分の目線で足す面（天井と下向きの面）が、色の違うほかの面と同じ所に重なって、見える所でちらつかないか。
type Face = { readonly corners: readonly [Vector3, Vector3, Vector3]; readonly normal: Vector3; readonly at: number; readonly tone: readonly number[] };
function facesOf(parts: readonly PackedPart[]): Face[] {
  const faces: Face[] = [];
  for (const { at, skins } of parts) {
    const matrix = new Matrix4().makeRotationY(at.turn).setPosition(at.x, 0, at.z);
    for (const { position, index, color } of skins) for (let i = 0; i < index.length; i += 3) {
      const corner = (k: number) => new Vector3().fromArray(position, index[i + k]! * 3).applyMatrix4(matrix);
      const corners = [corner(0), corner(1), corner(2)] as const;
      const normal = corners[1].clone().sub(corners[0]).cross(corners[2].clone().sub(corners[0]));
      if (normal.lengthSq() < 1e-9) continue;
      normal.normalize();
      faces.push({ corners, normal, at: normal.dot(corners[0]), tone: [0, 1, 2].map(c => [0, 1, 2].reduce((sum, k) => sum + color[index[i + k]! * 4 + c]! / 65535, 0) / 3) });
    }
  }
  return faces;
}
const inside = (point: Vector3, { corners, normal }: Face) => corners.every((from, i) => {
  const to = corners[(i + 1) % 3]!;
  return to.clone().sub(from).cross(point.clone().sub(from)).dot(normal) / to.distanceTo(from) > 0.05;
});
const plane = ({ normal, at }: Face, shift = 0) => `${normal.toArray().map(v => Math.round(v * 50)).join()}|${Math.round(at * 4) + shift}`;
const within = ({ corners: [a, b, c] }: Face, [u, v]: readonly [number, number]) => a.clone().multiplyScalar(u / (u + v + 1)).addScaledVector(b, v / (u + v + 1)).addScaledVector(c, 1 / (u + v + 1));
// 深度の細かさ。300 ボクセル先で見分けられる差が、およそ 0.003。
const SAME = 0.005;

const shop = (kind: "PJ" | "TM", stage: number, members: number): Workshop => ({ plot: 4, name: "見本", kind, stage, members, color: "#2f8f83", built: 0, progress: 0 });
const named = (["belfry", "office", "tavern", "arena", "library", "market"] as const).map(order => [order, order, mapOf(TOWN, (order === "office" ? "harbor-office" : order) as MapId)] as const);
const shops = [shop("PJ", 1, 5), shop("PJ", 3, 30), shop("TM", 1, 7)].map(order => [`工房 ${order.kind} ${order.stage} 段 ${order.members} 人`, order, mapOf(withBuildings(TOWN, 0, [order]), workshopId(4))] as const);

test.each<readonly [string, RoomOrder, typeof named[number][2]]>([...named, ...shops])("%s で足す面は、見える所で、色の違う面と重ならない", (_, order, map) => {
  const extras = facesOf(roomExtras(order)), all = [...facesOf(packRoom(order).parts), ...extras], planes = new Map<string, Face[]>();
  for (const face of all) planes.set(plane(face), [...(planes.get(plane(face)) ?? []), face]);
  const spots = new Map<string, readonly [Vector3, Face]>();
  for (const face of extras) for (const other of [-1, 0, 1].flatMap(shift => planes.get(plane(face, shift)) ?? [])) {
    if (other === face || Math.abs(other.at - face.at) > SAME || other.normal.dot(face.normal) < 0.999) continue;
    if (Math.max(...other.tone.map((value, i) => Math.abs(value - face.tone[i]!))) <= 0.02) continue;
    for (const on of [face, other]) for (const mix of [[1, 1], [4, 1], [1, 4]] as const) {
      const point = within(on, mix);
      if (inside(point, face) && inside(point, other)) spots.set(point.toArray().map(v => Math.round(v / 3)).join(), [point, face]);
    }
  }
  const mesh = new Mesh(new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(all.flatMap(({ corners }) => corners.flatMap(v => v.toArray()))), 3)), new MeshBasicMaterial());
  const eyes = Array.from({ length: map.width * map.height }, (_, i) => ({ x: i % map.width, y: Math.floor(i / map.width) })).filter(tile => map.walkable(tile)).map(tile => {
    const feet = feetAt(map.id, tile);
    return feet.setY(feet.y + EYE_HEIGHT);
  });
  const ray = new Raycaster(), seen: string[] = [];
  for (const [point, { normal }] of spots.values()) {
    const near = eyes.filter(eye => normal.dot(eye.clone().sub(point)) > 0.5 && eye.distanceTo(point) < 200).sort((a, b) => a.distanceTo(point) - b.distanceTo(point));
    // 近い所から遠い所まで、8 か所から見る。
    const eye = near.filter((_, i) => i % Math.ceil(near.length / 8) === 0).find(from => {
      ray.set(from, point.clone().sub(from).normalize());
      return (ray.intersectObject(mesh)[0]?.distance ?? Infinity) > from.distanceTo(point) - 0.05;
    });
    if (eye) seen.push(`(${point.toArray().map(v => v.toFixed(1)).join()}) を (${eye.toArray().map(Math.round).join()}) から`);
  }
  expect(seen).toEqual([]);
}, 120_000);
