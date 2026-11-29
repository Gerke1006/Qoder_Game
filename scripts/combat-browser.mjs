import { createHarness, Phaser, state, SceneKeys, MAP_IDS, MAP_CONFIGS, mapAssets, PLAYER_CONFIG,
  audio, lcg, realDelay, objects, visible, rewardState, expectedReward, recordStorageKey } from './survival-browser-helper.mjs';
import { DIFFICULTY_CONFIGS, DIFFICULTY_ORDER } from '../src/game/data/DifficultyConfig.ts';
import { ENEMY_CONFIGS, BOSS_CONFIG } from '../src/game/data/EnemyConfig.ts';
import { WAVE_CONFIGS, waveHpGrowth } from '../src/game/data/WaveConfig.ts';
import { ENVIRONMENT_CONFIG } from '../src/game/data/MapConfig.ts';
import { PICKUP_CONFIG } from '../src/game/data/PickupConfig.ts';
import { ARENA } from '../src/game/data/PlayerConfig.ts';
import { CHARACTERS } from '../src/game/data/CharacterConfig.ts';
import { AssetKeys } from '../src/game/types/index.ts';
import { createColdStatus } from '../src/game/systems/EnvironmentSystem.ts';

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, tolerance = 0.01) => Math.abs(a - b) < tolerance;

function checkReward(h, label, choose = 0) {
  const b = h.battle;
  h.ms(800); // Presentation only: reward phase must not advance combat.
  const cards = objects(b.rewardPanel.root).filter(item => typeof item.getData?.('choose') === 'function');
  const offered = b.offeredRewards;
  const ids = offered.map(r => r.id);
  h.check(`${label}: three unique, unowned permanent rewards`, cards.length === 3 && ids.length === 3 && new Set(ids).size === 3 &&
    ids.every(id => !h.s.takenRewardIds.includes(id)) && cards.every(card => ids.includes(card.getData('rewardId'))), { ids });
  const before = rewardState(), wave = h.s.currentWave;
  for (const reward of offered) {
    const card = cards.find(c => c.getData('rewardId') === reward.id);
    const preview = objects(card).find(item => item.name === 'reward-preview');
    const { kind, value } = reward.effect;
    const current = { health: h.s.playerMaxHp, damage: PLAYER_CONFIG.baseDamage + h.s.attackDamageBonus,
      fireRate: PLAYER_CONFIG.fireRate + h.s.fireRateBonus, defense: h.s.playerDefense }[kind];
    const format = n => kind === 'fireRate' ? n.toFixed(1) : String(n);
    const expected = `${format(current)} → ${format(current + value)}`;
    h.check(`${label}: ${reward.id} has accurate visible preview`, !!preview && visible(preview) && preview.text.includes(expected),
      { expected, actual: preview?.text });
  }
  h.key('1', true);
  h.check(`${label}: held reward key is ignored`, equal(rewardState(), before));
  const selected = offered[choose];
  const competing = cards[(choose + 1) % cards.length];
  const point = competing.getWorldTransformMatrix().transformPoint(0, 0);
  h.render();
  if (choose === 1) {
    const card = cards.find(c => c.getData('rewardId') === selected.id);
    const at = card.getWorldTransformMatrix().transformPoint(0, 0);
    h.mouse('mousemove', at.x, at.y); h.mouse('mousedown', at.x, at.y); h.mouse('mouseup', at.x, at.y);
  } else h.keyEvent('keydown', String(choose + 1));
  h.check(`${label}: reward commits in the input event, not an animation callback`, equal(rewardState(), expectedReward(before, selected)));
  h.mouse('mousedown', point.x, point.y);
  h.keyEvent('keydown', String((choose + 1) % 3 + 1));
  h.mouse('mouseup', point.x, point.y);
  for (const key of ['1', '2', '3']) h.keyEvent('keyup', key);
  h.ms(300);
  h.check(`${label}: competing keyboard/mouse selection applies once`, equal(rewardState(), expectedReward(before, selected)) &&
    h.s.currentWave === wave + 1 && h.s.phase === 'prepare' && !b.paused && b.keys.size === 0 && !b.rewardPanel.visible,
    { before, actual: rewardState(), selected: selected.id });
  b.pickReward(selected);
  h.check(`${label}: stale reward callback is inert`, equal(rewardState(), expectedReward(before, selected)) && h.s.currentWave === wave + 1);
  return { wave, offered: ids, selected: selected.id };
}

async function entries(h) {
  state.resetRun('normal', 'forest');
  const menu = h.start(SceneKeys.MainMenu);
  h.check('entry: homepage contains exactly one interactive entry', objects(menu).filter(o => visible(o) && o.input?.enabled).length === 1);
  h.clickObject(h.named(menu, 'start-run'));
  h.check('entry: actual canvas click opens Difficulty, not Battle', h.game.scene.isActive(SceneKeys.Difficulty) && !h.game.scene.isActive(SceneKeys.Battle));
  const difficulty = h.game.scene.keys[SceneKeys.Difficulty];
  for (const [index, id] of DIFFICULTY_ORDER.entries()) {
    h.clickObject(h.named(difficulty, `difficulty-${id}`));
    h.check(`entry: ${id} card only selects`, h.game.scene.isActive(SceneKeys.Difficulty) && h.s.difficulty === id &&
      objects(difficulty).filter(o => o.getData?.('selected')).length === 1);
    h.key(String(index + 1));
    h.check(`entry: digit ${index + 1} only selects ${id}`, h.s.difficulty === id && h.game.scene.isActive(SceneKeys.Difficulty));
  }
  h.key('ArrowRight'); h.check('entry: right wraps to easy', h.s.difficulty === 'easy');
  h.key('ArrowLeft'); h.check('entry: left wraps to hard', h.s.difficulty === 'hard');
  h.key('ArrowUp'); h.check('entry: up selects normal', h.s.difficulty === 'normal');
  h.key('ArrowDown'); h.check('entry: down selects hard', h.s.difficulty === 'hard');
  h.key('1', true); h.check('entry: repeated selection is ignored', h.s.difficulty === 'hard');
  h.key('Escape');
  h.check('entry: ESC returns to minimal homepage', h.game.scene.isActive(SceneKeys.MainMenu));
  h.key('Enter');
  h.check('entry: homepage Enter opens Difficulty and remembers last selection', h.game.scene.isActive(SceneKeys.Difficulty) && h.s.difficulty === 'hard');

  for (const [index, mapId] of MAP_IDS.entries()) {
    if (index > 0) { h.start(SceneKeys.MainMenu); h.key('Enter'); }
    const selected = DIFFICULTY_ORDER[index];
    h.key(String(index + 1));
    await h.loadFrom(() => h.key('Enter'), mapId, selected, `survival-loading-${mapId}`);
    h.check(`entry: ${mapId}/${selected} initial HP`, h.s.playerHp === DIFFICULTY_CONFIGS[selected].playerHp);
    h.capture(`survival-entry-${mapId}`);
  }
  h.start(SceneKeys.MainMenu); h.key('Enter'); h.key('2');
  await h.loadFrom(() => h.clickObject(h.named(h.game.scene.keys[SceneKeys.Difficulty], 'confirm-run')), 'forest', 'normal', 'survival-loading-cached');
}

async function characterTraits(h) {
  state.selectCharacter('lulu');
  h.start(SceneKeys.MainMenu);
  h.key('Enter');
  const difficulty = h.game.scene.keys[SceneKeys.Difficulty];
  const opener = () => objects(difficulty).find(item => String(item.getData?.('label') ?? '').startsWith('人物 · '));
  const highlight = () => CHARACTERS.filter(entry => h.named(difficulty, `character-${entry.id}`).fillColor === 0xf8ecd2).map(entry => entry.id);
  h.check('character: Difficulty carries one roster button labelled with the committed entry',
    !!opener() && visible(opener()) && opener().getData('label') === `人物 · ${state.getSelectedCharacter().name}`,
    { label: opener()?.getData?.('label') });
  h.clickObject(opener());
  const modal = h.named(difficulty, 'character-selection');
  h.check('character: modal shows every roster entry with portrait, name and trait line', modal.visible &&
    CHARACTERS.every(entry => visible(h.named(difficulty, `character-${entry.id}`)) &&
      objects(modal).some(item => item.texture?.key === entry.portrait) && objects(modal).some(item => item.text === entry.name) &&
      objects(modal).some(item => String(item.text).includes(`${entry.attackLabel} · ${entry.traitDescription}`))),
    { roster: CHARACTERS.map(entry => entry.id) });
  h.check('character: the committed entry is prehighlighted', equal(highlight(), ['lulu']), { highlight: highlight() });
  const lockedDifficulty = h.s.difficulty;
  h.clickObject(h.named(difficulty, 'difficulty-easy'));
  h.check('character: the modal scrim keeps the difficulty cards inert', h.s.difficulty === lockedDifficulty && modal.active,
    { lockedDifficulty, now: h.s.difficulty });
  h.key('ArrowRight');
  h.check('character: arrows preview the other entry without committing', equal(highlight(), ['naidan']) && state.getSelectedCharacter().id === 'lulu');
  h.key('Enter');
  h.check('character: Enter commits the preview without leaving Difficulty', state.getSelectedCharacter().id === 'naidan' && !modal.active &&
    h.game.scene.isActive(SceneKeys.Difficulty) && !h.game.scene.isActive(SceneKeys.Battle) && opener().getData('label') === '人物 · 奶蛋');
  h.clickObject(opener());
  const reopened = h.named(difficulty, 'character-selection');
  h.check('character: reopening rehighlights the committed entry', equal(highlight(), ['naidan']), { highlight: highlight() });
  h.key('2'); h.key('Escape');
  h.check('character: digit previews and ESC aborts without committing', state.getSelectedCharacter().id === 'naidan' && !reopened.active &&
    h.game.scene.isActive(SceneKeys.Difficulty));

  const archer = h.fresh();
  const hudTexts = () => objects(archer.hud.root).map(item => String(item.text ?? '')).filter(Boolean);
  h.check('character: the roster pick survives resetRun into a new battle', archer.player.character.id === 'naidan' &&
    archer.player.getData('characterId') === 'naidan');
  h.check('character: HUD hint, skill button and status line follow the pick',
    hudTexts().some(text => text.includes(`自动${CHARACTERS[1].attackLabel}`) && text.includes(`空格${CHARACTERS[1].skillName}`)) &&
    hudTexts().includes(CHARACTERS[1].skillName) && hudTexts().some(text => text.startsWith(CHARACTERS[1].name)), { hud: hudTexts() });
  archer.beginWave(); archer.spawnClock = -1e9;
  // Far enough inside attack range that the in-flight arrow is still observable at 300ms.
  const quarry = h.spawn('grunt', archer.player.x + 300, archer.player.y, true);
  h.ms(300);
  const shaft = archer.projectiles.find(item => item.target === quarry);
  h.check('character: the archer fires arrow art with a neutral basic multiplier', !!shaft && shaft.texture.key === AssetKeys.Arrow &&
    shaft.damageMultiplier === 1, { texture: shaft?.texture.key ?? null, multiplier: shaft?.damageMultiplier ?? null, live: archer.projectiles.length });
  const archerHp = h.s.playerHp;
  archer.clearField(); state.setInvulnerability(0); archer.hitPlayer(20);
  h.check('character: the reduction trait lowers real incoming damage after defense', h.s.playerHp === archerHp - 18, { before: archerHp, after: h.s.playerHp });

  h.start(SceneKeys.MainMenu); h.key('Enter');
  h.clickObject(opener());
  const switcher = h.named(difficulty, 'character-selection');
  h.key('1'); h.key('Enter');
  h.check('character: switching back commits immediately', state.getSelectedCharacter().id === 'lulu' && !switcher.active &&
    opener().getData('label') === '人物 · 水豚噜噜', { label: opener()?.getData?.('label') });
  const thrower = h.arena(); thrower.spawnClock = -1e9;
  const prey = h.spawn('grunt', thrower.player.x + 300, thrower.player.y, true);
  h.ms(300);
  const citrus = thrower.projectiles.find(item => item.target === prey);
  h.check('character: the thrower uses its own projectile art inside the configured band', !!citrus && citrus.texture.key === AssetKeys.Projectile &&
    citrus.damageMultiplier >= CHARACTERS[0].basicDamageMultiplier[0] && citrus.damageMultiplier <= CHARACTERS[0].basicDamageMultiplier[1],
    { texture: citrus?.texture.key ?? null, multiplier: citrus?.damageMultiplier ?? null, live: thrower.projectiles.length });
  const throwerHp = h.s.playerHp;
  thrower.clearField(); state.setInvulnerability(0); thrower.hitPlayer(20);
  h.check('character: a zero-reduction roster entry takes the full incoming damage', h.s.playerHp === throwerHp - 20, { before: throwerHp, after: h.s.playerHp });
  return { roster: CHARACTERS.map(entry => ({ id: entry.id, name: entry.name, attack: entry.attack,
    multiplier: entry.basicDamageMultiplier, reduction: entry.damageReduction })), committed: state.getSelectedCharacter().id };
}

async function hiddenLoading(h) {
  h.start(SceneKeys.MainMenu); h.key('Enter');
  const loading = h.game.scene.keys[SceneKeys.RunLoading];
  await h.withMapChoice('polar', async () => {
    h.key('Enter'); h.render(); h.ms(600);
    h.hidden(true); await realDelay(1250); h.ms(2000);
    h.check('loader: hidden page never starts Battle or counts preview dwell', h.game.scene.isActive(SceneKeys.RunLoading) && !loading.entered && !loading.previewElapsed);
    h.hidden(false); h.render(); h.ms(1300);
    h.check('loader: returning to visibility requires a fresh real preview dwell', h.game.scene.isActive(SceneKeys.RunLoading) && !loading.entered);
    await realDelay(1250);
    await h.until('loader: visible cached preview eventually starts Battle', () => h.game.scene.isActive(SceneKeys.Battle), 2000);
    h.check('loader: visibility recovery retains the selected map', h.s.mapId === 'polar');
  });
}

async function failedAndCancelledLoading(h) {
  // A real HTTP 503 from the CDP runner's test-only middleware, not a fake COMPLETE event.
  h.start(SceneKeys.MainMenu);
  const loading = h.game.scene.keys[SceneKeys.RunLoading];
  const asset = mapAssets('forest')[0];
  h.game.textures.remove(asset.key);
  const image = loading.load.image;
  let errors = 0;
  const removeError = h.on(loading.load, Phaser.Loader.Events.FILE_LOAD_ERROR, file => { if (file.key === asset.key) errors++; });
  loading.load.image = function (key, url, ...rest) {
    return image.call(this, key, key === asset.key ? '/__survival_fixture__/unavailable.png' : url, ...rest);
  };
  try {
    h.key('Enter'); h.key('2');
    await h.withMapChoice('forest', async () => {
      h.key('Enter');
      await h.wait('loader: HTTP failure reaches retry UI', () => loading.failed && !loading.loading);
      h.ms(1800);
      h.check('loader: failed image never starts Battle', loading.failed && !loading.loading &&
        h.game.scene.isActive(SceneKeys.RunLoading) && !loading.resourcesReady && !loading.entered &&
        loading.retry.container.visible && loading.retry.container.alpha > 0.9 && loading.retry.container.input?.enabled,
        { errors, totalFailed: loading.load.totalFailed, failed: loading.failed,
          activeScene: h.game.scene.getScenes(true).map(scene => scene.scene.key), resourcesReady: loading.resourcesReady,
          entered: loading.entered, retryVisible: loading.retry.container.visible });
      h.capture('survival-loading-failed');
    });
  } finally { loading.load.image = image; removeError(); }
  await h.loadFrom(() => h.key('Enter'), 'forest', 'normal', 'survival-loading-retry');

  h.start(SceneKeys.MainMenu);
  h.game.textures.remove(asset.key);
  // Delay one real response to cancel while its XHR is in flight; late callbacks must be inert.
  loading.load.image = function (key, url, ...rest) {
    return image.call(this, key, key === asset.key ? `/__survival_fixture__/slow-map?file=${encodeURIComponent(asset.file)}` : url, ...rest);
  };
  try {
    h.key('Enter');
    await h.withMapChoice('forest', async () => {
      h.key('Enter');
      h.check('loader: cancellation fixture has an active request', loading.loading && h.game.scene.isActive(SceneKeys.RunLoading));
      h.key('Escape');
      await realDelay(300); h.ms(1600);
      h.check('loader: cancellation detaches old completion/preview callbacks', h.game.scene.isActive(SceneKeys.Difficulty) && !loading.activeRun && !loading.entered && h.s.phase === 'idle');
    });
  } finally { loading.load.image = image; }
  await h.loadFrom(() => h.key('Enter'), 'forest', 'normal');
}

function environmentChecks(h, mapId, difficulty) {
  const b = h.battle, env = b.environment, config = ENVIRONMENT_CONFIG[mapId];
  b.clearField(); b.spawnClock = -1e9; b.fireClock = 1e9;
  b.player.setPosition(480, 190);
  const hp = h.s.playerHp;
  h.ms(config.calmMs + 1);
  h.check(`${mapId}/${difficulty}: environment naturally reaches warning`, env.phase === 'warning' && h.s.playerHp === hp);
  const zones = JSON.stringify(env.zones);
  if (mapId === 'volcano') b.player.setPosition(env.zones[0].x, env.zones[0].y);
  h.ms(100);
  h.check(`${mapId}/${difficulty}: warning has no damage or freezing`, h.s.playerHp === hp && b.player.cold.frozenMs === 0);
  if (difficulty === 'normal') h.capture(`survival-${mapId}-warning`);
  h.ms(env.remainingMs + 1);
  h.check(`${mapId}/${difficulty}: environment naturally becomes active`, env.phase === 'active');
  if (mapId === 'volcano') {
    h.check(`${mapId}/${difficulty}: warning locations stay locked`, JSON.stringify(env.zones) === zones);
    h.ms(20);
    h.check(`${mapId}/${difficulty}: inside eruption causes real HP damage`, h.s.playerHp < hp, { before: hp, after: h.s.playerHp });
    const zone = env.zones[0];
    env.step(1, b.player);
    h.check(`${mapId}/${difficulty}: circle boundary is damaging`, env.affect({ x: zone.x + zone.radius, y: zone.y }, createColdStatus(), 1).damage > 0);
    const safe = [{ x: 50, y: 150 }, { x: 910, y: 430 }, { x: 910, y: 150 }, { x: 50, y: 430 }].find(p => !env.isUnsafe(p));
    h.check(`${mapId}/${difficulty}: reachable safe region exists`, !!safe);
    b.player.setPosition(safe.x, safe.y);
    const afterHit = h.s.playerHp;
    state.setInvulnerability(0); h.ms(300);
    h.check(`${mapId}/${difficulty}: outside eruption causes no damage`, h.s.playerHp === afterHit);
  } else if (mapId === 'forest') {
    const zone = env.zones[0]; b.player.setPosition(zone.x, zone.y);
    const enemy = h.spawn('grunt', zone.x, zone.y + 25, true);
    const start = [b.player.x, enemy.x];
    h.keyEvent('keydown', 'd'); h.ms(100); h.keyEvent('keyup', 'd');
    const expected = PLAYER_CONFIG.moveSpeed * config.speedMult * 0.1;
    h.check(`${mapId}/${difficulty}: player movement uses one nonstacking slow`, near(b.player.x - start[0], expected));
    const effect = env.affect(enemy, enemy.cold, 0);
    h.check(`${mapId}/${difficulty}: same thorns slow enemies`, near(effect.speedMult, config.speedMult) && !effect.frozen);
    enemy.setPosition(zone.x, zone.y); enemy.windupRemainingMs = null; enemy.cooldownRemainingMs = 0;
    const previous = enemy.x;
    enemy.step(100, h.time, { x: zone.x + 100, y: zone.y }, effect.speedMult, false);
    h.check(`${mapId}/${difficulty}: slowed enemy actually moves at configured speed`, near(enemy.x - previous,
      ENEMY_CONFIGS.grunt.speed * DIFFICULTY_CONFIGS[difficulty].enemySpeedMult * config.speedMult * 0.1));
  } else {
    b.player.setPosition(430, 175);
    const enemy = h.spawn('grunt', 530, 175, true);
    h.ms(config.exposureMs + 25);
    h.check(`${mapId}/${difficulty}: wind freezes player and enemy`, b.player.cold.frozenMs > 0 && enemy.cold.frozenMs > 0,
      { phase: env.phase, remainingMs: env.remainingMs, player: { ...b.player.cold }, enemy: { ...enemy.cold }, exposureMs: config.exposureMs });
    const frozen = [b.player.x, b.player.y, enemy.x, enemy.y], beforeRound = h.s.roundRemainingMs;
    state.setSkillRemaining(0); state.setHaste(2000); b.fireClock = 0;
    const shots = b.projectiles.length;
    h.keyEvent('keydown', 'd'); h.key(' ');
    h.check(`${mapId}/${difficulty}: frozen player cannot cast a ready skill or automatic shot`, h.s.skillRemainingMs === 0 && b.projectiles.length === shots);
    state.setSkillRemaining(2000); h.ms(100); h.keyEvent('keyup', 'd');
    h.check(`${mapId}/${difficulty}: frozen actors cannot move/fire, but battle timers continue`, equal(frozen, [b.player.x, b.player.y, enemy.x, enemy.y]) &&
      b.projectiles.length === shots && h.s.roundRemainingMs < beforeRound && h.s.skillRemainingMs < 2000 && h.s.hasteRemainingMs < 2000);
    if (difficulty === 'normal') h.capture('survival-polar-frozen');
    b.fireClock = 1e9;
    h.ms(b.player.cold.frozenMs + 1);
    h.check(`${mapId}/${difficulty}: natural thaw grants immunity instead of immediate refreeze`, b.player.cold.frozenMs === 0 && b.player.cold.immunityMs > 0);
    h.ms(200);
    h.check(`${mapId}/${difficulty}: thaw protection rejects renewed exposure`, b.player.cold.frozenMs === 0 && b.player.cold.exposureMs === 0);
    const fire = MAP_CONFIGS.polar.campfires[0];
    // Seed an already-frozen arrival at the warm boundary, separately from natural thaw above.
    Object.assign(b.player.cold, { frozenMs: 500, exposureMs: 900 });
    Object.assign(enemy.cold, { frozenMs: 500, exposureMs: 900 });
    b.player.setPosition(fire.x, fire.y); enemy.setPosition(fire.x + fire.radius, fire.y);
    h.ms(50);
    h.check(`${mapId}/${difficulty}: campfire including boundary clears both freezes/exposure`, b.player.cold.frozenMs === 0 && enemy.cold.frozenMs === 0 &&
      b.player.cold.exposureMs === 0 && enemy.cold.exposureMs === 0 && env.affect(enemy, enemy.cold, 0).warm);
    h.ms(1600);
    h.check(`${mapId}/${difficulty}: campfire prevents refreezing`, b.player.cold.frozenMs === 0 && b.player.cold.exposureMs === 0);
  }
  if (difficulty === 'normal') h.capture(`survival-${mapId}-active`);
}

async function matrix(h) {
  const evidence = [];
  for (const mapId of MAP_IDS) for (const difficulty of DIFFICULTY_ORDER) {
    const b = h.fresh(difficulty, mapId), profile = DIFFICULTY_CONFIGS[difficulty];
    h.check(`${mapId}/${difficulty}: fresh prepare state`, h.s.playerHp === profile.playerHp && h.s.playerMaxHp === profile.playerHp &&
      h.s.currentWave === 0 && h.s.phase === 'prepare' && b.enemies.length === 0 && b.environment.mapId === mapId);
    const origin = { x: b.player.x, y: b.player.y };
    h.keyEvent('keydown', 'd'); h.keyEvent('keydown', 'w'); h.ms(200);
    h.keyEvent('keyup', 'd'); h.keyEvent('keyup', 'w');
    h.check(`${mapId}/${difficulty}: WASD diagonal normalized in world coordinates`, near(Math.hypot(b.player.x - origin.x, b.player.y - origin.y), PLAYER_CONFIG.moveSpeed * 0.2));
    await h.until(`${mapId}/${difficulty}: preparation starts timed survival`, () => h.s.phase === 'survival', 3000);
    b.clearField(); b.spawnClock = -1e9;
    const enemy = h.spawn('grunt', b.player.x + 120, b.player.y);
    h.check(`${mapId}/${difficulty}: scaled enemy HP and birth immunity`, enemy.hp === Math.round(ENEMY_CONFIGS.grunt.maxHp * profile.enemyHpMult * waveHpGrowth(h.s.currentWave)) && !enemy.targetable);
    const enemyHp = enemy.hp; enemy.takeDamage(999);
    h.ms(500);
    h.check(`${mapId}/${difficulty}: birth warning cannot be hit/targeted`, enemy.hp === enemyHp && !enemy.targetable && b.projectiles.length === 0);
    h.ms(430);
    h.check(`${mapId}/${difficulty}: automatic nearest-target fire needs no mouse`, enemy.targetable && b.projectiles.some(p => p.target === enemy));
    b.clearField(); b.spawnClock = -1e9; b.fireClock = 1e9;
    const attacker = h.spawn('boss', b.player.x + 20, b.player.y, true);
    const hp = h.s.playerHp;
    h.ms(attacker.stats.windupMs + 80);
    h.check(`${mapId}/${difficulty}: real enemy windup damages player without destroying attacker`, h.s.playerHp < hp && attacker.alive);
    environmentChecks(h, mapId, difficulty);
    b.clearField(); b.spawnClock = -1e9;
    const damagedHp = h.s.playerHp;
    const healing = h.pickup('heal'), shielding = h.pickup('shield'), haste = h.pickup('haste');
    h.step();
    h.check(`${mapId}/${difficulty}: proximity collects real healing/shield/haste`, !healing.active && !shielding.active && !haste.active &&
      h.s.playerHp === Math.min(h.s.playerMaxHp, damagedHp + PICKUP_CONFIG.heal) && h.s.shield === 30 && h.s.hasteRemainingMs === 8000);
    state.setSkillRemaining(6000);
    const survivor = h.spawn('grunt', 900, 400);
    const pickup = h.pickup('heal', 820, 420); const projectile = h.arrow(400, 420);
    const ledger = [h.s.kills, h.s.gold], permanent = [h.s.playerHp, h.s.shield];
    h.keyEvent('keydown', 'a'); state.setRoundRemaining(32); h.ms(40); h.keyEvent('keyup', 'a');
    h.check(`${mapId}/${difficulty}: timeout advances despite residual enemies with no kill/drop credit`, h.s.phase === 'reward' &&
      !survivor.active && !pickup.active && !projectile.active && b.enemies.length === 0 && b.pickups.length === 0 && b.projectiles.length === 0 && equal(ledger, [h.s.kills, h.s.gold]));
    h.check(`${mapId}/${difficulty}: boundary keeps HP/shield/cooldown, clears temporary state/input`, equal(permanent, [h.s.playerHp, h.s.shield]) &&
      near(h.s.skillRemainingMs, 5968) && h.s.hasteRemainingMs === 0 && b.player.cold.frozenMs === 0 && b.keys.size === 0);
    const item = checkReward(h, `${mapId}/${difficulty}`, DIFFICULTY_ORDER.indexOf(difficulty));
    evidence.push({ mapId, difficulty, initialHp: profile.playerHp, reward: item.selected });
    await realDelay(0);
  }
  return evidence;
}

function targetingDamageAndSkill(h) {
  let b = h.arena();
  h.ms(100); h.check('targeting: empty arena never fires', b.projectiles.length === 0);
  const far = h.spawn('grunt', 910, b.player.y, true);
  const dead = h.spawn('grunt', b.player.x + 20, b.player.y, true); dead.takeDamage(999);
  h.ms(50); h.check('targeting: only out-of-range/dead targets never fire', b.projectiles.length === 0);
  const distant = h.spawn('grunt', b.player.x + 220, b.player.y, true);
  const closest = h.spawn('grunt', b.player.x + 100, b.player.y, true);
  // The new rig releases at 60% of the 300ms swing, so read the arrow shortly after that throw frame.
  h.ms(210);
  const aimed = b.projectiles.at(-1);
  h.check('targeting: nearest living target selected automatically', aimed?.target === closest && aimed.target !== far && aimed.target !== distant,
    { live: b.projectiles.length, targets: b.projectiles.map(p => p.target?.id ?? null), closest: closest.id, distant: distant.id });
  aimed.launch(-0.4, PLAYER_CONFIG.projectileSpeed, PLAYER_CONFIG.homingTurnRate);
  const angle = aimed.velocity.angle(); aimed.step(16);
  h.check('targeting: homing turns without changing speed', Phaser.Math.Angle.Wrap(aimed.velocity.angle() - angle) > 0 && near(aimed.velocity.length(), PLAYER_CONFIG.projectileSpeed));
  closest.takeDamage(999); const deadAngle = aimed.velocity.angle(); aimed.step(16);
  h.check('targeting: dead lock continues straight', near(aimed.velocity.angle(), deadAngle));

  b = h.arena();
  const moving = h.spawn('grunt', 400, 200, true);
  moving.step(1000, h.time, { x: 400, y: 400 }, 4, false);
  const crossed = h.arrow(300, 270, 1, 2000);
  b.stepProjectiles(100);
  h.check('sweep: moving target crossing arrow path is hit between endpoints', moving.previousY === 200 && moving.y > 330 && moving.hp < moving.maxHp && !crossed.active);
  b = h.arena();
  const farther = h.spawn('grunt', 440, 270, true), nearer = h.spawn('grunt', 400, 270, true);
  h.arrow(300, 270, 1, 4000); b.stepProjectiles(48);
  h.check('sweep: earliest contact wins, not array order', nearer.hp < nearer.maxHp && farther.hp === farther.maxHp);
  b = h.arena();
  const edge = h.spawn('grunt', 992, 270, true), edgeArrow = h.arrow(970, 270, 1, 980);
  b.stepProjectiles(48);
  h.check('sweep: collision resolves before offscreen cleanup', edge.hp < edge.maxHp && !edgeArrow.active);

  b = h.arena(); state.addPlayerDefense(3); state.addShield(30);
  let hp = h.s.playerHp;
  b.hitPlayer(13);
  h.check('damage: defense precedes shield and full absorption grants protection', h.s.shield === 20 && h.s.playerHp === hp && h.s.invulnerableMs === PLAYER_CONFIG.invulnerabilityMs);
  b.hitPlayer(1000);
  h.check('damage: invulnerability blocks a second same-step hit', h.s.shield === 20 && h.s.playerHp === hp);
  h.ms(PLAYER_CONFIG.invulnerabilityMs + 1); b.hitPlayer(33);
  h.check('damage: shield overflow reaches HP only after defense', h.s.shield === 0 && h.s.playerHp === hp - 10);

  b = h.arena(); h.key(' ');
  const cooling = h.s.skillRemainingMs;
  h.check('skill: cast animation only releases arrows at the throw frame', b.projectiles.length === 0 && b.player.isAttacking &&
    cooling > PLAYER_CONFIG.skillCooldownMs - 60);
  h.ms(320);
  const arrows = [...b.projectiles];
  h.check('skill: keyboard makes configured radial arrows and starts cooldown', arrows.length === PLAYER_CONFIG.skillArrows && h.s.skillRemainingMs > 0);
  const angles = arrows.map(p => (p.velocity.angle() + Math.PI * 2) % (Math.PI * 2)).sort((a, c) => a - c);
  h.check('skill: arrows span a full evenly spaced circle', angles.every((a, i) => i === 0 || near(a - angles[i - 1], Math.PI * 2 / PLAYER_CONFIG.skillArrows)));
  h.key(' '); h.key(' ', true); h.ms(400);
  // Radial arrows leave the arena after roughly 660ms, so judge by object identity rather than a live count.
  const extras = b.projectiles.filter(projectile => !arrows.includes(projectile));
  h.check('skill: cooldown/repeat cannot create more arrows', extras.length === 0,
    { live: b.projectiles.length, released: arrows.length, extras: extras.length });
  h.ms(PLAYER_CONFIG.skillCooldownMs);
  h.check('skill: cooldown reaches ready via simulation', h.s.skillRemainingMs === 0 && b.projectiles.length === 0);
  h.key(' '); h.ms(300);
  h.check('skill: can cast again after real cooldown', b.projectiles.length === PLAYER_CONFIG.skillArrows);

  b = h.fresh();
  h.keyEvent('keydown', 'ArrowRight'); h.keyEvent('keydown', 'ArrowDown'); h.ms(8000);
  h.keyEvent('keyup', 'ArrowRight'); h.keyEvent('keyup', 'ArrowDown');
  h.check('movement: world coordinates clamped by entity radius', b.player.x <= ARENA.right - PLAYER_CONFIG.radius && b.player.y <= ARENA.bottom - PLAYER_CONFIG.radius &&
    near(b.player.x, ARENA.right - PLAYER_CONFIG.radius));

  b = h.arena(); b.clearField(); b.fireClock = 1e9;
  const body = b.player.character;
  const sprite = b.player.sprite;
  const walk = (key) => { h.keyEvent('keydown', key); h.step(4); h.keyEvent('keyup', key); };
  const facing = () => ({ texture: sprite.texture.key, flipX: sprite.flipX });
  walk('w');
  h.check('facing: walking up shows the back art', sprite.texture.key === body.back, facing());
  walk('s');
  h.check('facing: walking down shows the front art', sprite.texture.key === body.front, facing());
  walk('a');
  h.check('facing: walking left mirrors the side art', sprite.texture.key === body.side && sprite.flipX, facing());
  walk('d');
  h.check('facing: walking right keeps the unmirrored side art', sprite.texture.key === body.side && !sprite.flipX, facing());
  const quarry = h.spawn('grunt', b.player.x - 200, b.player.y, true);
  b.fireClock = 1e9; h.ms(100);
  h.check('facing: standing still hands the body back to the aim target',
    sprite.texture.key === body.side && sprite.flipX && quarry.alive, { ...facing(), target: [quarry.x, quarry.y] });
  h.keyEvent('keydown', 'w'); b.fireClock = 1e9; h.step(4);
  h.check('facing: movement outranks aiming while walking', sprite.texture.key === body.back, facing());
  h.keyEvent('keyup', 'w');
}

function timingBoundaries(h) {
  let b = h.arena('normal', 'volcano');
  b.fireClock = 1e9;
  b.environment.step(ENVIRONMENT_CONFIG.volcano.calmMs + ENVIRONMENT_CONFIG.volcano.warningMs, b.player);
  const zone = b.environment.zones[0];
  b.player.setPosition(zone.x, zone.y);
  b.environment.remainingMs = 5;
  state.setInvulnerability(10);
  const hp = h.s.playerHp;
  h.step(1, 16);
  h.check('timing: lava contact before calm boundary still damages after protection expires', h.s.playerHp === hp - ENVIRONMENT_CONFIG.volcano.damage && b.environment.phase === 'calm');

  b = h.arena('normal', 'polar'); b.fireClock = 1e9;
  b.environment.step(ENVIRONMENT_CONFIG.polar.calmMs + ENVIRONMENT_CONFIG.polar.warningMs + 1, b.player);
  const fire = MAP_CONFIGS.polar.campfires[1];
  b.player.setPosition(fire.x - fire.radius - 0.1, fire.y);
  b.player.cold.exposureMs = ENVIRONMENT_CONFIG.polar.exposureMs - 10;
  h.keyEvent('keydown', 'd'); h.step(1, 16); h.keyEvent('keyup', 'd');
  h.check('timing: movement into warmth precedes exposure expiry', b.player.x > fire.x - fire.radius && b.player.cold.frozenMs === 0 && b.player.cold.exposureMs === 0,
    { x: b.player.x, boundary: fire.x - fire.radius, cold: { ...b.player.cold } });

  const enemy = h.spawn('grunt', 530, 175, true);
  enemy.cooldownRemainingMs = 500; enemy.windupRemainingMs = 400;
  const before = [enemy.x, enemy.y];
  const damage = enemy.step(800, h.time, b.player, 1, true);
  h.check('timing: frozen enemy cooldown advances while movement and windup stop', damage === 0 && enemy.cooldownRemainingMs === 0 && enemy.windupRemainingMs === 400 && equal(before, [enemy.x, enemy.y]));
}

function pickups(h) {
  const b = h.arena();
  const heal = h.pickup('heal');
  h.check('pickup: full HP does not waste healing', !heal.tryCollect(b.player) && heal.active);
  state.damagePlayer(10);
  h.check('pickup: heal clamps once at maximum', heal.tryCollect(b.player) && h.s.playerHp === h.s.playerMaxHp && !heal.active);
  state.damagePlayer(5);
  h.check('pickup: disposed item cannot heal twice', !heal.tryCollect(b.player) && h.s.playerHp === h.s.playerMaxHp - 5);
  const shield1 = h.pickup('shield'); shield1.tryCollect(b.player);
  h.check('pickup: shield supplies 30 absorption without healing', h.s.shield === PICKUP_CONFIG.shield && h.s.playerHp === h.s.playerMaxHp - 5);
  state.addShield(20); h.pickup('shield').tryCollect(b.player);
  const extra = h.pickup('shield');
  h.check('pickup: shield capped at 60 and full shield item remains', h.s.shield === 60 && !extra.tryCollect(b.player) && extra.active);
  state.addFireRateBonus(0.6); h.pickup('haste').tryCollect(b.player);
  const rate = state.getEffectiveFireRate(); h.ms(1000); h.pickup('haste').tryCollect(b.player);
  h.check('pickup: haste refreshes 8 seconds instead of stacking rate', h.s.hasteRemainingMs === PICKUP_CONFIG.hasteMs &&
    near(rate, (PLAYER_CONFIG.fireRate + 0.6) * 1.5) && near(state.getEffectiveFireRate(), rate));
  const distant = h.pickup('heal', 900, 420);
  h.ms(PICKUP_CONFIG.lifetimeMs + 1);
  h.check('pickup: uncollected item expires by combat time', !distant.active && !b.pickups.includes(distant) && h.s.hasteRemainingMs === 0);
  b.clearField();
  h.check('pickup: field cleanup leaves no ground objects', b.pickups.length === 0);
  for (let i = 0; i < PICKUP_CONFIG.maxAlive; i++) h.pickup('heal', 700 + i % 8 * 20, 180 + Math.floor(i / 8) * 20);
  const enemy = h.spawn('grunt', 650, 330, true), kills = h.s.kills;
  const random = Math.random;
  Math.random = () => 0;
  try {
    h.arrow(enemy.x, enemy.y, enemy.maxHp); b.stepProjectiles(0);
    h.check('pickup: full field still rewards kill but rejects another drop', h.s.kills === kills + 1 && b.pickups.length === PICKUP_CONFIG.maxAlive && !enemy.alive,
      { kills: h.s.kills, pickups: b.pickups.length, cap: PICKUP_CONFIG.maxAlive });
  } finally { Math.random = random; }
}

function pauseAndLifecycle(h) {
  for (const phase of ['prepare', 'survival', 'boss-intro', 'boss']) {
    const b = h.arena('normal', 'polar');
    state.setPhase(phase); b.prepareRemaining = 3000; b.fireClock = 500;
    b.environment.step(ENVIRONMENT_CONFIG.polar.calmMs + ENVIRONMENT_CONFIG.polar.warningMs + 1, b.player);
    b.player.cold.frozenMs = 800;
    h.spawn('boss', 850, 200, true).cold.frozenMs = 800;
    h.arrow(300, 250, 1, 100); h.pickup('heal', 800, 400);
    state.setSkillRemaining(5000); state.setHaste(5000); state.setInvulnerability(500);
    h.keyEvent('keydown', 'w'); h.key('Escape');
    h.check(`pause/${phase}: ESC clears held movement and requests`, b.paused && b.keys.size === 0 && !b.skillRequested);
    const snapshot = h.snapshot(); h.ms(900);
    h.check(`pause/${phase}: all gameplay clocks and entities freeze`, h.snapshot() === snapshot);
    h.key('Escape');
    h.keyEvent('keydown', 'd'); window.dispatchEvent(new Event('blur'));
    const blurred = h.snapshot(); h.ms(500);
    h.check(`blur/${phase}: pauses and clears keys without offline simulation`, b.paused && b.keys.size === 0 && h.snapshot() === blurred);
    window.dispatchEvent(new Event('focus')); h.step();
    h.check(`blur/${phase}: focus alone cannot resume`, b.paused);
    h.key('Escape'); h.keyEvent('keydown', 'a'); h.hidden(true);
    const hidden = h.snapshot(); h.ms(500); h.hidden(false);
    h.check(`hidden/${phase}: freezes every timer and requires explicit resume`, b.paused && b.keys.size === 0 && h.snapshot() === hidden);
    h.key('Escape');
    h.check(`resume/${phase}: explicit continuation resumes`, !b.paused);
  }
  const b = h.arena('normal', 'volcano');
  h.ms(ENVIRONMENT_CONFIG.volcano.calmMs + 1); h.key('Escape');
  const warning = h.snapshot(); h.ms(1000);
  h.check('pause: warning locations/countdown remain frozen', warning === h.snapshot());
  h.key('Escape');
  const before = h.s.elapsedMs; h.keyEvent('keydown', 'd'); h.step(1, 300);
  h.check('long delta: >250ms pauses without catch-up damage/time', b.paused && b.keys.size === 0 && h.s.elapsedMs === before);
  h.key('Escape'); h.keyEvent('keydown', 'w'); b.endSurvival();
  const reward = h.snapshot(); h.ms(1000); window.dispatchEvent(new Event('blur')); h.hidden(true); h.ms(500); h.hidden(false);
  h.check('reward: time/input freeze under blur/hidden', h.snapshot() === reward && b.keys.size === 0);
  h.key('Escape');
  h.check('reward: ESC skips once without pausing next preparation', h.s.phase === 'prepare' && h.s.currentWave === 1 && h.s.takenRewardIds.length === 0 && !b.paused);
  h.keyEvent('keydown', 'd'); h.start(SceneKeys.MainMenu); h.keyEvent('keydown', 'a');
  h.check('shutdown: old Battle input handlers cannot retain keys', b.keys.size === 0 && !b.rewardPanel.visible && !b.pausePanel.visible);
  h.keyEvent('keyup', 'a'); h.keyEvent('keyup', 'd');
}

function waveGrowthCurve(h) {
  // 站桩自动攻击必须随回合失去统治力，所以逐回合量化原生生成入口的生命成长。
  const b = h.arena('hard', 'forest'); b.fireClock = 1e9;
  const curve = [];
  for (const wave of WAVE_CONFIGS) {
    state.setCurrentWave(wave.index);
    b.clearField();
    const grunt = h.spawn('grunt', b.player.x + 240, b.player.y, true);
    const runner = h.spawn('runner', b.player.x + 270, b.player.y, true);
    const expected = type => Math.round(ENEMY_CONFIGS[type].maxHp * DIFFICULTY_CONFIGS.hard.enemyHpMult * waveHpGrowth(wave.index));
    curve.push({ wave: wave.index, growth: waveHpGrowth(wave.index), gruntHp: grunt?.hp ?? 0, runnerHp: runner?.hp ?? 0 });
    h.check(`growth/wave-${wave.index + 1}: spawnEnemy applies difficulty then wave growth`, grunt?.hp === expected('grunt') && runner?.hp === expected('runner'),
      { expected: { grunt: expected('grunt'), runner: expected('runner') }, curve });
  }
  b.clearField();
  const boss = h.spawn('boss', b.player.x + 300, b.player.y, true);
  h.check('growth/boss: final-round scaling also applies to the Boss', boss?.maxHp === Math.round(ENEMY_CONFIGS.boss.maxHp * DIFFICULTY_CONFIGS.hard.enemyHpMult *
    waveHpGrowth(WAVE_CONFIGS.length - 1)), { bossHp: boss?.maxHp ?? 0, curve });
  const grows = curve.every((entry, index) => index === 0 || entry.gruntHp > curve[index - 1].gruntHp);
  h.check('growth: enemy HP rises every round so late rounds cannot be trivially cleared', grows &&
    curve[curve.length - 1].gruntHp > curve[0].gruntHp * 2, { curve });
  state.setCurrentWave(0);
  b.clearField();
  return curve;
}

function spawnAndDropBoundaries(h) {
  for (const mapId of MAP_IDS) {
    const b = h.arena('normal', mapId);
    const spawned = b.spawnEnemy('grunt');
    h.check(`spawn/${mapId}: native placement keeps distance, radius and warning`, !!spawned && !spawned.targetable &&
      Math.hypot(spawned.x - b.player.x, spawned.y - b.player.y) >= 230 && !b.environment.isUnsafe(spawned) &&
      spawned.x >= ARENA.left + spawned.stats.size / 2 && spawned.x <= ARENA.right - spawned.stats.size / 2 &&
      spawned.y >= ARENA.top + spawned.stats.size / 2 && spawned.y <= ARENA.bottom - spawned.stats.size / 2);
    const unsafe = b.environment.isUnsafe;
    b.environment.isUnsafe = () => true;
    try {
      const count = b.enemies.length;
      h.check(`spawn/${mapId}: no legal point defers instead of spawning on player`, b.spawnEnemy('grunt') === null && b.enemies.length === count);
    } finally { b.environment.isUnsafe = unsafe; }
  }
  let b = h.arena(); b.fireClock = 1e9;
  const wave = WAVE_CONFIGS[h.s.currentWave];
  for (let i = 0; i < wave.maxAlive; i++) h.spawn('grunt', 850, 160);
  b.spawnClock = wave.spawnIntervalMs;
  h.ms(wave.spawnIntervalMs * 3);
  h.check('spawn: full population does not exceed the cap or accumulate debt', b.enemies.length === wave.maxAlive && b.spawnClock < wave.spawnIntervalMs);
  for (const enemy of b.enemies) enemy.destroy(); b.enemies = [];
  h.step();
  h.check('spawn: freed capacity cannot unleash a deferred burst', b.enemies.length <= 1);

  b = h.arena(); b.fireClock = 1e9;
  const random = Math.random;
  Math.random = lcg(17); // Stateful even for Phaser UUIDs; never a constant global RNG.
  let drops = 0;
  try {
    for (let index = 0; index < 24; index++) {
      const enemy = h.spawn('grunt', 650, 330, true);
      const before = [h.s.kills, h.s.gold, b.pickups.length];
      h.arrow(enemy.x, enemy.y, enemy.maxHp); h.arrow(enemy.x, enemy.y, enemy.maxHp);
      b.stepProjectiles(0);
      const newDrops = b.pickups.length - before[2]; drops += newDrops;
      h.check(`drop/${index + 1}: one kill gets one ledger entry and at most one item`, h.s.kills === before[0] + 1 &&
        h.s.gold === before[1] + enemy.goldReward && newDrops >= 0 && newDrops <= 1);
      b.stepProjectiles(0);
      h.check(`drop/${index + 1}: repeated corpse collision cannot reward twice`, h.s.kills === before[0] + 1 && b.pickups.length === before[2] + newDrops);
      for (const arrow of b.projectiles) arrow.destroy(); b.projectiles = [];
      h.ms(250);
    }
    h.check('drop: seeded real kills exercise actual pickup creation', drops > 0, { kills: h.s.kills, drops, seed: 17 });
    const ledger = [h.s.kills, h.s.gold]; b.clearField();
    h.check('drop: clearField destroys drops without another kill/reward', b.pickups.length === 0 && equal(ledger, [h.s.kills, h.s.gold]));
  } finally { Math.random = random; }
}

function bossAndDeathBoundaries(h) {
  let b = h.arena('normal', 'polar'); state.setPhase('boss'); b.fireClock = 1e9;
  const boss = h.spawn('boss', 430, 175, true);
  b.player.setPosition(510, 175);
  b.environment.step(ENVIRONMENT_CONFIG.polar.calmMs + ENVIRONMENT_CONFIG.polar.warningMs + 1, b.player);
  boss.cold.frozenMs = 900;
  boss.summonClock = BOSS_CONFIG.summonIntervalMs - 1;
  boss.windupRemainingMs = 1;
  const hp = h.s.playerHp, summonClock = boss.summonClock, position = [boss.x, boss.y];
  h.ms(300);
  h.check('boss: freezing suspends movement, attack and summons', equal(position, [boss.x, boss.y]) && h.s.playerHp === hp &&
    boss.summonClock === summonClock && boss.windupRemainingMs === 1 && b.enemies.length === 1);

  b = h.arena(); state.setPhase('boss');
  const bounded = h.spawn('boss', 800, 200, true);
  for (let i = 0; i < 10; i++) bounded.step(BOSS_CONFIG.summonIntervalMs, h.time, b.player, 0, false);
  h.check('boss: alive summon cap is enforced', b.enemies.filter(e => e !== bounded && e.alive).length === BOSS_CONFIG.maxSummonsAlive);
  for (let i = 0; i < 20; i++) {
    for (const e of b.enemies) if (e !== bounded && e.active) e.destroy();
    b.enemies = [bounded];
    bounded.step(BOSS_CONFIG.summonIntervalMs, h.time, b.player, 0, false);
  }
  h.check('boss: cumulative summon budget stops growth', bounded.summonsSucceeded === BOSS_CONFIG.summonBudget && b.enemies.length === 1);

  b = h.arena(); state.setPhase('boss');
  const striking = h.spawn('boss', b.player.x + 10, b.player.y, true);
  striking.summonClock = BOSS_CONFIG.summonIntervalMs; striking.windupRemainingMs = 1;
  let summonCalls = 0;
  striking.onSummon = () => { summonCalls++; return true; };
  const meleeDamage = striking.step(1, h.time, b.player);
  h.check('boss: melee hit resolves before any same-frame summon', meleeDamage > 0 && summonCalls === 0 && striking.summonsSucceeded === 0 && b.enemies.length === 1,
    { meleeDamage, summonCalls, summonsSucceeded: striking.summonsSucceeded });

  b = h.arena(); state.setPhase('boss');
  const fatal = h.spawn('grunt', b.player.x + 10, b.player.y, true);
  fatal.windupRemainingMs = 1;
  const dyingBoss = h.spawn('boss', 760, 300, true);
  state.damagePlayer(h.s.playerHp - 1);
  h.pickup('heal'); h.arrow(dyingBoss.x, dyingBoss.y, dyingBoss.maxHp);
  h.step();
  h.check('same-frame: lethal player hit precedes healing/projectile/Boss victory', h.s.phase === 'finished' && h.s.playerHp === 0 &&
    h.s.kills === 0 && h.s.gold === 0 && dyingBoss.hp > 0 && b.keys.size === 0);
  const terminal = JSON.stringify(h.s); h.ms(500);
  h.check('finished: later steps cannot mutate terminal combat state', JSON.stringify(h.s) === terminal);
  h.ms(1100);
  const result = h.game.scene.keys[SceneKeys.Result];
  h.check('same-frame: result snapshot is defeat', h.game.scene.isActive(SceneKeys.Result) && result.summary.win === false && result.summary.kills === 0);
}

async function completeRun(h, mapId) {
  h.start(SceneKeys.MainMenu); h.key('Enter'); h.key('2');
  await h.loadFrom(() => h.key('Enter'), mapId, 'normal');
  const b = h.battle;
  // Explicit assisted soak: real 45/50/55/60/60s timers, normal spawns/attacks/environment.
  // This proves progression, not balance or human survivability.
  state.addMaxHealth(100000);
  const rounds = [], rewards = [], budget = WAVE_CONFIGS.reduce((sum, wave) => sum + wave.durationMs + wave.breakMs, 0) + 20000;
  let spent = 0, fixedMap = true;
  while (h.s.phase !== 'boss' && spent < budget) {
    fixedMap &&= h.s.mapId === mapId && b.environment.mapId === mapId;
    // One assertion per phase change, not a huge per-frame report.
    if (h.s.phase === 'survival' && !rounds.includes(h.s.currentWave)) rounds.push(h.s.currentWave);
    if (h.s.phase === 'reward') {
      if (rewards.length === 0) h.capture(`survival-reward-${mapId}`);
      rewards.push(checkReward(h, `soak/${mapId}/reward-${rewards.length + 1}`, rewards.length % 3));
    }
    if (h.s.phase === 'boss-intro') {
      h.check(`soak/${mapId}: fifth timeout cleans field before Boss`, b.enemies.length === 0 && b.projectiles.length === 0 && b.pickups.length === 0);
      h.capture(`survival-boss-intro-${mapId}`);
      await h.until(`soak/${mapId}: Boss entry completes`, () => h.s.phase === 'boss', BOSS_CONFIG.introMs + 200);
      break;
    }
    h.ms(200); spent += 200;
    if (spent % 4000 === 0) await realDelay(0);
  }
  h.check(`soak/${mapId}: map remains fixed through all rounds`, fixedMap);
  h.check(`soak/${mapId}: all five timers and four permanent rewards completed`, h.s.phase === 'boss' && equal(rounds, [0, 1, 2, 3, 4]) &&
    rewards.length === 4 && new Set(h.s.takenRewardIds).size === 4 && h.s.elapsedMs >= WAVE_CONFIGS.reduce((sum, wave) => sum + wave.durationMs, 0) - 1);
  const boss = b.enemies.find(e => e.stats.type === 'boss');
  h.check(`soak/${mapId}: exactly one Boss spawns`, !!boss && b.enemies.length === 1);
  b.fireClock = 1e9; // Preserve boss until its real summon clock elapses.
  await h.until(`soak/${mapId}: Boss summons real minions`, () => b.enemies.some(e => e !== boss && e.alive), 25000);
  h.check(`soak/${mapId}: no ordinary wave spawning after Boss entry`, b.enemies.filter(e => e.stats.type === 'boss').length === 1 && b.enemies.length <= 1 + BOSS_CONFIG.maxSummonsAlive);
  await h.until(`soak/${mapId}: Boss birth warning ends`, () => boss.targetable, 1000);
  h.capture(`survival-boss-${mapId}`);
  const summons = b.enemies.filter(e => e !== boss && e.alive);
  const kills = h.s.kills;
  h.arrow(boss.x, boss.y, boss.maxHp); b.stepProjectiles(0);
  h.check(`soak/${mapId}: Boss death wins with living summons`, h.s.phase === 'finished' && boss.hp === 0 && summons.length > 0 &&
    summons.every(e => e.hp > 0) && h.s.kills === kills + 1);
  await h.until(`soak/${mapId}: victory result`, () => h.game.scene.isActive(SceneKeys.Result), 1800);
  const summary = { ...h.game.scene.keys[SceneKeys.Result].summary, takenRewardIds: [...h.s.takenRewardIds] };
  h.check(`soak/${mapId}: result retains map/difficulty and exactly four upgrades`, summary.win && summary.mapId === mapId && summary.difficulty === 'normal' && summary.takenRewardIds.length === 4);
  h.capture(`survival-victory-${mapId}`);
  return { kind: 'accelerated-assisted-progression', assists: ['+100000 max HP', 'hold auto fire during Boss summon', 'fixture lethal arrow after real summons'], rounds, rewards, summary };
}

async function naturalRun(h, mapId, difficulty, nextMap) {
  // Pin the strongest roster entry so the recorded end reflects the curve, not a random selection.
  state.selectCharacter('lulu');
  h.start(SceneKeys.MainMenu); h.key('Enter'); h.key(String(DIFFICULTY_ORDER.indexOf(difficulty) + 1));
  await h.loadFrom(() => h.key('Enter'), mapId, difficulty);
  const b = h.battle;
  let simulated = 0;
  // No HP, damage, spawn, cooldown or position mutation; stationary keyboard policy.
  while (!h.game.scene.isActive(SceneKeys.Result) && simulated < 420000) {
    if (h.s.phase === 'reward') h.key('Escape');
    h.ms(200); simulated += 200;
    if (simulated % 4000 === 0) await realDelay(0);
  }
  const summary = h.game.scene.keys[SceneKeys.Result].summary;
  const consistent = summary.win === false ? h.s.playerHp === 0 : summary.wave === WAVE_CONFIGS.length - 1;
  h.check(`natural/${difficulty}/${mapId}: unmodified automatic combat reaches one consistent natural end`,
    h.game.scene.isActive(SceneKeys.Result) && h.s.phase === 'finished' && consistent && summary.mapId === mapId,
    { simulatedMs: simulated, phase: h.s.phase, summary });
  h.capture(`survival-${difficulty}-idle-${summary.win ? 'clear' : 'defeat'}-${mapId}`);
  if (nextMap) {
    await h.loadFrom(() => h.key('Enter'), nextMap, difficulty);
    h.check(`restart/${mapId}: result Enter randomizes map and resets everything`, h.s.mapId === nextMap && h.s.playerHp === DIFFICULTY_CONFIGS[difficulty].playerHp &&
      h.s.shield === 0 && h.s.playerDefense === 0 && h.s.skillRemainingMs === 0 && h.s.hasteRemainingMs === 0 && h.s.attackDamageBonus === 0 &&
      h.s.fireRateBonus === 0 && h.s.takenRewardIds.length === 0 && h.battle.keys.size === 0 && b.projectiles.length === 0);
    h.key('Escape'); h.ms(250);
    await h.loadFrom(() => h.button(h.battle.pausePanel.root, '重新开始'), mapId, difficulty);
    h.key('Escape'); h.ms(250); h.button(h.battle.pausePanel.root, '返回主菜单');
    h.check('restart: pause menu returns to minimal title', h.game.scene.isActive(SceneKeys.MainMenu));
    h.key('Enter');
    h.check('restart: one Enter reaches Difficulty only, no stale handlers', h.game.scene.isActive(SceneKeys.Difficulty));
  }
  return { kind: 'accelerated-unmodified-idle-run', policy: 'no movement, no skills, skip permanent rewards', character: 'lulu',
    mapId, difficulty, win: summary.win, summary: { ...summary } };
}

export async function runCombatChecks() {
  const h = createHarness('combat');
  audio.setMuted(true);
  try {
    h.check('browser: real Phaser renderer and logical canvas', !!h.game.renderer && h.game.scale.gameSize.width === 960 && h.game.scale.gameSize.height === 540);
    const recordKey = recordStorageKey();
    h.check('record: survival uses a versioned key distinct from legacy defense', recordKey !== 'qoder-defense-best', { key: recordKey });
    await entries(h);
    const characters = await characterTraits(h);
    await hiddenLoading(h);
    await failedAndCancelledLoading(h);
    const matrixEvidence = await matrix(h);
    targetingDamageAndSkill(h);
    timingBoundaries(h);
    pickups(h);
    pauseAndLifecycle(h);
    spawnAndDropBoundaries(h);
    bossAndDeathBoundaries(h);
    const growthCurve = waveGrowthCurve(h);
    const victories = [], naturalEnds = [];
    for (const [index, mapId] of MAP_IDS.entries()) {
      victories.push(await completeRun(h, mapId));
      naturalEnds.push(await naturalRun(h, mapId, 'hard', MAP_IDS[(index + 1) % MAP_IDS.length]));
    }
    h.check('natural/hard: unmodified idle play dies on every map', naturalEnds.every(run => run.win === false),
      naturalEnds.map(run => ({ mapId: run.mapId, win: run.win, kills: run.summary.kills, elapsedMs: run.summary.elapsedMs })));
    const easyClear = await naturalRun(h, 'forest', 'easy', null);
    h.check('natural/easy: unmodified idle play still clears the gentlest map', easyClear.win === true && easyClear.summary.wave === WAVE_CONFIGS.length - 1,
      { mapId: easyClear.mapId, win: easyClear.win, summary: easyClear.summary });
    return { suite: 'survival-combat', checks: h.checks, screenshots: h.screenshots, captures: h.captures,
      matrix: matrixEvidence, victories, naturalEnds, easyClear, growthCurve, recordKey, characters,
      coverage: ['real-entry-three-maps', 'cold-cache-hot-cache-failure-retry-cancel', 'three-maps-three-difficulties',
        'world-movement-auto-target-relative-sweep', 'movement-driven-facing', 'four-rewards-five-timed-rounds-boss', 'player-death-precedence',
        'damage-shield-invulnerability-skill', 'environment-both-actors', 'pickup-lifecycle', 'pause-blur-hidden-restart',
        'character-roster-selection-and-traits', 'unmodified-idle-run-and-restart', 'per-wave-enemy-hp-growth'],
      limitations: ['Accelerated simulation is not human playtesting.', 'Assisted progression runs do not validate balance.',
        'The unmodified idle outcome depends on the selected character, so every run pins the strongest roster entry.'] };
  } catch (error) { h.exception(error); throw error; }
  finally { h.dispose(); }
}
