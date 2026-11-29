# 林地守卫战

面向 2026 Qoder 高校创造力大赛的 2D Roguelite 限时生存游戏，使用 TypeScript、Phaser 3 与 Vite 构建。玩家在随机地图中自由移动、自动攻击，完成五回合生存试炼并击败当前地图的首领。

## 玩法

- 流程：公共预加载 → 极简首页 → 难度选择 → 本局随机地图加载 → 战斗 → 结算。
- 操作：`WASD` / 方向键移动，自动瞄准最近敌人；`空格` 释放所选角色的环形技能；`Esc` 暂停，奖励阶段可按 `Esc` 跳过。
- 角色：难度页可切换出战角色——水豚噜噜丢橘子（普攻 1.5~2 倍伤害），奶蛋射箭（普攻 1 倍但受到伤害减少 10%）；立绘、手臂与弹体随角色切换。
- 朝向：移动中立绘按前进方向切换（上=背面、下=正面、左右=侧面镜像），站定后交还给瞄准目标；奶蛋移动时仍会转身拉弓朝向敌人。
- 难度：轻松、标准、困难；分别调整玩家生命、敌人生命与移动速度。
- 回合：`45 / 50 / 55 / 60 / 60` 秒，共五轮；敌方生命在难度系数之上再按 `1 / 1.2 / 1.45 / 1.75 / 2.1` 递进，越到后期越无法靠站桩自动攻击清场。每轮结束清场，前四轮提供三项永久强化，随后进入首领试炼。
- 战斗：防御先于护盾吸收伤害，生命归零立即结算；同一模拟步内玩家死亡优先于拾取和击杀。
- 地图：翠影林地（荆棘减速）、熔火裂谷（预警锁定喷发圈）、凛冬雪原（寒风暴露、冻结与火堆）。
- 拾取：有效击杀有 25% 概率掉落生命恢复、护盾或急速；满状态不浪费，地面最多同时存在 32 个，15 秒未拾取会消失。
- 首领：追击、前摇提示、近战伤害与有数量上限的召唤；本局地图和难度保持不变。

## 技术栈

| 用途 | 选型 |
| --- | --- |
| 语言 | TypeScript ^5.9 |
| 游戏框架 | Phaser 3 ^3.90 |
| 开发与构建 | Vite ^8.3 |
| 测试 | Node 内置测试运行器 + 原生 CDP 浏览器脚本 |

项目显式锁定 Phaser 3，请勿直接升级到 Phaser 4。没有后端、数据库、登录或新增第三方运行依赖，构建产物为纯静态站点。全部游戏美术为项目内原创生成素材，没有下载网络游戏素材。

## 本地开发

```bash
npm install
npm run dev
```

生产构建与预览：

```bash
npm run build        # tsc --noEmit + vite build，输出 dist/
npm run build:single # 由 dist/ 生成单文件版 Qoder_Game_single_file.html
npm run preview
```

开发环境会暴露 `window.game` 供调试；生产构建不会暴露该句柄。

## 验证

```bash
npm test             # 纯规则测试
npm run test:combat  # 真实浏览器战斗、视觉与窗口尺寸回归（三套合并进同一份报告）
npm run test:single  # 单文件版离线启动与素材内联验收
node scripts/prepare-survival-assets.mjs check
```

浏览器脚本会优先使用 `BROWSER_PATH`，否则查找本机 Chrome / Edge。战斗回归覆盖真实资源加载、冷/热缓存、失败重试与取消、三地图三难度、角色名册选择与特性结算、逐回合敌方生命成长、目标选择、伤害、技能、环境、拾取、暂停、重启、完整通关和自然死亡；视觉回归额外验证角色选择面板、攻击骨架的手臂与弹体随角色切换，以及交付立绘与纯代码贴图共用预加载时的烘焙结果。难度曲线由两条不改动任何数值的自动对战用例锚定：噜噜站桩自动战斗在困难难度的三张地图全部自然阵亡，在轻松难度的翠影林地仍可自然通关。正常速度实玩与生产验收可分别运行：

```bash
node scripts/check-play.mjs forest
node scripts/check-play.mjs volcano
node scripts/check-play.mjs polar
node scripts/check-play.mjs polar normal   # 第二参数指定 easy / normal / hard，默认 easy
node scripts/check-play.mjs production
```

报告与截图写入 `validation/`，其中只有 `*.json` 报告入库，PNG 由上述命令就地重现，`validation/combat-checks.json` 的 `screenshots` 清单保留每张图的 sha256。`node scripts/check-combat.mjs` 后接 `combat` / `visual` / `viewport` 可只重跑单套，但报告会被该套结果覆盖，交付证据需以不带参数的合并运行为准。加速模拟用于验证规则和边界，不等同于人工平衡性测试；正常速度实玩报告用于补充完整流程证据。

## 目录结构

```text
.
├── public/assets/images/   # 原创地图、标题、封面与 UI 素材
├── src/game/
│   ├── config/             # Phaser 配置与场景注册
│   ├── scenes/             # Boot / Preload / MainMenu / Difficulty / RunLoading / Battle / Result
│   ├── entities/           # Player / Enemy / Boss / Projectile / Pickup
│   ├── systems/            # Combat / Wave / Environment / Pickup / Reward / Upgrade / Audio
│   ├── state/GameState.ts  # 一局运行的唯一共享状态
│   ├── data/               # 地图、敌人、玩家、角色、回合、难度、奖励与拾取配置
│   ├── ui/                 # HUD、地图、奖励、暂停、帮助、加载与主题组件
│   ├── types/              # 公共类型与资源/场景 key
│   └── utils/              # 几何、资源路径、纪录存储等
├── scripts/                # 规则测试、浏览器回归、实玩、单文件打包与素材处理脚本
├── validation/             # 验证报告入库，截图本地重现
└── dist/                   # 生产构建产物（不入库，由 npm run build 生成）
```

## 模块边界

- `GameState` 保存玩家生命、护盾、金币、计时与强化；场景退出时清理临时状态。
- `BattleScene` 按约 `16.67ms` 固定子步推进模拟，再刷新表现；暂停、隐藏和长帧不会离线补算。
- `EnvironmentSystem` 是无 Phaser 依赖的阶段时间片模拟；零时长移动查询只读效果，玩家与敌人的寒冷状态每个模拟步各结算一次。
- `CombatSystem` 负责伤害、最近目标与横扫碰撞；实体不自行开火。
- `CharacterConfig` 是角色名册的唯一数据来源，`GameState` 只记住已确认的选择且跨局保留；`Player` 负责骨架与出手帧，`BattleScene` 只在回调里生成弹体并结算倍率。
- `WaveSystem` 负责安全出生点与按时间持续生成，不再使用固定击杀队列。
- `RewardSystem` 只挑选候选，`UpgradeSystem` 只应用已选效果，UI 只展示并回调。
- 非 Phaser 托管的键盘、窗口与文档监听必须在场景 `SHUTDOWN` 时清理。

## 配置与素材

玩法数值集中在 `src/game/data/`，角色名册集中在 `CharacterConfig.ts`。地图加载按 `mapAssets()` 申请背景与地标，缓存命中时仍展示最短可见预览；失败重试保持同一地图，返回难度选择时不重置既有战绩。

角色立绘与弹体位于 `public/assets/images/player/`，怪物精灵表位于 `public/assets/images/enemies/bird-hop.png`（320×80 四帧，每帧 80×80），两者都由 `PreloadScene` 统一申请，精灵表按 `frameWidth/frameHeight` 切帧后由 `Enemy` 每 140ms 推进一次；`GeneratedTextures.createWorldTextures` 只在同名纹理缺失时绘制备用形象，因此交付立绘与地面、火花等纯代码贴图必须每次预加载都生成一次。

最终生存版素材的生成、裁剪、透明背景与校验记录见 `public/assets/images/maps/artwork.json`。`public/assets/images/titles/artwork.json` 仅保留首版标题来源，当前新增标题以地图素材清单为准。原始生成图保留在 `vibe_images/`，旧版未使用处理图保留在 `vibe_images/legacy-processed/`，原公共源图副本移至 `art-sources/survival/`；这些目录都不会进入发布产物。

## 部署产物

- `npm run build` 会先通过 `scripts/clean-dist.mjs` 清空旧构建，再执行 TypeScript 检查与 Vite 构建。
- `dist/` 是纯构建产物，已从版本管理移除并继续被 `.gitignore` 忽略；托管前按 `npm install && npm run build` 现地生成。当前构建为 76 个文件、36.68 MiB，ZIP 估算约 35.71 MiB，低于 Qoder Sites 单次 50 MiB 产物限制。
- `Qoder_Game_single_file.html` 由 `npm run build:single` 从 `dist/` 重新生成：内联 JS/CSS 与全部美术，并用无头 Chromium 的 Canvas 把 PNG 二次编码为 WebP（质量 0.9，仅在体积减少 25% 以上时替换），把 36.68 MiB 压到 7.44 MiB，可直接双击离线运行。`npm run test:single` 验证它不请求任何外部资源、全部内联图片可解码、纯键盘能进入真实回合。`--raw` 跳过二次编码保留原始 PNG。
- 封面与地图运行图为 1280×720，难度卡为 640×960；原始大图仍完整保留。
- Qoder Sites 使用 `webDirectory: "dist"`、`spa: false`，无需 Function、数据库或 Secret。

## 协作约定

- `main` 保持可运行；功能分支使用 `feat/<模块>-<简述>`。
- 合并前至少通过 `npm test` 与 `npm run build`；涉及玩法时运行完整浏览器回归。
- 新敌人、地图、奖励和场景先加数据配置，再补对应系统与 UI；避免在场景中散落硬编码数值。
- 公共类型集中在 `src/game/types/index.ts`，禁止使用 `any`。
- 注释只解释非直观约束，不逐行描述代码。
- 不自动提交或推送；提交前检查差异与敏感文件。
