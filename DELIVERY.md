# 林地守卫战 · 生存版交付说明

## 交付内容

- 完整可玩循环：公共预加载、首页、难度选择、随机地图加载、五回合限时生存、首领战与结算。
- 三张地图：翠影林地、熔火裂谷、凛冬雪原；本局随机选择且全程不换图。
- 自由移动、自动攻击、环形箭雨、永久奖励、生命/护盾/急速拾取及三档难度。
- 两名可切换出战角色：水豚噜噜（丢橘子，普攻 1.5~2 倍）与奶蛋（射箭，受到伤害减少 10%），立绘、手臂骨架与弹体随角色切换。
- 环境预警与危险提示、Boss 前摇和召唤上限、暂停/帮助/静音、窗口失焦与隐藏保护。
- 原创手绘地图、地标、标题、难度封面与 UI 素材；WebAudio 合成音乐和音效。
- `prefers-reduced-motion` 支持、版本化生存纪录与旧纪录隔离。

## 技术约束

- 继续使用 Phaser 3 + TypeScript + Vite。
- 运行依赖仅 `phaser`，未新增第三方包。
- 未下载网络游戏素材；最终 22 张生存版美术素材与 13 张角色立绘素材均在项目内。
- 保留“林地守卫战”品牌名称。
- 不包含后端、登录、数据库或远程服务依赖。

## 本轮修正

- 环境效果按模拟步内实际时间片计算：森林减速按生效时长加权，火山喷发跨阶段边界仍结算接触伤害。
- 玩家移动前的零时长环境查询只读效果，不提前累计暴露、冻结或保护时间；角色状态每步只结算一次。
- 地图选择立即写入共享状态，加载阶段使用 `loading`，取消返回时恢复 `idle`。
- Boss 近战命中先结算，再决定是否召唤，避免致死帧产生额外召唤。
- 加载失败断言以场景失败状态、活动场景、未进入战斗与可用重试入口为准，并保留加载器计数作为诊断证据。
- 正常速度验收忽略主动关闭浏览器时的收尾连接错误，避免把已完成的通关误判为失败。
- 补充环境时间片、加载状态、32 个拾取物上限、Boss 命中顺序等回归测试。

## 运行

```bash
npm install
npm run dev
npm run build
npm run preview
```

## 验证命令

```bash
npm test
npm run test:combat
node scripts/prepare-survival-assets.mjs check
node scripts/check-play.mjs forest
node scripts/check-play.mjs volcano
node scripts/check-play.mjs polar
node scripts/check-play.mjs production
git diff --check
```

浏览器测试优先读取 `BROWSER_PATH`，未设置时查找 Chrome / Edge。验证报告与截图保存在 `validation/`。

## 最终验收结果（2026-11-24）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 纯规则测试 | 56 / 56 通过，0 失败 | `npm test` |
| 真实浏览器回归 | 2,049 项检查通过，无意外运行错误 | `validation/combat-checks.json` |
| 美术素材 | 22 / 22 通过解码、尺寸、透明边界与哈希校验 | `public/assets/images/maps/artwork.json` |
| 翠影林地正常速度实玩 | 轻松难度五回合与首领战胜利；战斗 276.43 秒，击杀 205 | `validation/realtime-forest.json`，20 张截图 |
| 熔火裂谷正常速度实玩 | 轻松难度五回合与首领战胜利；战斗 274.68 秒，击杀 205 | `validation/realtime-volcano.json`，20 张截图 |
| 凛冬雪原正常速度实玩 | 轻松难度五回合与首领战胜利；战斗 274.15 秒，击杀 164 | `validation/realtime-polar.json`，20 张截图 |
| 生产构建 | TypeScript 检查与 Vite 构建通过 | `dist/`；仅有 Phaser 主包体积提示 |
| 生产预览 | 通过；4 张截图，资源正常，`window.game` 未暴露，画布 960×540 | `validation/production-survival.json` |
| 差异检查 | `git diff --check` 通过 | 仅 Git 的 LF / CRLF 提示，无空白错误 |

三张地图的实玩均使用真实 Phaser 时间和自动键盘操作，未加速模拟；报告中的墙钟时间与战斗时间一致。验收过程未提交或推送 Git。

## 发布瘦身验收（2026-11-28）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 构建目录清理 | 显式清空旧 hash 文件与旧公共资源，只保留当前 JS/CSS | `scripts/clean-dist.mjs`，`package.json` |
| 发布体积 | 122 MiB / 113 文件降至 36.19 MiB / 63 文件；ZIP 估算 35.24 MiB | `dist/` |
| 大图优化 | 封面与地图 1792×1008 → 1280×720；难度卡 1024×1536 → 640×960 | `public/assets/images/maps/artwork.json` |
| 素材完整性 | 22 / 22 通过解码、尺寸、透明边界与哈希校验 | `node scripts/prepare-survival-assets.mjs check` |
| 纯规则测试 | 56 / 56 通过 | `npm test` |
| 浏览器回归 | 2,049 / 2,049 通过，0 运行错误 | `validation/combat-checks.json` |
| 生产预览 | 通过；4 张截图，无资源或运行错误 | `validation/production-survival.json` |

原始生成图仍保留在 `vibe_images/`，旧版未使用处理图移至 `vibe_images/legacy-processed/`，原 `public` 源图副本移至 `art-sources/survival/`。本次瘦身未新增第三方依赖，也未执行 Git 提交或远端推送。

## 版本整合（2026-11-29）

队友的“角色特性”分支（`43cfea8`）从多地图生存玩法之前切出，直接合并会产生 12 个文件冲突。这里以生存版架构为基底重放角色系统，而不是整体取某一方：

| 项目 | 处理方式 |
| --- | --- |
| 角色数据 | 保留队友的 `src/game/data/CharacterConfig.ts` 与 `GameState` 中的角色选择字段，`resetRun` 不清除已确认的出战角色 |
| 选择入口 | 角色名册弹窗放在难度页，首页继续只保留一个入口，避免与既有入口回归冲突 |
| 玩家实体 | 保留队友的躯体/手臂/持物骨架，叠加生存版的移动、寒冷、护盾环与受击染色；骨架按竞技场比例统一缩放 |
| 攻击时序 | 弹体在摆动 60% 的出手帧生成（普攻 300ms、技能 420ms），场景仍在同一结算链里施加倍率与暴击 |
| 伤害管线 | `resolveDamage / rollDamage / applyDamage` 接受角色普攻倍率，`hurtPlayer` 在防御之后应用减伤 |
| 素材管线 | 交付立绘与纯代码贴图共用 `PreloadScene` 后，`createWorldTextures` 必须无条件执行；此前它按主角纹理是否存在短路，导致地面、敌人、火花纹理缺失 |
| 继承产物 | `Qoder_Game_single_file.html` 与 `dist/` 由队友提交纳入版本管理；`dist/` 已用整合后的源码重建，单文件版仍是队友那轮构建，需其原生成脚本才会包含生存版内容 |

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 纯规则测试 | 60 / 60 通过，含普攻倍率、角色选择持久化、减伤顺序 3 项角色用例 | `npm test` |
| 真实浏览器回归 | 2,068 / 2,068 通过，0 意外运行错误，64 张截图 | `validation/combat-checks.json` |
| 角色覆盖 | 名册渲染、预选、预览与提交、HUD 文案、弹体美术、减伤结算、骨架朝向 | 战斗与视觉报告 |
| 生产构建 | TypeScript 检查与 Vite 构建通过；`dist/` 76 文件 / 36.68 MiB，ZIP 估算 35.71 MiB | `npm run build` |
| 生产预览 | 通过；角色立绘在构建产物中实际加载，`window.game` 未暴露 | `validation/production-survival.json` |

平衡事实变化：噜噜的 1.5~2 倍普攻让“完全不做修正、原地自动战斗”在困难难度的翠影林地与凛冬雪原改为自然通关，熔火裂谷仍在 11 秒内自然失败。因此该组用例不再断言三图皆死亡，而是记录每张图的真实结局，并额外断言至少一张图会自然失败。

## 证据边界

- 纯规则测试验证状态、伤害、计时、奖励、拾取、环境与几何边界。
- 加速浏览器回归验证真实 Phaser 场景和资源生命周期，但不代表人工平衡性测试。
- 正常速度实玩验证三张地图的完整五回合与首领结算。
- 生产预览验证构建产物不暴露开发实例，且静态资源可加载。
- 交付过程不自动提交或推送 Git。
