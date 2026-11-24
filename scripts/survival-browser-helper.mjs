import * as Phaser from 'phaser';
import * as state from '../src/game/state/GameState.ts';
import { SceneKeys, DESIGN_SIZE } from '../src/game/types/index.ts';
import { MAP_IDS, MAP_CONFIGS, mapAssets } from '../src/game/data/MapConfig.ts';
import { PLAYER_CONFIG } from '../src/game/data/PlayerConfig.ts';
import { Projectile } from '../src/game/entities/Projectile.ts';
import { Pickup } from '../src/game/entities/Pickup.ts';
import { audio } from '../src/game/systems/AudioSystem.ts';
import bestRecordSource from '../src/game/utils/BestRecord.ts?raw';

export { Phaser, state, SceneKeys, MAP_IDS, MAP_CONFIGS, mapAssets, PLAYER_CONFIG, audio };
export const FRAME_MS = 1000 / 60;
export const realDelay = ms => new Promise(resolve => window.setTimeout(resolve, ms));
export function lcg(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
// Read the actual implementation; do not guess a versioned storage key.
export function recordStorageKey() {
  const match = bestRecordSource.match(/(?:const|let)\s+(?:STORAGE_KEY|BEST_RECORD_KEY)\s*=\s*['"]([^'"]+)['"]/);
  if (!match) throw new Error('Cannot locate BestRecord storage key in its actual implementation');
  return match[1];
}
export function objects(root) {
  const found = [];
  const visit = item => {
    if (!item) return;
    found.push(item);
    if (Array.isArray(item.list)) item.list.forEach(visit);
  };
  if (root?.children?.list) root.children.list.forEach(visit);
  else visit(root);
  return found;
}
export function visible(object) {
  if (!object?.active || !object.visible || !object.scene?.sys.isActive()) return false;
  for (let item = object; item; item = item.parentContainer) {
    if (item.visible === false || item.alpha <= 0.01) return false;
  }
  return true;
}
export function inCanvas(object, tolerance = 1) {
  const b = object.getBounds();
  return b.width > 0 && b.height > 0 && b.left >= -tolerance && b.top >= -tolerance &&
    b.right <= DESIGN_SIZE.width + tolerance && b.bottom <= DESIGN_SIZE.height + tolerance;
}
export function rewardState() {
  const s = state.getRunState();
  return { playerHp: s.playerHp, playerMaxHp: s.playerMaxHp, playerDefense: s.playerDefense,
    attackDamageBonus: s.attackDamageBonus, fireRateBonus: s.fireRateBonus, gold: s.gold,
    takenRewardIds: [...s.takenRewardIds] };
}
export function expectedReward(before, reward) {
  const after = { ...before, takenRewardIds: [...before.takenRewardIds, reward.id] };
  const { kind, value } = reward.effect;
  if (kind === 'health') { after.playerMaxHp += value; after.playerHp = Math.min(after.playerMaxHp, after.playerHp + value); }
  else {
    const field = { damage: 'attackDamageBonus', fireRate: 'fireRateBonus', defense: 'playerDefense' }[kind];
    if (!field) throw new Error(`Not a permanent survival reward: ${kind}`);
    after[field] += value;
  }
  return after;
}

/** Shared browser fixture. Only Phaser rendering is skipped; its clock/events still run. */
export function createHarness(suite) {
  const game = window.game;
  if (!game?.renderer) throw new Error('A live development Phaser game is required');
  const checks = [], screenshots = {}, captures = [], removers = [];
  window[`__${suite}Checks`] = checks;
  window[`__${suite}Screenshots`] = screenshots;
  const savedStorage = new Map(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]));
  const originals = { now: Date.now, random: Math.random, rng: Phaser.Math.RND.state(),
    matchMedia: Object.getOwnPropertyDescriptor(window, 'matchMedia'), media: window.matchMedia,
    hidden: Object.getOwnPropertyDescriptor(document, 'hidden'), visibility: Object.getOwnPropertyDescriptor(document, 'visibilityState'),
    audio: { muted: audio.isMuted(), paused: audio.paused, hidden: audio.hidden, mood: audio.mood },
    running: game.loop.running, callback: game.loop.callback, hasFocus: game.hasFocus, inFocus: game.loop.inFocus };
  let time = performance.now(), wall = originals.now(), reducedMotion = false;
  game.loop.stop();
  Date.now = () => wall;
  Math.random = lcg(20261125);
  Phaser.Math.RND.sow([`survival-${suite}`]);
  window.matchMedia = function (query) {
    const media = originals.media.call(window, query);
    if (!String(query).includes('prefers-reduced-motion')) return media;
    return new Proxy(media, { get(target, property) {
      if (property === 'matches') return String(query).includes('no-preference') ? !reducedMotion : reducedMotion;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
  };

  const h = {
    game, checks, screenshots, captures,
    get time() { return time; },
    get battle() { return game.scene.keys[SceneKeys.Battle]; },
    get s() { return state.getRunState(); },
    check(name, pass, evidence = {}) {
      checks.push({ name, pass: Boolean(pass), evidence });
      if (!pass) throw new Error(`${name}: ${JSON.stringify(evidence)}`);
    },
    exception(error) {
      if (checks.at(-1)?.pass !== false) checks.push({ name: `${suite}: unexpected exception`, pass: false,
        evidence: { error: error?.stack ?? String(error) } });
    },
    step(count = 1, delta = FRAME_MS) {
      for (let i = 0; i < count; i++) {
        time += delta; wall += delta;
        // Phaser headlessStep emits POST_RENDER(null) without drawing. Do not let that
        // falsely satisfy RunLoading's first-visible-preview gate; game.step renders it.
        const emit = game.events.emit;
        game.events.emit = function (event, ...args) {
          if ((event === Phaser.Core.Events.PRE_RENDER || event === Phaser.Core.Events.POST_RENDER) && args[0] === null) return false;
          return emit.call(this, event, ...args);
        };
        try { game.headlessStep(time, delta); } finally { game.events.emit = emit; }
      }
    },
    ms(duration) {
      let remaining = duration;
      while (remaining > 0.00001) {
        const delta = Math.min(FRAME_MS, remaining);
        h.step(1, delta); remaining -= delta;
      }
    },
    async wait(name, predicate, timeout = 20000) {
      const deadline = performance.now() + timeout;
      while (!predicate() && performance.now() < deadline) await realDelay(10);
      h.check(name, predicate());
    },
    async until(name, predicate, maxSimMs = 10000) {
      let spent = 0;
      while (!predicate() && spent < maxSimMs) {
        h.step(); spent += FRAME_MS;
        // Let fetch, image decode, WebAudio ended events and CDP share the event loop.
        if (Math.round(spent / FRAME_MS) % 120 === 0) await realDelay(0);
      }
      h.check(name, predicate(), { simulatedMs: spent, phase: h.s.phase });
    },
    render() { game.step(time, 0); },
    mouse(type, x, y) {
      const rect = game.canvas.getBoundingClientRect();
      game.canvas.dispatchEvent(new MouseEvent(type, { clientX: rect.left + x * rect.width / DESIGN_SIZE.width,
        clientY: rect.top + y * rect.height / DESIGN_SIZE.height, button: 0,
        buttons: type === 'mouseup' || type === 'mousemove' ? 0 : 1, bubbles: true }));
    },
    click(x, y) {
      h.render(); h.mouse('mousemove', x, y); h.mouse('mousedown', x, y);
      try { h.step(); } finally { h.mouse('mouseup', x, y); }
      h.step(2);
    },
    clickObject(object) {
      h.check('input: visible interactive canvas object', !!object && visible(object) && object.input?.enabled,
        { name: object?.name });
      // Interactive size excludes decorative glows outside the actual hit area.
      const matrix = object.getWorldTransformMatrix();
      const point = matrix.transformPoint(0, 0);
      h.click(point.x, point.y);
    },
    named(root, name) {
      const object = objects(root).find(item => item.name === name);
      h.check(`UI object: ${name}`, !!object);
      return object;
    },
    button(root, label) {
      const text = objects(root).find(item => item.text === label && item.parentContainer?.input?.enabled && visible(item));
      h.check(`input: ${label}`, !!text);
      h.clickObject(text.parentContainer);
    },
    keyEvent(type, key, repeat = false) {
      const special = { Enter: [13, 'Enter'], Escape: [27, 'Escape'], ' ': [32, 'Space'],
        ArrowLeft: [37, 'ArrowLeft'], ArrowUp: [38, 'ArrowUp'], ArrowRight: [39, 'ArrowRight'], ArrowDown: [40, 'ArrowDown'] };
      const [keyCode, code] = special[key] ?? [key.toUpperCase().charCodeAt(0), /^\d$/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`];
      window.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, which: keyCode, repeat, bubbles: true }));
    },
    key(key, repeat = false) {
      h.keyEvent('keydown', key, repeat);
      try { h.step(); } finally { h.keyEvent('keyup', key); }
      h.step();
    },
    reduced(value) { reducedMotion = value; },
    hidden(value) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value ? 'hidden' : 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    },
    start(scene, data) {
      for (const active of game.scene.getScenes(true)) game.scene.stop(active.sys.settings.key);
      game.scene.processQueue(); game.scene.start(scene, data); game.scene.processQueue();
      h.step(2);
      return game.scene.keys[scene];
    },
    fresh(difficulty = 'normal', mapId = 'forest') {
      h.check('fixture: all three maps are decoded before direct Battle', MAP_IDS.every(id => mapAssets(id).every(a => game.textures.exists(a.key))));
      // Stop first: old shutdown may otherwise clear the newly reset run's temporary effects.
      for (const active of game.scene.getScenes(true)) game.scene.stop(active.sys.settings.key);
      game.scene.processQueue();
      state.resetRun(difficulty, mapId);
      return h.start(SceneKeys.Battle);
    },
    arena(difficulty = 'normal', mapId = 'forest') {
      const battle = h.fresh(difficulty, mapId);
      battle.beginWave(); battle.spawnClock = -1e9;
      return battle;
    },
    spawn(type, x, y, ready = false) {
      const enemy = h.battle.spawnEnemy(type, { x, y });
      h.check(`fixture: spawn ${type}`, !!enemy);
      if (ready) enemy.step(enemy.spawnRemainingMs, time, h.battle.player, 1, true);
      return enemy;
    },
    arrow(x, y, damage = 1, speed = 0, angle = 0) {
      const arrow = new Projectile(h.battle, x, y, damage);
      arrow.launch(angle, speed); h.battle.projectiles.push(arrow); return arrow;
    },
    pickup(kind, x = h.battle.player.x, y = h.battle.player.y) {
      const item = new Pickup(h.battle, x, y, kind); h.battle.pickups.push(item); return item;
    },
    snapshot() {
      const b = h.battle;
      return JSON.stringify({ state: h.s, paused: b.paused, prepare: b.prepareRemaining, fire: b.fireClock, spawn: b.spawnClock,
        player: [b.player.x, b.player.y, b.player.cold], environment: [b.environment.phase, b.environment.remainingMs, b.environment.zones],
        enemies: b.enemies.map(e => [e.x, e.y, e.hp, e.cold, e.spawnRemainingMs, e.windupRemainingMs, e.cooldownRemainingMs, e.summonClock]),
        projectiles: b.projectiles.map(p => [p.x, p.y]), pickups: b.pickups.map(p => [p.kind, p.remainingMs]) });
    },
    capture(name) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name) || screenshots[name]) throw new Error(`Invalid/duplicate snapshot name: ${name}`);
      h.render();
      const probe = document.createElement('canvas'); probe.width = 96; probe.height = 54;
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(game.canvas, 0, 0, 96, 54);
      const pixels = ctx.getImageData(0, 0, 96, 54).data;
      const colors = new Set(); let opaque = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        colors.add((pixels[i] >> 3) * 1024 + (pixels[i + 1] >> 3) * 32 + (pixels[i + 2] >> 3));
        if (pixels[i + 3] > 240) opaque++;
      }
      screenshots[name] = game.canvas.toDataURL('image/png');
      const evidence = { name, phase: h.s.phase, mapId: h.s.mapId, scene: game.scene.getScenes(true).map(s => s.sys.settings.key),
        simulatedTimeMs: time, width: game.canvas.width, height: game.canvas.height, colors: colors.size };
      captures.push(evidence);
      h.check(`snapshot: ${name} has rendered pixels`, opaque > 96 * 54 * 0.9 && colors.size > 30, evidence);
    },
    on(emitter, event, listener) {
      if (typeof emitter.addEventListener === 'function') emitter.addEventListener(event, listener);
      else emitter.on(event, listener);
      const remove = () => {
        if (typeof emitter.removeEventListener === 'function') emitter.removeEventListener(event, listener);
        else emitter.off(event, listener);
      };
      removers.push(remove); return remove;
    },
    // Restrict deterministic map selection to init, not Phaser UUID/art/audio allocations.
    async withMapChoice(mapId, action) {
      const scene = game.scene.keys[SceneKeys.RunLoading], init = scene.init;
      let seed = 0;
      while (MAP_IDS[Math.floor(lcg(seed)() * MAP_IDS.length)] !== mapId) seed++;
      scene.init = function (data) {
        h.check('restart/confirmation passes difficulty but does not force mapId', data?.mapId === undefined, { data });
        const random = Math.random;
        Math.random = lcg(seed);
        try { return init.call(this, data); } finally { Math.random = random; }
      };
      try { return await action(); } finally { scene.init = init; }
    },
    async loadFrom(trigger, mapId, difficulty, snapshotName) {
      const loading = game.scene.keys[SceneKeys.RunLoading];
      const missingBefore = mapAssets(mapId).filter(a => !game.textures.exists(a.key)).map(a => a.key);
      const wasCold = missingBefore.length > 0;
      const completed = new Set(); let loads = 0, battleCreates = 0;
      const removeFile = h.on(loading.load, Phaser.Loader.Events.FILE_COMPLETE, key => completed.add(key));
      const removeComplete = h.on(loading.load, Phaser.Loader.Events.COMPLETE, () => loads++);
      const removeCreate = h.on(h.battle.events, Phaser.Scenes.Events.CREATE, () => battleCreates++);
      const before = { kills: h.s.kills, gold: h.s.gold, elapsed: h.s.elapsedMs };
      try {
        await h.withMapChoice(mapId, async () => {
          trigger(); game.scene.processQueue(); h.step(1, 0);
          h.check(`entry: ${mapId} enters RunLoading, not Battle`, game.scene.isActive(SceneKeys.RunLoading) && !game.scene.isActive(SceneKeys.Battle));
          h.check('entry: loading receives selected difficulty and random map', loading.difficulty === difficulty && loading.mapId === mapId && h.s.phase === 'loading' && h.s.mapId === mapId);
          await h.wait(`loader: ${mapId} real async completion`, () => loading.failed || (loading.resourcesReady && loading.previewShown));
          h.check(`loader: ${mapId} succeeds`, !loading.failed && loading.resourcesReady);
          h.check('loading does not reset run early', h.s.kills === before.kills && h.s.gold === before.gold && h.s.elapsedMs === before.elapsed && battleCreates === 0);
          h.check(`loader: ${mapId} ${wasCold ? 'cold' : 'cached'} evidence`, !wasCold || (loads >= 1 && missingBefore.every(key => completed.has(key))),
            { wasCold, missingBefore, completeEvents: loads, fileCompleteKeys: [...completed] });
          for (const asset of mapAssets(mapId)) {
            const image = game.textures.get(asset.key).getSourceImage();
            h.check(`loader: decoded ${asset.key}`, image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0);
          }
          const preview = h.named(loading, 'map-preview');
          h.check('loading preview matches this run', preview.texture.key === MAP_CONFIGS[mapId].texture && preview.getData('mapId') === mapId);
          h.render(); // POST_RENDER is the actual start of the 1200ms preview dwell.
          if (snapshotName) h.capture(snapshotName);
          h.keyEvent('keydown', 'Enter', true); h.keyEvent('keyup', 'Enter');
          h.ms(1190);
          h.check('preview is visible for at least 1200 simulated ms', game.scene.isActive(SceneKeys.RunLoading) && battleCreates === 0);
          h.ms(80);
          if (performance.now() - loading.previewStartedAt < 1200) {
            h.check('accelerated simulation cannot skip real preview dwell', game.scene.isActive(SceneKeys.RunLoading) && battleCreates === 0);
          }
          await realDelay(Math.max(0, 1200 - (performance.now() - loading.previewStartedAt)) + 20);
          await h.until('real preview dwell completes before entry', () => game.scene.isActive(SceneKeys.Battle), 2000);
          h.check('entry creates exactly one fresh Battle', game.scene.isActive(SceneKeys.Battle) && battleCreates === 1 &&
            h.s.mapId === mapId && h.s.difficulty === difficulty && h.s.phase === 'prepare' && h.s.kills === 0 && h.s.elapsedMs === 0);
          h.ms(120);
          h.check('held confirmation cannot initialize twice', battleCreates === 1 && h.battle.prepareRemaining < 2600);
        });
      } finally { removeFile(); removeComplete(); removeCreate(); }
      return h.battle;
    },
    async preloadMaps() {
      const missing = [...new Map(MAP_IDS.flatMap(mapAssets).map(a => [a.key, a])).values()].filter(a => !game.textures.exists(a.key));
      if (!missing.length) return;
      const scene = h.start(SceneKeys.MainMenu);
      let done = false, error = null;
      const removeDone = h.on(scene.load, Phaser.Loader.Events.COMPLETE, () => { done = true; });
      const removeError = h.on(scene.load, Phaser.Loader.Events.FILE_LOAD_ERROR, file => { error = file.key; });
      try {
        for (const asset of missing) scene.load.image(asset.key, `/assets/images/${asset.file}`);
        scene.load.start();
        await h.wait('fixture: asynchronous three-map preload completes', () => done || error !== null);
        h.check('fixture: three-map preload succeeds', !error && missing.every(a => game.textures.exists(a.key)), { error });
      } finally { removeDone(); removeError(); }
    },
    dispose() {
      const cleanupErrors = [];
      const run = fn => { try { fn(); } catch (error) { cleanupErrors.push(error); } };
      for (const remove of removers.reverse()) run(remove);
      for (const key of ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter', 'Escape', '1', '2', '3']) run(() => h.keyEvent('keyup', key));
      run(() => h.mouse('mouseup', 0, 0));
      run(() => { Date.now = originals.now; Math.random = originals.random; Phaser.Math.RND.state(originals.rng); });
      const restore = (object, key, descriptor) => { if (descriptor) Object.defineProperty(object, key, descriptor); else delete object[key]; };
      run(() => restore(window, 'matchMedia', originals.matchMedia));
      run(() => restore(document, 'hidden', originals.hidden));
      run(() => restore(document, 'visibilityState', originals.visibility));
      run(() => { audio.setMood(originals.audio.mood); audio.setMuted(originals.audio.muted); audio.setPaused(originals.audio.paused); audio.setHidden(originals.audio.hidden); });
      run(() => {
        for (const key of Object.keys(localStorage)) if (!savedStorage.has(key)) localStorage.removeItem(key);
        for (const [key, value] of savedStorage) localStorage.setItem(key, value);
      });
      run(() => { game.hasFocus = originals.hasFocus; game.loop.inFocus = originals.inFocus; h.render(); });
      if (originals.running) run(() => game.loop.start(originals.callback));
      if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'Browser fixture cleanup failed');
    }
  };
  return h;
}
