'use strict';
// ───────── 自动武器（幸存者式）：拾取即获得，重复拾取升级，全部自动开火 ─────────
// kind: front=朝机头方向  seek=自动追踪  area=随机大范围覆盖
const MAXLV = 7;
const KIND = { front: ['前向', '#7fe3ff'], seek: ['追踪', '#ffb35c'], area: ['范围', '#ff7ad1'] };
const WEAPONS = {
  pulse: { name: '脉冲炮', kind: 'front', color: [.35, .9, 1], desc: '朝机头方向连射',
    stat: l => ({ cd: .2 * .93 ** (l - 1), dmg: 7 + l * 1.3, n: 1 + (l >= 3) + (l >= 5) + (l >= 7), speed: 24, size: .1, spread: .008 }) },
  scatter: { name: '霰射炮', kind: 'front', color: [1, .75, .3], desc: '朝机头方向喷出锥形弹幕',
    stat: l => ({ cd: .95 * .93 ** (l - 1), dmg: 5 + l, n: 6 + l * 2, speed: 20, size: .1, spread: .1 }) },
  rail: { name: '轨道枪', kind: 'front', color: [.75, .5, 1], desc: '瞬间贯穿机头方向的一切目标',
    stat: l => ({ cd: 1.7 * .92 ** (l - 1), dmg: 34 + l * 12, n: 1, size: .1 + l * .05 }) },
  seeker: { name: '追踪导弹', kind: 'seek', color: [1, .55, .2], desc: '自动飞向附近敌人，能拐进第四维',
    stat: l => ({ cd: 1.5 * .93 ** (l - 1), dmg: 17 + l * 4, n: 1 + (l >> 1), speed: 12, size: .16, splash: 1.3 + l * .1 }) },
  arc: { name: '闪电链', kind: 'seek', color: [.55, .75, 1], desc: '电击最近的敌人并在敌群间跳跃',
    stat: l => ({ cd: 1.15 * .94 ** (l - 1), dmg: 10 + l * 3, n: 1 + l, range: 9 + l * .7 }) },
  meteor: { name: '超维轰炸', kind: 'area', color: [1, .35, .3], desc: '在四周随机地点引爆超球炸弹',
    stat: l => ({ cd: 2.6 * .94 ** (l - 1), dmg: 20 + l * 5, n: 3 + l, splash: 2 + l * .15, range: 12 }) },
  nova: { name: '新星弹幕', kind: 'area', color: [1, .45, .85], desc: '向四维的所有方向随机齐射',
    stat: l => ({ cd: 2.1 * .95 ** (l - 1), dmg: 9 + l * 2, n: 14 + l * 4, speed: 13, size: .22, pierce: l >= 4 ? 1 : 0 }) },
};
const PASSIVES = {
  damage: { name: '过载线圈', desc: '所有武器伤害 +12%', f: p => { p.dmgMul += .12; } },
  haste: { name: '超频核心', desc: '所有武器冷却 −8%', f: p => { p.cdMul *= .92; } },
  area: { name: '膨胀力场', desc: '弹体与爆炸范围 +12%', f: p => { p.areaMul += .12; } },
  hull: { name: '强化船体', desc: '船体上限 +50，并修复 90', f: p => { p.maxHull += 50; p.hull = Math.min(p.maxHull, p.hull + 90); } },
  shield: { name: '护盾电容', desc: '护盾上限 +30，恢复更快', f: p => { p.maxShield += 30; p.shieldRegen += 5; } },
  engine: { name: '矢量引擎', desc: '全部四个方向的速度 +10%', f: p => { p.speed *= 1.1; } },
  magnet: { name: '超维磁场', desc: '拾取半径 +50%', f: p => { p.magnet += .5; } },
};
const PASSIVE_MAX = 5;
// 升级预览文字
function levelText(id, l) {
  const W = WEAPONS[id]; if (l === 0) return W.desc;
  const a = W.stat(l), b = W.stat(l + 1), out = [];
  if (b.n > a.n) out.push(`数量 ${a.n}→${b.n}`);
  out.push(`伤害 ${a.dmg.toFixed(0)}→${b.dmg.toFixed(0)}`, `冷却 ${a.cd.toFixed(2)}→${b.cd.toFixed(2)}s`);
  if (b.splash > a.splash) out.push('爆炸范围提升');
  return out.join('，');
}
