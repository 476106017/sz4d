'use strict';
// ───────── 家具：比体素更细的小盒子。渲染（FS_WORLD）与碰撞（level.js）共用同一份数据 ─────────
// 每件家具沿 x/z 可转 4 个方向，自动切成一格一格；每种不同的格子内容得到一个体素类型编号（≥ 16）
const FURN_MAX = 12, FURN = [], HULL = [], FURNITURE = {}; // FURN = 画面与子弹用的精细形状；HULL = 船体碰撞用的外壳（每格一个盒子，没有能卡住船的缝）
// 材质编号，与 render.js 的 mat 对应
const M_LEATHER = 1, M_WOOD = 2, M_METAL = 3, M_BOARD = 4, M_PAINT = 5, M_GLASS = 6, M_LIGHT = 7, M_RUBBER = 8, M_LEAF = 9, M_FLOWER = 10, M_POT = 11, M_RAIL = 12, M_STEP = 13, M_SCREEN = 14, M_PAPER = 15, M_BARK = 16;
{
  const ids = new Map(); let next = 16;
  const turn = ([x0, y0, z0, x1, y1, z1, m]) => [1 - z1, y0, x0, 1 - z0, y1, x1, m]; // 格内绕竖轴转 90°：+z → −x
  const def = (name, boxes) => { // 坐标从 0 开始，正面朝 +z
    const cells = new Map();
    for (const [x0, y0, z0, x1, y1, z1, m] of boxes) for (let x = Math.floor(x0); x < x1; x++) for (let y = Math.floor(y0); y < y1; y++) for (let z = Math.floor(z0); z < z1; z++) {
      const b = [Math.max(0, x0 - x), Math.max(0, y0 - y), Math.max(0, z0 - z), Math.min(1, x1 - x), Math.min(1, y1 - y), Math.min(1, z1 - z), m].map(v => +v.toFixed(3)), k = x + ',' + y + ',' + z;
      if (b[3] - b[0] < .001 || b[4] - b[1] < .001 || b[5] - b[2] < .001) continue; if (!cells.has(k)) cells.set(k, { d: [x, y, z], b: [] }); cells.get(k).b.push(b);
    }
    let list = [...cells.values()]; FURNITURE[name] = [];
    for (let r = 0; r < 4; r++) {
      FURNITURE[name].push(list.map(c => { const key = JSON.stringify(c.b.slice().sort()); if (!ids.has(key)) { if (next > 255 || c.b.length > FURN_MAX) throw new Error('家具太多或太复杂 ' + name); ids.set(key, next); FURN[next++] = c.b; } return { d: c.d, t: ids.get(key) }; }));
      list = list.map(c => ({ d: [-c.d[2], c.d[1], c.d[0]], b: c.b.map(turn).map(b => b.map(v => +v.toFixed(3))) }));
    }
  };
  def('chair', [[.18, .4, .18, .82, .5, .82, M_LEATHER], [.2, .55, .14, .8, 1, .24, M_LEATHER], [.46, .5, .16, .54, .6, .22, M_METAL], [.46, .06, .46, .54, .4, .54, M_METAL], [.22, 0, .45, .78, .06, .55, M_METAL], [.45, 0, .22, .55, .06, .78, M_METAL]]);
  const top = [0, .7, 0, 1, .79, 1, M_WOOD];
  def('table', [top]); def('tableLeg', [top, [.32, .05, .32, .68, .7, .68, M_METAL], [.1, 0, .1, .9, .05, .9, M_METAL]]);
  def('laptop', [top, [.22, .79, .3, .78, .81, .66, M_METAL], [.22, .81, .66, .78, 1, .69, M_SCREEN]]);
  def('paper', [top, [.3, .79, .25, .58, .8, .65, M_PAPER], [.66, .79, .4, .74, .91, .48, M_PAPER]]);
  def('board', [[0, 0, 0, 1, 1, .1, M_BOARD]]);
  def('podium', [[.22, 0, .28, .78, .82, .72, M_WOOD], [.14, .82, .2, .86, .9, .8, M_WOOD]]);
  def('car', [ // 车头朝 +z，占 2 × 2 × 4 格
    [.1, .3, .15, 1.9, .74, 3.85, M_PAINT], [.24, .74, .85, 1.76, 1.2, 2.8, M_GLASS], [.3, 1.2, 1.05, 1.7, 1.28, 2.55, M_PAINT], [.14, .2, .04, 1.86, .44, 3.96, M_RUBBER],
    [.04, 0, .55, .36, .56, 1.15, M_RUBBER], [1.64, 0, .55, 1.96, .56, 1.15, M_RUBBER], [.04, 0, 2.85, .36, .56, 3.45, M_RUBBER], [1.64, 0, 2.85, 1.96, .56, 3.45, M_RUBBER],
    [.18, .52, 3.85, .58, .64, 3.9, M_LIGHT], [1.42, .52, 3.85, 1.82, .64, 3.9, M_LIGHT], [.18, .56, .1, .7, .62, .15, M_LIGHT], [1.3, .56, .1, 1.82, .62, .15, M_LIGHT]]);
  const posts = [.03, .35, .66].map(x => [x, .06, .84, x + .05, .86, .9, M_METAL]);
  def('rail', [[0, .86, .8, 1, .95, .94, M_RAIL], [0, .06, .84, 1, .11, .9, M_METAL], ...posts]);
  def('railCorner', [[0, .86, .8, 1, .95, .94, M_RAIL], [.8, .86, 0, .94, .95, .8, M_RAIL], [.84, 0, .84, .9, .86, .9, M_METAL], [.35, .06, .84, .4, .86, .9, M_METAL], [.84, .06, .35, .9, .86, .4, M_METAL]]);
  const steps = [0, 1, 2, 3].map(k => [0, Math.max(0, k * .25 - .12), k * .25, 1, k * .25 + .25, k * .25 + .25, M_STEP]);
  def('steps', steps); // 沿 +z 每格升高 1，内侧（+x）可带扶手
  def('stepsRail', [...steps, ...[0, 1, 2, 3].map(k => [.85, 1 + k * .25, k * .25, .95, 1.15 + k * .25 + (k < 3 ? .11 : 0), k * .25 + .25, M_RAIL]), [.87, .7, .55, .93, 1.6, .61, M_METAL]]);
  def('landing', [[0, .72, 0, 1, 1, 1, M_STEP]]);
  def('bed', [[0, 0, 0, 1, .34, 1, M_POT], [.08, .34, .1, .42, .82, .45, M_LEAF], [.5, .34, .06, .92, .66, .44, M_LEAF], [.14, .34, .54, .5, .6, .92, M_LEAF], [.56, .34, .52, .9, .95, .88, M_LEAF], [.18, .82, .2, .32, .94, .34, M_FLOWER], [.66, .66, .18, .78, .77, .3, M_FLOWER]]);
  def('trunk', [[.38, 0, .38, .62, 1, .62, M_BARK]]);
  def('vine', [[.3, .3, .32, .7, 1, .7, M_LEAF], [.42, 0, .42, .6, .3, .58, M_LEAF], [.24, .5, .26, .4, .62, .4, M_FLOWER]]);
  const hull = F => {
    const h = [0, 1, 2].map(i => Math.min(...F.map(b => b[i]))).concat([3, 4, 5].map(i => Math.max(...F.map(b => b[i])))); if (h[1] < .71) h[1] = 0;
    if (h[0] < .5 && h[3] > .5 && h[2] < .5 && h[5] > .5) { h[0] = h[2] = 0; h[3] = h[5] = 1; } return [h];
  };
  def('desk', [top, [.05, 0, .05, .12, .7, .12, M_METAL], [.88, 0, .88, .95, .7, .95, M_METAL], [.44, .79, .44, .56, .95, .56, M_METAL], [.3, .92, .3, .7, 1, .7, M_LIGHT]]);
  FURN.forEach((F, t) => { HULL[t] = hull(F); });
}
