'use strict';
// ───────── 武器：全部靠掉落，捡到即获得，重复捡到同一把就升级，按住左键全部一起开火 ─────────
// kind: front=直射，全靠瞄准  seek=瞄个大概，弹体自己修正  area=当前切片内随机覆盖；末位是出现权重
const MAXLV = 7;
const KIND = { front: ['瞄准', '#5dff8f', 1], seek: ['半追踪', '#ffe14d', .5], area: ['范围', '#d68cff', .6] };
const WEAPONS = {
  pulse: { name: '脉冲炮', kind: 'front', color: [.25, 1, .6], desc: '沿准星连射',
    stat: l => ({ cd: .2 * .93 ** (l - 1), dmg: 7 + l * 1.3, n: 1 + (l >= 3) + (l >= 5) + (l >= 7), speed: 34, size: .1, spread: .008 }) },
  scatter: { name: '霰射炮', kind: 'front', color: [1, .86, .2], desc: '沿准星喷出锥形弹幕，近战凶猛',
    stat: l => ({ cd: .95 * .93 ** (l - 1), dmg: 5 + l, n: 6 + l * 2, speed: 28, size: .1, spread: .1 }) },
  rail: { name: '轨道枪', kind: 'front', color: [.76, .36, 1], desc: '瞬间贯穿准星上的一切目标',
    stat: l => ({ cd: 1.7 * .92 ** (l - 1), dmg: 34 + l * 12, n: 1, size: .1 + l * .05 }) },
  cannon: { name: '等离子炮', kind: 'front', color: [.35, 1, .25], desc: '沿准星射出大光球，命中后爆炸',
    stat: l => ({ cd: 1.25 * .94 ** (l - 1), dmg: 25 + l * 7, n: 1 + (l >= 4) + (l >= 7), speed: 19, size: .24, spread: .02, splash: 1.3 + l * .1 }) },
  lance: { name: '切割光束', kind: 'front', color: [.75, 1, .2], desc: '准星上的持续光束，射程短、伤害高',
    stat: l => ({ cd: .1, dmg: 2.5 + l * 3, n: 1, size: .06 + l * .02, range: 7 + l * .8 }) },
  ricochet: { name: '弹射弹', kind: 'front', color: [1, .72, .12], desc: '伤害较低，但会穿透所有敌人，碰到墙壁还会反弹',
    stat: l => ({ cd: .36 * .95 ** (l - 1), dmg: 6 + l, n: 1 + (l >= 3) + (l >= 6), speed: 22, size: .13, spread: .03, pierce: 99, bounce: 3 + (l >> 1) }) },
  arc: { name: '闪电链', kind: 'seek', color: [.88, .7, 1], desc: '电击准星附近的敌人，再在敌群间跳跃，能跳进第四维',
    stat: l => ({ cd: 1.15 * .94 ** (l - 1), dmg: 10 + l * 3, n: 1 + l, range: 9 + l * .7 }) },
  meteor: { name: '超维轰炸', kind: 'area', color: [1, .92, .45], desc: '在当前切片内的随机地点引爆超球炸弹',
    stat: l => ({ cd: 2.6 * .94 ** (l - 1), dmg: 20 + l * 5, n: 3 + l, splash: 2 + l * .15, range: 12 }) },
  nova: { name: '新星弹幕', kind: 'area', color: [.9, .35, 1], desc: '在当前切片内向四面八方随机齐射',
    stat: l => ({ cd: 2.1 * .95 ** (l - 1), dmg: 9 + l * 2, n: 14 + l * 4, speed: 13, size: .22, pierce: l >= 4 ? 1 : 0 }) },
};
// ───────── 强化任务：捡到后自动开始计数，完成立刻得到奖励 ─────────
// kind 是推进它的事件；同一任务完成后还会再出现，每次目标增加 step，最多完成 MISSION_MAX 次（once 只有一次）
const MISSION_MAX = 5;
const MISSIONS = {
  kill: { kind: 'kill', goal: 10, step: 5, text: n => `击杀 ${n} 个敌人`, short: '击杀敌人', reward: '攻速 +10%', f: p => { p.rate += .1; } },
  streak: { kind: 'kill', goal: 5, step: 1, reset: true, text: n => `不受伤连续击杀 ${n} 个敌人`, short: '无伤连杀', reward: '伤害 +12%', f: p => { p.dmgMul += .12; } },
  combo: { kind: 'combo', goal: 3, step: 0, text: n => `5 秒内击杀 ${n} 个敌人`, short: '5 秒内击杀', reward: '弹体与爆炸范围 +12%', f: p => { p.areaMul += .12; } },
  room: { kind: 'room', goal: 4, step: 1, text: n => `探索 ${n} 个新房间`, short: '探索新房间', reward: '护盾上限 +30', f: p => { p.maxShield += 30; p.shieldRegen += 5; } },
  anchor: { kind: 'anchor', goal: 2, step: 0, text: n => `摧毁 ${n} 个相位锚`, short: '摧毁相位锚', reward: '船体上限 +50', f: p => { p.maxHull += 50; p.hull = Math.min(p.maxHull, p.hull + 90); } },
  fourth: { kind: 'fourth', goal: 30, step: 0, once: true, text: n => `沿第四轴移动 ${n} 格`, short: '沿第四轴移动', reward: '【勇气】', desc: '刚从第四轴出现的敌人，2 秒内无法伤害你', f: p => { p.brave = true; } },
  still: { kind: 'kill', goal: 3, step: 0, once: true, still: true, text: n => `不移动，连续击杀 ${n} 个敌人`, short: '不移动连杀', reward: '【沉稳】', desc: '不移动也不攻击 1 秒后无敌，直到移动为止', f: p => { p.steady = true; } },
  ram: { kind: 'ram', goal: 3, step: 0, once: true, text: n => `带着护盾撞击 ${n} 个不同的敌人`, short: '带护盾撞击', reward: '【冲撞】', desc: '撞击敌人时造成伤害，速度越快越疼', f: p => { p.ram = true; } },
  hawk: { kind: 'kill', goal: 5, step: 0, once: true, free: true, text: n => `不锁定，连续击杀 ${n} 个敌人`, short: '不锁定连杀', reward: '【鹰眼】', desc: '准星瞄到的敌人会自动锁定，甩开准星就解除', f: p => { p.hawk = true; } },
  move: { kind: 'move', goal: 400, step: 0, once: true, text: n => `移动 ${n} 米`, short: '移动', reward: '【尾焰】', desc: '刚飞过的轨迹会灼烧敌人（按 T 开启轨迹）', f: p => { p.flame = true; } },
  core: { kind: 'core', goal: 1, step: 0, once: true, text: () => '到达反应堆房间', short: '到达反应堆', reward: '【导航】', desc: '始终标出当前房间通往相邻房间的通道', f: p => { p.nav = true; } },
  arsenal: { kind: 'arsenal', goal: Object.keys(WEAPONS).length, step: 0, once: true, text: () => '获取全部武器', short: '获取全部武器', reward: '【反击】', desc: '受到近处敌人伤害时，自动反击一次', f: p => { p.counter = true; } },
};
