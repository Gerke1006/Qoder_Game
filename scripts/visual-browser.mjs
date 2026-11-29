import { createHarness, Phaser, state, SceneKeys, MAP_IDS, MAP_CONFIGS, mapAssets, PLAYER_CONFIG, audio,
  objects, visible, inCanvas, recordStorageKey, realDelay } from './survival-browser-helper.mjs';
import { TitleKeys, UiKeys, AssetKeys } from '../src/game/types/index.ts';
import { ARENA } from '../src/game/data/PlayerConfig.ts';
import { ENVIRONMENT_CONFIG } from '../src/game/data/MapConfig.ts';
import { BOSS_CONFIG } from '../src/game/data/EnemyConfig.ts';
import { CHARACTERS } from '../src/game/data/CharacterConfig.ts';
import { loadBest } from '../src/game/utils/BestRecord.ts';

const sparks = scene => objects(scene).filter(item => item.type === 'ParticleEmitter' && item.texture?.key === AssetKeys.Spark);
const luminance = rgb => rgb.map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function inspectPresentation(h, root, seen) {
  for (const item of objects(root).filter(visible)) {
    if (item.texture?.key === '__MISSING') h.check('assets: no missing texture in actual display list', false, { name: item.name });
    if (item instanceof Phaser.GameObjects.Text) {
      h.check('layout: visible text fits canvas and has no stale defense copy', inCanvas(item) && !/基地|攻城|守卫用时|五波全清/.test(item.text),
        { name: item.name, text: item.text, bounds: item.getBounds() });
    }
    if (!Object.values(TitleKeys).includes(item.texture?.key)) continue;
    const key = item.texture.key;
    const image = item.texture.getSourceImage();
    h.check(`heading: ${key} is real, contained, aspect-preserving art`, item instanceof Phaser.GameObjects.Image &&
      image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0 && inCanvas(item) &&
      Math.abs(item.scaleX - item.scaleY) < 1e-6 && Math.abs(item.displayWidth / item.displayHeight - image.naturalWidth / image.naturalHeight) < 1e-6,
      { bounds: item.getBounds(), sourceSize: [image.width, image.height] });
    seen.add(key);
  }
}
function inspectHud(h) {
  const root = h.named(h.battle, 'battle-hud');
  const leaves = objects(root).filter(item => visible(item) &&
    (item instanceof Phaser.GameObjects.Text || item instanceof Phaser.GameObjects.Image || item.input?.enabled));
  for (const item of leaves) {
    const b = item.getBounds();
    h.check('HUD: chrome leaves playable arena unobscured', b.bottom <= ARENA.top + 1 || b.top >= ARENA.bottom - 1,
      { name: item.name, text: item.text, bounds: b });
  }
  h.check('HUD: live map and player HP are present', h.named(root, 'hud-map').text === MAP_CONFIGS[h.s.mapId].name &&
    h.named(root, 'player-health').text.includes(`${Math.ceil(h.s.playerHp)} / ${h.s.playerMaxHp}`));
}
function inspectButton(h, object) {
  const hit = object.input?.hitArea;
  h.check(`hit area: ${object.name} matches authored button size`, !!hit && hit.width === object.width && hit.height === object.height &&
    inCanvas(object), { visibleSize: [object.width, object.height], hit: hit && [hit.width, hit.height] });
}
function canvasPixels(h) {
  h.render();
  const probe = document.createElement('canvas'); probe.width = 960; probe.height = 540;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(h.game.canvas, 0, 0, 960, 540);
  return ctx.getImageData(0, 0, 960, 540).data;
}
function sample(pixels, x, y) {
  const index = (Math.round(y) * 960 + Math.round(x)) * 4;
  return [pixels[index], pixels[index + 1], pixels[index + 2]];
}
function fitCheck(h) {
  h.game.scale.refresh(); h.render();
  const rect = h.game.canvas.getBoundingClientRect();
  h.check('FIT: canvas retains 16:9 inside actual viewport', Math.abs(rect.width / rect.height - 960 / 540) < 0.01 &&
    rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
    { viewport: [innerWidth, innerHeight], canvasRect: rect.toJSON() });
}

async function audioChecks(h, watchMood, watched) {
  const waveformEvidence = [];
  for (const mood of ['menu', 'battle', 'boss', 'reward', 'victory', 'defeat']) {
    const buffer = audio.musicBuffers.get(mood);
    h.check(`audio: ${mood} has native stereo PCM`, buffer instanceof AudioBuffer && buffer.numberOfChannels === 2 && buffer.duration > 1);
    let peak = 0, energy = 0, stereoDifference = 0, finite = true, positive = false, negative = false, hash = 2166136261;
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    for (let i = 0; i < left.length; i++) {
      const l = left[i], r = right[i];
      finite &&= Number.isFinite(l) && Number.isFinite(r);
      peak = Math.max(peak, Math.abs(l), Math.abs(r)); energy += l * l + r * r;
      stereoDifference += Math.abs(l - r); positive ||= l > 0.001; negative ||= l < -0.001;
      hash = Math.imul(hash ^ Math.round(l * 1e6), 16777619) >>> 0;
    }
    const rms = Math.sqrt(energy / (left.length * 2));
    const evidence = { mood, frames: buffer.length, duration: buffer.duration, sampleRate: buffer.sampleRate, peak, rms, hash };
    waveformEvidence.push(evidence);
    h.check(`audio: ${mood} is finite, non-silent, stereo, unclipped`, finite && positive && negative && peak > 0.01 && peak <= 0.83 &&
      rms > 0.001 && stereoDifference / left.length > 0.0001, evidence);
  }
  h.check('audio: six moods have different PCM', new Set(waveformEvidence.map(item => item.hash)).size === 6);
  await h.wait('audio: replaced sources really ended', () => [...watched].every(([source, record]) => source === audio.musicSource || record.ended), 5000);
  const before = new Set(audio.voices.keys()); audio.play('reward');
  const voices = [...audio.voices.keys()].filter(source => !before.has(source));
  h.check('audio: reward cue schedules four finite native voices', voices.length === 4 && voices.every(v => v instanceof OscillatorNode));
  await h.wait('audio: completed voices are released', () => voices.every(v => !audio.voices.has(v)), 5000);
  for (const [cue, count] of [['warning', 2], ['heal', 3], ['haste', 1], ['shield', 2]]) {
    const existing = new Set(audio.voices.keys());
    audio.play(cue);
    const created = [...audio.voices.keys()].filter(source => !existing.has(source));
    h.check(`audio: ${cue} schedules native synthesized voices`, created.length === count && created.every(v => v instanceof OscillatorNode));
    await h.wait(`audio: ${cue} voices release after playback`, () => created.every(v => !audio.voices.has(v)), 5000);
  }
  audio.play('skill'); audio.setMuted(true);
  h.check('audio: mute clears voices and master immediately', audio.isMuted() && audio.master.gain.value === 0 && audio.voices.size === 0);
  // A new instance reads persisted mute state; do not overwrite/revive the singleton for dispose testing.
  const probe = new audio.constructor();
  try { h.check('audio: mute persists across instances', probe.isMuted()); } finally { probe.dispose(); }
  audio.setMuted(false);
  await h.wait('audio: unmute restores master', () => audio.master.gain.value > 0.8, 5000);
  const music = audio.musicSource, ambience = audio.ambienceSource;
  h.hidden(true);
  await h.wait('audio: actual visibility listener suspends context/voices/birds', () => audio.ctx.state === 'suspended' &&
    audio.master.gain.value === 0 && audio.voices.size === 0 && audio.birdTimer === null, 5000);
  h.hidden(false);
  await h.wait('audio: visible resumes without duplicate loops', () => audio.ctx.state === 'running' && audio.master.gain.value > 0.8 &&
    audio.musicSource === music && audio.ambienceSource === ambience && audio.birdTimer !== null, 5000);
  watchMood(audio.mood);

  const isolated = new audio.constructor();
  let ctx;
  try {
    isolated.setMood('battle'); isolated.setMuted(false); isolated.play('shoot');
    h.check('audio: no implicit context creation without unlock', isolated.ctx === null);
    isolated.unlock();
    await h.wait('audio: independent lifecycle context unlocks', () => isolated.ctx?.state === 'running', 5000);
    ctx = isolated.ctx; isolated.play('reward'); isolated.setHidden(true);
    isolated.dispose(); isolated.dispose(); isolated.setHidden(false); isolated.unlock();
    await h.wait('audio: dispose closes even a pending suspend/resume', () => ctx.state === 'closed', 5000);
    h.check('audio: dispose releases all resources and cannot resurrect', isolated.ctx === null && isolated.musicSource === null &&
      isolated.ambienceSource === null && isolated.ambienceLfo === null && isolated.birdTimer === null && isolated.voices.size === 0 &&
      isolated.musicBuffers.size === 0 && isolated.ambienceNodes.length === 0 && isolated.master === null && isolated.musicGain === null);
  } finally { isolated.dispose(); }
  return waveformEvidence;
}

// Invoked with CDP userGesture:true. Audio uses real time, simulation uses headlessStep.
export async function runVisualChecks() {
  const h = createHarness('visual'), seen = new Set(), watched = new Map();
  const capture = h.capture;
  h.capture = name => {
    h.render();
    for (const scene of h.game.scene.getScenes(true)) inspectPresentation(h, scene, seen);
    capture(name);
  };
  const watchMood = mood => {
    const source = audio.musicSource;
    h.check(`audio: real scene mood ${mood}`, audio.mood === mood && audio.ctx?.state === 'running' &&
      source instanceof AudioBufferSourceNode && source.loop && source.buffer === audio.musicBuffers.get(mood));
    if (!watched.has(source)) {
      const record = { mood, ended: false }; watched.set(source, record);
      const ended = () => { record.ended = true; };
      h.on(source, 'ended', ended);
    }
    audio.setMood(mood);
    h.check(`audio: repeated ${mood} reuses source`, audio.musicSource === source);
  };
  try {
    audio.setHidden(false); audio.setPaused(false); audio.setMuted(false); audio.unlock();
    await h.wait('audio: CDP user gesture unlocks native AudioContext', () => audio.ctx?.state === 'running', 5000);
    h.check('audio: music and ambience are native independent nodes', audio.master instanceof GainNode && audio.musicGain instanceof GainNode &&
      audio.ambienceSource instanceof AudioBufferSourceNode && audio.ambienceSource.loop && audio.birdTimer !== null);
    await h.preloadMaps();
    // Baked gameplay art must survive the delivered character PNGs sharing PreloadScene.
    for (const key of [AssetKeys.Ground, AssetKeys.Leaf, AssetKeys.Spark, AssetKeys.CardFill,
      AssetKeys.EnemyGrunt, AssetKeys.EnemyRunner, AssetKeys.Boss, AssetKeys.Projectile, AssetKeys.Arrow,
      AssetKeys.PlayerBody, AssetKeys.PlayerBodySide, AssetKeys.PlayerBodyBack, AssetKeys.PlayerArm,
      AssetKeys.NaidanBody, AssetKeys.NaidanBodySide, AssetKeys.NaidanBodyBack, AssetKeys.NaidanArm]) {
      const source = h.game.textures.exists(key) ? h.game.textures.get(key).getSourceImage() : null;
      h.check(`assets: ${key} is ready for gameplay rendering`, !!source && source.width > 0 && source.height > 0, { key });
    }
    for (const key of [...Object.values(TitleKeys), UiKeys.Cover, UiKeys.DifficultyEasy, UiKeys.DifficultyNormal, UiKeys.DifficultyHard,
      ...MAP_IDS.flatMap(id => mapAssets(id).map(a => a.key))]) {
      const exists = h.game.textures.exists(key);
      const source = exists ? h.game.textures.get(key).getSourceImage() : null;
      h.check(`assets: ${key} decoded from an actual image`, exists && source instanceof HTMLImageElement && source.complete && source.naturalWidth > 0 && source.naturalHeight > 0);
    }
    fitCheck(h);
    state.resetRun('normal', 'forest');
    const menu = h.start(SceneKeys.MainMenu); watchMood('menu');
    const start = h.named(menu, 'start-run'), title = h.named(menu, TitleKeys.Game), cover = h.named(menu, 'menu-cover');
    inspectButton(h, start);
    h.check('title: only cover, brand art and start control', objects(menu).filter(item => visible(item) && item.input?.enabled).length === 1 &&
      !objects(menu).some(item => visible(item) && item instanceof Phaser.GameObjects.Text) && title.getBounds().bottom < start.getBounds().top &&
      cover.getBounds().left <= 0 && cover.getBounds().right >= 960 && cover.getBounds().top <= 0 && cover.getBounds().bottom >= 540);
    h.capture('visual-title'); h.clickObject(start);
    const difficulty = h.game.scene.keys[SceneKeys.Difficulty];
    const cards = ['easy', 'normal', 'hard'].map(id => h.named(difficulty, `difficulty-${id}`));
    h.check('difficulty: three equal, separated cards', cards.every(card => inCanvas(card) && card.width === cards[0].width && card.height === cards[0].height) &&
      cards[0].getBounds().right < cards[1].getBounds().left && cards[1].getBounds().right < cards[2].getBounds().left);
    inspectButton(h, h.named(difficulty, 'confirm-run'));
    h.capture('visual-difficulty');
    h.button(difficulty, '玩法说明');
    const help = h.named(difficulty, 'help-panel');
    const copy = objects(help).filter(o => typeof o.text === 'string').map(o => o.text).join('\n');
    h.check('help: survival controls and all environment mechanisms explained', ['WASD', '自动', '空格', 'Boss', '护盾', '火堆', '倒计时'].every(word => copy.includes(word)));
    h.key('Enter'); h.key('3');
    h.check('help: modal blocks confirm and difficulty keys', h.game.scene.isActive(SceneKeys.Difficulty) && h.s.difficulty === 'normal');
    h.capture('visual-help'); h.key('Escape');
    h.check('help: ESC removes modal', !help.active);

    h.clickObject(objects(difficulty).find(item => String(item.getData?.('label') ?? '').startsWith('人物 · ')));
    const roster = h.named(difficulty, 'character-selection');
    for (const entry of CHARACTERS) {
      const portrait = h.game.textures.get(entry.portrait).getSourceImage();
      const body = h.game.textures.get(entry.side).getSourceImage();
      h.check(`assets: ${entry.id} portrait, body and arm are real decoded art`,
        portrait instanceof HTMLImageElement && portrait.complete && portrait.naturalWidth > 0 &&
        body instanceof HTMLImageElement && body.complete && body.naturalWidth > 0 &&
        [entry.front, entry.back, entry.arm, entry.projectile].every(key => h.game.textures.exists(key)),
        { portrait: portrait?.width, body: body?.width });
      h.check(`character: ${entry.id} card renders its own portrait, name and trait`,
        objects(roster).some(item => item.texture?.key === entry.portrait && visible(item)) &&
        objects(roster).some(item => item.text === entry.name && visible(item) && inCanvas(item)));
    }
    h.capture('visual-character-select');
    h.key('Escape');
    h.check('character: the roster modal closes without leaving Difficulty', !roster.active && h.game.scene.isActive(SceneKeys.Difficulty));

    for (const [index, mapId] of MAP_IDS.entries()) {
      if (index > 0) { h.start(SceneKeys.MainMenu); h.key('Enter'); }
      h.key('2');
      await h.loadFrom(() => h.key('Enter'), mapId, 'normal', `visual-loading-${mapId}`);
      const b = h.battle; b.beginWave(); b.spawnClock = -1e9;
      watchMood('battle');
      h.spawn('grunt', 750, 240); h.spawn('runner', 850, 380);
      state.addShield(30); state.setHaste(8000); h.ms(800);
      inspectHud(h); h.capture(`visual-battle-${mapId}`);
      b.clearField(); b.spawnClock = -1e9;
      h.ms(ENVIRONMENT_CONFIG[mapId].calmMs + 1);
      h.capture(`visual-${mapId}-warning`);
      h.ms(b.environment.remainingMs + 1);
      h.capture(`visual-${mapId}-active`);
    }

    let b = h.arena(); b.fireClock = 1e9;
    const victim = h.spawn('grunt', 650, 320, true);
    const playerPosition = [b.player.x, b.player.y];
    b.player.recoil(); h.ms(50);
    h.check('effects: recoil affects only child art, never world coordinates', Math.abs(b.player.sprite.x) > 0.1 &&
      b.player.x === playerPosition[0] && b.player.y === playerPosition[1]);
    h.ms(150);
    h.check('effects: recoil returns to origin', Math.abs(b.player.sprite.x) < 0.001);
    b.hitSpark(victim.x, victim.y, true); victim.takeDamage(1);
    h.check('effects: native hit particles and tint are present', sparks(b).some(p => p.getAliveParticleCount() > 0) && victim.sprite.isTinted);
    h.ms(100);
    h.check('effects: hit tint expires by simulation', !victim.sprite.isTinted);
    victim.takeDamage(victim.hp);
    const transient = sparks(b); h.ms(750);
    h.check('effects: corpse and all hit/death emitters are disposed', !victim.active && !b.enemies.includes(victim) && transient.every(p => !p.active));

    const rigImages = objects(b.player).filter(item => item instanceof Phaser.GameObjects.Image);
    h.check('character: the battle rig composes real body, arm and held-art layers',
      rigImages.some(item => item.texture.key === b.player.character.side && visible(item)) &&
      rigImages.some(item => item.texture.key === b.player.character.arm && visible(item)) &&
      rigImages.some(item => item.texture.key === b.player.character.projectile) &&
      rigImages.every(item => item.texture.key !== '__MISSING'), { layers: [...new Set(rigImages.map(item => item.texture.key))] });
    state.selectCharacter('naidan');
    const archer = h.arena();
    h.check('character: the archer rig draws a bow and never holds fruit',
      archer.player.character.attack === 'bow' &&
      objects(archer.player).filter(item => item instanceof Phaser.GameObjects.Graphics).some(item => item.commandBuffer.length > 0) &&
      !objects(archer.player).some(item => item instanceof Phaser.GameObjects.Image && item.texture.key === AssetKeys.Projectile));
    h.spawn('grunt', archer.player.x + 300, archer.player.y, true);
    h.ms(320);
    const shafts = archer.projectiles.filter(item => item.texture.key === AssetKeys.Arrow);
    h.check('character: the released arrow renders as wide arrow art, not a spinning dot',
      shafts.length > 0 && shafts.every(item => item.displayWidth > item.displayHeight), { arrows: shafts.length, live: archer.projectiles.length });
    state.selectCharacter('lulu');

    b = h.arena('normal', 'polar'); b.fireClock = 1e9;
    b.player.setPosition(480, 240);
    const items = ['heal', 'haste', 'shield'].map((kind, i) => h.pickup(kind, 330 + i * 150, 335));
    const plain = canvasPixels(h);
    // Compare each native rendered pickup against its actual snowy background, not a mock DOM label.
    items.forEach(p => p.setVisible(false)); const backdrop = canvasPixels(h); items.forEach(p => p.setVisible(true));
    const pickupContrast = items.map(item => {
      const points = [[16, 0], [-16, 0], [0, 16], [0, -16]];
      const ratios = points.map(([dx, dy]) => contrast(luminance(sample(plain, item.x + dx, item.y + dy)), luminance(sample(backdrop, item.x + dx, item.y + dy))));
      h.check(`polar: ${item.kind} has visible backing, icon and readable label`, Math.max(...ratios) > 1.4 &&
        objects(item).some(o => o instanceof Phaser.GameObjects.Text && visible(o) && inCanvas(o)) &&
        objects(item).some(o => o instanceof Phaser.GameObjects.Image && visible(o)), { sampleContrast: ratios });
      return { kind: item.kind, ratios };
    });
    const noShield = canvasPixels(h); state.addShield(60); h.step(1, 0); const withShield = canvasPixels(h);
    const px = b.player.x + PLAYER_CONFIG.radius + 7, py = b.player.y;
    h.check('polar: shield ring changes actual snow pixels', contrast(luminance(sample(noShield, px, py)), luminance(sample(withShield, px, py))) > 1.4);
    inspectHud(h); h.capture('visual-polar-pickups-shield');
    h.pickup('haste'); h.step();
    h.check('HUD: haste and effective rate match pickup state', h.named(b, 'haste-status').text.includes('1.5') &&
      objects(b.hud.root).some(o => typeof o.text === 'string' && o.text.includes(`${state.getEffectiveFireRate().toFixed(1)} 发/秒`)));
    h.capture('visual-polar-haste');

    await h.wait('audio: full battle music level settles', () => audio.musicGain.gain.value > 0.3, 5000);
    const music = audio.musicSource;
    h.button(b.hud.root, '暂停 / ESC'); h.ms(250);
    inspectButton(h, objects(b.pausePanel.root).find(o => o.getData?.('label') === '继续冒险'));
    await h.wait('audio: pause lowers gain without replacing source', () => audio.paused && audio.musicSource === music && audio.musicGain.gain.value < 0.15, 5000);
    h.capture('visual-pause');
    h.clickObject(b.pausePanel.muteButton.container);
    h.check('audio: pause mute works through real UI', audio.isMuted() && audio.master.gain.value === 0);
    h.clickObject(b.pausePanel.muteButton.container);
    h.button(b.pausePanel.root, '继续冒险');
    await h.wait('audio: continue restores music', () => !audio.paused && audio.musicGain.gain.value > 0.3, 5000);

    b = h.arena(); b.endSurvival(); h.ms(800); watchMood('reward');
    h.capture('visual-rewards'); h.key('1'); h.ms(250);
    h.check('visual: permanent upgrade appears in HUD', h.s.takenRewardIds.length === 1 && !!b.hud.upgradeToast);
    h.capture('visual-upgrade'); watchMood('battle');
    state.setCurrentWave(4); b.beginWave(); b.endSurvival();
    h.capture('visual-boss-intro');
    await h.until('visual: Boss is truly in boss phase', () => h.s.phase === 'boss', BOSS_CONFIG.introMs + 100);
    watchMood('boss');
    const boss = b.enemies.find(e => e.stats.type === 'boss');
    b.fireClock = 1e9; h.ms(750); boss.takeDamage(1); h.step();
    h.check('boss: live HP bar reflects entity', b.hud.bossRoot.visible && b.hud.bossHpText.text.includes(`${boss.hp} / ${boss.maxHp}`));
    inspectHud(h); h.capture('visual-boss');
    const recordKey = recordStorageKey();
    const legacy = JSON.stringify({ difficulty: 'hard', kills: 999999, elapsedMs: 1, wins: 99 });
    localStorage.setItem('qoder-defense-best', legacy); localStorage.removeItem(recordKey);
    h.check('record: old defense record is ignored', loadBest() === null);
    h.arrow(boss.x, boss.y, boss.maxHp); b.stepProjectiles(0);
    await h.until('visual: real Boss death reaches victory', () => h.game.scene.isActive(SceneKeys.Result), 1800);
    watchMood('victory'); h.capture('visual-victory');
    h.check('record: new survival snapshot persists without overwriting legacy', loadBest()?.mapId === h.s.mapId && loadBest()?.difficulty === h.s.difficulty &&
      localStorage.getItem('qoder-defense-best') === legacy);
    h.key('Escape'); watchMood('menu');
    b = h.arena(); b.fireClock = 1e9; state.damagePlayer(h.s.playerHp - 1);
    h.spawn('grunt', b.player.x + 10, b.player.y, true);
    await h.until('visual: actual attack reaches defeat', () => h.game.scene.isActive(SceneKeys.Result), 2500);
    watchMood('defeat'); h.capture('visual-defeat');

    h.reduced(true);
    h.check('reduced motion: matchMedia retains native methods', window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !window.matchMedia('(prefers-reduced-motion: no-preference)').matches && typeof window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener === 'function');
    for (const mapId of MAP_IDS) {
      b = h.arena('normal', mapId); b.fireClock = 1e9;
      h.ms(ENVIRONMENT_CONFIG[mapId].calmMs + 1);
      const mapWorld = h.named(b, `map-world-${mapId}`);
      h.check(`reduced/${mapId}: static hazard geometry survives with no annotation text`, b.mapRenderer.graphics.commandBuffer.length > 0 &&
        !objects(mapWorld).some(o => o instanceof Phaser.GameObjects.Text && visible(o)));
      const enemy = h.spawn('grunt', 850, 220, true);
      b.player.recoil(); b.hitSpark(400, 240, true); h.key(' '); h.ms(300);
      h.check(`reduced/${mapId}: skill still creates real radial arrows`, h.s.skillRemainingMs > 0 && b.projectiles.length === PLAYER_CONFIG.skillArrows,
        { phase: h.s.phase, paused: b.paused, skillRemainingMs: h.s.skillRemainingMs, projectiles: b.projectiles.length, requested: b.skillRequested,
          playerHp: h.s.playerHp, frozenMs: b.player.cold.frozenMs });
      const scale = [enemy.sprite.scaleX, enemy.sprite.scaleY];
      let quiet = true;
      for (let i = 0; i < 10; i++) {
        h.step(); quiet &&= !b.cameras.main.shakeEffect.isRunning && !b.cameras.main.flashEffect.isRunning && sparks(b).length === 0 &&
          b.player.sprite.x === 0 && b.player.sprite.y === 0 && enemy.sprite.scaleX === scale[0] && enemy.sprite.scaleY === scale[1];
      }
      h.check(`reduced/${mapId}: no camera shake, recoil, pulse or particle bursts`, quiet);
      h.capture(`visual-reduced-${mapId}`);
    }
    b.endSurvival();
    const reducedCards = objects(b.rewardPanel.root).filter(o => typeof o.getData?.('choose') === 'function');
    h.check('reduced: rewards immediately readable at full scale', reducedCards.length === 3 && reducedCards.every(c => c.alpha === 1 && c.scaleX === 1 && c.scaleY === 1));
    h.capture('visual-reduced-reward');
    h.keyEvent('keydown', '3');
    h.check('reduced: choice commits without animated delay', h.s.phase === 'prepare' && h.s.takenRewardIds.length === 1 && !b.rewardPanel.visible);
    h.keyEvent('keyup', '3'); h.reduced(false);

    const pcm = await audioChecks(h, watchMood, watched);
    h.check('titles: every registered art title appeared in a real scene', Object.values(TitleKeys).every(key => seen.has(key)),
      { seen: [...seen], missing: Object.values(TitleKeys).filter(key => !seen.has(key)) });
    h.check('snapshots: all captured scene images are distinct', new Set(Object.values(h.screenshots)).size === Object.keys(h.screenshots).length);
    return { suite: 'survival-visual-audio', checks: h.checks, screenshots: h.screenshots, captures: h.captures, pcm, pickupContrast,
      coverage: ['title-difficulty-three-map-loading', 'HUD-layout-live-state', 'all-registered-art-headings', 'snow-pickup-shield-pixels',
        'reduced-motion-static-hazards', 'six-mood-native-PCM', 'mute-hidden-resume-dispose'],
      limitations: ['Pixel/geometry checks are not a human review of readability or AI image text.', 'Native PCM checks do not verify subjective auditory quality.'] };
  } catch (error) { h.exception(error); throw error; }
  finally { h.dispose(); }
}

/** Additional real viewport pass; no duplicate audio or five-minute soak. */
export async function runViewportChecks() {
  const h = createHarness('viewport'), seen = new Set();
  try {
    await realDelay(50); fitCheck(h);
    h.start(SceneKeys.MainMenu); inspectPresentation(h, h.game.scene.keys[SceneKeys.MainMenu], seen); h.capture('viewport-960-title');
    h.key('Enter'); inspectPresentation(h, h.game.scene.keys[SceneKeys.Difficulty], seen); h.capture('viewport-960-difficulty');
    await h.preloadMaps();
    h.arena('normal', 'polar'); state.addShield(30); h.step(); inspectHud(h);
    inspectPresentation(h, h.battle, seen); h.capture('viewport-960-polar');
    return { suite: 'survival-fit-viewport', checks: h.checks, screenshots: h.screenshots, captures: h.captures };
  } catch (error) { h.exception(error); throw error; }
  finally { h.dispose(); }
}
