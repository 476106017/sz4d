# 超胞零层 · SUBLEVEL 4D

**在线玩：https://476106017.github.io/sz4d/** （桌面浏览器 + 鼠标）

类《Sublevel Zero》的六自由度地牢飞行射击 roguelite，但世界是真正的四维空间。零依赖，用支持 WebGL2 的桌面浏览器打开 `index.html` 即可。

## 四维是怎么呈现的
- 关卡是 48×48×48×48 的体素网格，走廊沿 ±x ±y ±z ±w 八个方向延伸。
- 飞船姿态是 SO(4) 旋转（六个旋转平面），你看到的是右/上/前三轴张成的 3D 切片，第四轴叫 ANA（反向 KATA）。
- 世界由片元着色器逐像素做 4D DDA；敌人是 4D 正多胞体，每帧与切片求交成实心截面，线框是整个 4D 形体的投影。
- 红蓝移：物体越偏离当前切片越透明，偏红 = 在 ANA 侧，偏蓝 = 在 KATA 侧，本色 = 就在切片内。

## 文件
`src/math4.js` 向量与旋转 · `level.js` 关卡/光照/碰撞/寻路 · `models.js` 多胞体与切片 · `weapons.js` 自动武器与被动 · `game.js` 纯逻辑 · `render.js` WebGL2 · `hud.js` · `audio.js` · `main.js` 输入与主循环

数值调整：敌人在 `game.js` 的 `ENEMY`，武器在 `weapons.js` 的 `WEAPONS`（每级数值）与 `PASSIVES`。

## 测试
`node test/run.js`：校验旋转、切片超体积、关卡连通性，并用机器人实际打通多个种子的全部五关。
