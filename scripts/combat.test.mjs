import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
let server, state, combat, waves, upgrades, rewards, rewardConfig, waveConfig, playerConfig, enemyConfig, maps, environment, pickups, pickupConfig, geometry, records, characters;

describe('Survival combat, rounds and environment', { concurrency: false }, () => {
  before(async () => {
    server = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
    const load = path => server.ssrLoadModule(`/src/game/${path}.ts`);
    [state, combat, waves, upgrades, rewards, rewardConfig, waveConfig, playerConfig, enemyConfig, maps, environment, pickups, pickupConfig, geometry, records, characters] = await Promise.all([
      'state/GameState', 'systems/CombatSystem', 'systems/WaveSystem', 'systems/UpgradeSystem', 'systems/RewardSystem',
      'data/RewardConfig', 'data/WaveConfig', 'data/PlayerConfig', 'data/EnemyConfig', 'data/MapConfig',
      'systems/EnvironmentSystem', 'systems/PickupSystem', 'data/PickupConfig', 'utils/Geometry', 'utils/BestRecord', 'data/CharacterConfig'
    ].map(load));
  });
  after(async () => { await server?.close(); });
  beforeEach(() => state.resetRun('normal', 'forest'));

  for (const [difficulty, hp] of [['easy',130],['normal',100],['hard',80]]) {
    test(`${difficulty}: initializes player instead of base`, () => {
      state.resetRun(difficulty, 'polar');
      const s = state.getRunState();
      assert.equal(s.playerHp, hp); assert.equal(s.playerMaxHp, hp); assert.equal(s.mapId, 'polar');
      assert.equal(s.difficulty, difficulty); assert.equal(s.shield, 0); assert.equal(s.phase, 'idle');
      assert.equal('baseHp' in s, false);
    });
  }
  test('map selection updates shared state without resetting combat progress', () => {
    state.addKill(); state.setPhase('survival');
    state.setMapId('volcano');
    assert.equal(state.getRunState().mapId, 'volcano');
    assert.equal(state.getRunState().kills, 1); assert.equal(state.getRunState().phase, 'survival');
    state.setPhase('loading'); assert.equal(state.getRunState().phase, 'loading');
    state.setPhase('idle'); assert.equal(state.getRunState().phase, 'idle');
  });
  test('reset removes every buff, shield, timer and reward', () => {
    state.addShield(40); state.addMaxHealth(50); state.addPlayerDefense(2); state.setHaste(8000);
    state.setInvulnerability(600); state.setRoundRemaining(123); state.setSkillRemaining(456);
    state.addAttackDamageBonus(4); state.addFireRateBonus(1); state.recordReward('test'); state.addElapsed(20);
    state.addGold(50); state.addKill(); state.setPhase('boss');
    state.resetRun('hard','volcano'); const s=state.getRunState();
    assert.deepEqual([s.playerHp,s.playerMaxHp,s.shield,s.playerDefense,s.hasteRemainingMs,s.invulnerableMs,s.roundRemainingMs,s.skillRemainingMs], [80,80,0,0,0,0,0,0]);
    assert.deepEqual(s.takenRewardIds,[]); assert.equal(s.currentWave,-1); assert.equal(s.kills,0); assert.equal(s.gold,0);
    assert.equal(s.attackDamageBonus,0); assert.equal(s.fireRateBonus,0); assert.equal(s.elapsedMs,0);
  });
  test('summary snapshots map, difficulty and reward array', () => {
    state.resetRun('easy','polar'); state.recordReward('oak-heart'); const summary=state.getRunSummary(true);
    state.recordReward('wind-feather'); state.resetRun('hard','forest');
    assert.equal(summary.mapId,'polar'); assert.equal(summary.difficulty,'easy'); assert.deepEqual(summary.takenRewardIds,['oak-heart']);
  });
  test('survival records isolate legacy data and use summary snapshots', () => {
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage'), store=new Map([['qoder-defense-best', '{"kills":9999}']]);
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)}});
    try {
      assert.equal(records.loadBest(),null);
      state.resetRun('easy','polar');state.addKill();state.addElapsed(300000);const win=state.getRunSummary(true);
      state.resetRun('hard','volcano');assert.equal(records.submitWin(win),true);
      assert.deepEqual(records.loadBest(),{mapId:'polar',difficulty:'easy',kills:1,elapsedMs:300000,wins:1});
      assert.equal(records.submitWin({...win,win:false,kills:999}),false);assert.equal(records.loadBest().wins,1);
      assert.equal(records.submitWin({...win,mapId:'forest',elapsedMs:290000}),true);
      assert.equal(records.submitWin({...win,mapId:'volcano',elapsedMs:400000}),false);
      assert.equal(records.loadBest().mapId,'forest');assert.equal(records.loadBest().wins,3);
      assert.equal(store.get('qoder-defense-best'),'{"kills":9999}');
      store.set('qoder-survival-best-v1','{"mapId":"bogus"}');assert.equal(records.loadBest(),null);
      store.set('qoder-survival-best-v1','not-json');assert.equal(records.loadBest(),null);
    } finally { if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage; }
  });
  test('diagonal movement has the same speed as straight movement', () => {
    assert.equal(Math.hypot(...Object.values(combat.movementVector(1,1))),1);
    assert.deepEqual(combat.movementVector(0,0),{x:0,y:0}); assert.deepEqual(combat.movementVector(-1,0),{x:-1,y:0});
  });
  test('target selection excludes dead, spawning and distant enemies', () => {
    const dead={x:1,y:0,alive:false}, spawning={x:2,y:0,alive:true,targetable:false}, live={x:30,y:0,alive:true};
    assert.equal(combat.nearestTarget({x:0,y:0},[dead,spawning,live],50),live);
    assert.equal(combat.nearestTarget({x:0,y:0},[dead,spawning,live],20),null);
    assert.equal(combat.nearestTarget({x:0,y:0},[],500),null);
  });
  test('defense precedes shield; overflow alone reaches HP', () => {
    state.addPlayerDefense(3); state.addShield(10);
    const hit=combat.hurtPlayer(20);
    assert.deepEqual(hit,{amount:17,absorbed:10,hpDamage:7}); assert.equal(state.getRunState().playerHp,93); assert.equal(state.getRunState().shield,0);
  });
  test('shield absorption starts immunity and cannot heal', () => {
    state.addShield(30); const hit=combat.hurtPlayer(9);
    assert.equal(hit.hpDamage,0); assert.equal(state.getRunState().playerHp,100); assert.equal(state.getRunState().shield,21);
    assert.equal(combat.hurtPlayer(100),null); assert.equal(state.getRunState().shield,21);
    state.tickPlayerTimers(600); assert.equal(combat.hurtPlayer(100).hpDamage,79);
  });
  test('minimum incoming damage is one and fatal damage clamps once', () => {
    state.addPlayerDefense(200); assert.equal(combat.hurtPlayer(4).amount,1);
    state.tickPlayerTimers(600); combat.hurtPlayer(9999); assert.equal(state.getRunState().playerHp,0); assert.equal(combat.hurtPlayer(12),null);
  });
  test('damage and deterministic critical roll include permanent bonus', () => {
    state.addAttackDamageBonus(6); assert.deepEqual(combat.rollDamage(12,1,()=>0),{amount:36,crit:true});
    assert.deepEqual(combat.rollDamage(12,1,()=>0.99),{amount:18,crit:false});
    assert.equal(combat.resolveDamage(12),18); assert.equal(combat.resolveDamage(12,1.5),27); assert.equal(combat.resolveDamage(12,2),36);
    let calls=0; assert.deepEqual(combat.applyDamage({alive:false,hp:0,maxHp:20,takeDamage(){calls++;}},12),{amount:0,crit:false}); assert.equal(calls,0);
  });
  test('timers respect elapsed time partition and clamp to zero', () => {
    state.setHaste(8000); state.setSkillRemaining(6000); state.setInvulnerability(600);
    for(let i=0;i<60;i++) state.tickPlayerTimers(100);
    assert.deepEqual([state.getRunState().hasteRemainingMs,state.getRunState().skillRemainingMs,state.getRunState().invulnerableMs],[2000,0,0]);
    state.tickPlayerTimers(9000); assert.equal(state.getRunState().hasteRemainingMs,0);
  });
  test('temporary cleanup preserves permanent stats, shield and skill cooldown', () => {
    state.addShield(30); state.addPlayerDefense(2); state.setHaste(500); state.setInvulnerability(600); state.setSkillRemaining(1000);
    state.clearTemporaryEffects(); const s=state.getRunState();
    assert.deepEqual([s.shield,s.playerDefense,s.skillRemainingMs,s.hasteRemainingMs,s.invulnerableMs],[30,2,1000,0,0]);
  });
  for(let index=0;index<5;index++) test(`round ${index+1} has duration, progressive cap and persistent spawning`,()=>{
    const c=waveConfig.WAVE_CONFIGS[index]; assert.equal(c.durationMs,[45000,50000,55000,60000,60000][index]);
    assert.ok(c.maxAlive>0); assert.equal('spawns' in c,false); assert.equal(waves.chooseEnemy(index,()=>0),'grunt');
    assert.equal(waves.isLastWave(index),index===4); assert.ok(waves.getBreakMs(index)>=0);
    assert.equal(waves.advanceWave(c.durationMs,c.durationMs+1),0);
    let ms=c.durationMs; for(let i=0;i<100;i++)ms=waves.advanceWave(ms,c.durationMs/100); assert.equal(ms,0);
  });
  test('rounds grow enemy HP so late rounds cannot be cleared by standing still',()=>{
    const growth=[1,1.2,1.45,1.75,2.1];
    growth.forEach((value,index)=>{
      assert.equal(waveConfig.WAVE_CONFIGS[index].hpGrowth,value);
      assert.equal(waveConfig.waveHpGrowth(index),value);
      if(index>0) assert.ok(value>waveConfig.waveHpGrowth(index-1));
    });
    assert.equal(waveConfig.waveHpGrowth(-3),growth[0]); assert.equal(waveConfig.waveHpGrowth(99),growth[4]);
    const scaled=hpMult=>Math.round(enemyConfig.ENEMY_CONFIGS.grunt.maxHp*hpMult*waveConfig.waveHpGrowth(4));
    assert.ok(scaled(1)>enemyConfig.ENEMY_CONFIGS.grunt.maxHp*2); assert.ok(scaled(1.35)>scaled(1));
  });
  test('spawn candidates stay in arena and far from player',()=>{
    let seed=42;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const p={x:480,y:282}; const a=playerConfig.ARENA;
    for(let i=0;i<100;i++) {const point=waves.findSpawnPoint(p,()=>false,20,rand);assert.ok(point);assert.ok(point.x>=a.left+20&&point.x<=a.right-20&&point.y>=a.top+20&&point.y<=a.bottom-20); assert.ok(Math.hypot(point.x-p.x,point.y-p.y)>=230);}
    assert.equal(waves.findSpawnPoint(p,()=>true,20,rand),null);
  });
  test('Boss has finite summons and telegraphed attacks',()=>{
    assert.ok(enemyConfig.BOSS_CONFIG.summonBudget>=enemyConfig.BOSS_CONFIG.maxSummonsAlive);
    assert.ok(enemyConfig.ENEMY_CONFIGS.boss.windupMs>=600);assert.equal('baseAttackIntervalMs' in enemyConfig.BOSS_CONFIG,false);
  });
  for(const id of ['hearty-meal','trail-armor','sharpened-tips','quick-draw','oak-heart','war-horn','wind-feather','vitality','sun-blessing','bark-guard','iron-bark'])test(`reward ${id} applies only once`,()=>{
    const reward=rewardConfig.REWARD_CONFIGS.find(r=>r.id===id); assert.ok(reward); assert.equal(upgrades.applyReward(reward),true);
    const saved=JSON.stringify(state.getRunState()); assert.equal(upgrades.applyReward(reward),false); assert.equal(JSON.stringify(state.getRunState()),saved);
  });
  test('four rounds always offer three unique unowned permanent cards',()=>{
    for(let round=0;round<4;round++) { const choices=rewards.rollRewards();assert.equal(choices.length,3);assert.equal(new Set(choices.map(c=>c.id)).size,3);
      for(const choice of choices) {assert.ok(!state.getRunState().takenRewardIds.includes(choice.id));assert.notEqual(choice.effect.kind,'gold');}
      upgrades.applyReward(choices[0]);
    }
  });
  test('max-health reward restores exactly the added maximum',()=>{
    state.damagePlayer(60); upgrades.applyReward(rewardConfig.REWARD_CONFIGS.find(r=>r.id==='oak-heart'));
    assert.equal(state.getRunState().playerMaxHp,150);assert.equal(state.getRunState().playerHp,90);
  });
  test('pickup probability supports no-drop and all three types',()=>{
    assert.equal(pickups.rollPickup(()=>0.999),null);
    const seen=new Set();for(let i=0;i<1000;i++){let n=0;const value=pickups.rollPickup(()=>n++===0?0:i/1000);if(value)seen.add(value);}
    assert.deepEqual([...seen].sort(),['haste','heal','shield']);
  });
  test('healing pickup remains when full and clamps recovery',()=>{
    assert.equal(pickups.applyPickup('heal'),false);state.damagePlayer(10);assert.equal(pickups.applyPickup('heal'),true);assert.equal(state.getRunState().playerHp,100);
  });
  test('shield pickup clamps and remains when full',()=>{
    assert.equal(pickups.applyPickup('shield'),true);assert.equal(state.getRunState().shield,30);pickups.applyPickup('shield');assert.equal(state.getRunState().shield,60);assert.equal(pickups.applyPickup('shield'),false);
  });
  test('haste refreshes instead of stacking, and dead players cannot loot',()=>{
    state.addFireRateBonus(1);pickups.applyPickup('haste');const rate=state.getEffectiveFireRate();state.tickPlayerTimers(1000);pickups.applyPickup('haste');
    assert.equal(state.getRunState().hasteRemainingMs,pickupConfig.PICKUP_CONFIG.hasteMs);assert.equal(state.getEffectiveFireRate(),rate);
    assert.equal(rate,(playerConfig.PLAYER_CONFIG.fireRate+1)*1.5);state.damagePlayer(999);for(const kind of ['heal','shield','haste'])assert.equal(pickups.applyPickup(kind),false);
  });
  test('map catalog and assets are complete and no initial hazard is active',()=>{
    assert.deepEqual(maps.MAP_IDS,['forest','volcano','polar']);
    for(const id of maps.MAP_IDS){const c=maps.MAP_CONFIGS[id];assert.equal(c.id,id);assert.ok(c.description&&c.tip);assert.ok(maps.mapAssets(id).some(asset=>asset.key===c.texture));const e=new environment.EnvironmentSystem(id);assert.equal(e.phase,'calm');assert.equal(e.affect({x:480,y:282},environment.createColdStatus(),16).damage,0);}
  });
  test('all polar arena points can reach warmth within exposure plus warning',()=>{
    const fires=maps.MAP_CONFIGS.polar.campfires;assert.ok(fires.length>=2);
    const a=playerConfig.ARENA;let farthest=0;
    for(let x=a.left+16;x<=a.right-16;x+=20)for(let y=a.top+16;y<=a.bottom-16;y+=20){farthest=Math.max(farthest,Math.min(...fires.map(f=>Math.max(0,Math.hypot(x-f.x,y-f.y)-f.radius))));}
    assert.ok(farthest/playerConfig.PLAYER_CONFIG.moveSpeed<1.5,`farthest safe-distance=${farthest}`);
  });
  test('polar warning and wind retain distant legal edge spawns',()=>{
    const a=playerConfig.ARENA;
    // 取样点跟着竞技场走：两角、中心与两个偏移位，避免界面带一改就变成过期坐标。
    const probes=[{x:a.left+16,y:a.top+16},{x:480,y:282},{x:a.right-16,y:a.bottom-16},{x:a.left+154,y:a.top+92},{x:480,y:a.bottom-96}];
    for(const phase of ['warning','active'])for(const type of ['grunt','runner','boss'])for(const p of probes){
      const e=new environment.EnvironmentSystem('polar');e.phase=phase;
      let seed=19,point=null;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      for(let attempt=0;attempt<10&&!point;attempt++)point=waves.findSpawnPoint(p,v=>e.isUnsafe(v),enemyConfig.ENEMY_CONFIGS[type].size/2,random);
      assert.ok(point,`${phase}/${type}/${JSON.stringify(p)} no safe edge spawn`);assert.equal(e.isUnsafe(point),false);
      assert.ok(Math.hypot(point.x-p.x,point.y-p.y)>=230);
    }
  });
  test('fire protects both actor statuses during active cold',()=>{
    const e=new environment.EnvironmentSystem('polar');e.phase='active';e.remainingMs=10000;
    const fire=maps.MAP_CONFIGS.polar.campfires[0];
    for(let i=0;i<2;i++){const cold=environment.createColdStatus();cold.exposureMs=1400;const effect=e.affect(fire,cold,1000);assert.equal(effect.warm,true);assert.equal(effect.frozen,false);assert.equal(cold.exposureMs,0);}
  });
  test('cold eventually freezes then thaws with a protection period',()=>{
    const e=new environment.EnvironmentSystem('polar');e.phase='active';e.remainingMs=20000;const cold=environment.createColdStatus();const point={x:30,y:134};
    let froze=false,thawed=false;
    for(let i=0;i<300;i++){const before=cold.frozenMs;const fx=e.affect(point,cold,10);if(fx.frozen)froze=true;if(before>0&&cold.frozenMs===0){thawed=true;assert.ok(cold.immunityMs>0);break;}}
    assert.equal(froze,true);assert.equal(thawed,true);
    const protectedMs=cold.immunityMs;e.affect(point,cold,protectedMs/2);assert.equal(cold.frozenMs,0);
  });
  test('swept collision selects entry, handles tangency and relative crossing',()=>{
    const hit=geometry.segmentCircleFraction;
    assert.equal(hit({x:0,y:0},{x:100,y:0},{x:50,y:0},10),0.4);
    assert.equal(hit({x:0,y:0},{x:100,y:0},{x:50,y:10},10),0.5);
    assert.equal(hit({x:0,y:0},{x:100,y:0},{x:50,y:11},10),null);
    assert.equal(hit({x:50,y:0},{x:50,y:0},{x:50,y:0},10),0);
    assert.equal(hit({x:0,y:0},{x:0,y:0},{x:50,y:0},10),null);
    assert.equal(hit({x:0,y:0},{x:-100,y:0},{x:50,y:0},10),null);
    assert.ok(hit({x:-50,y:50},{x:50,y:-50},{x:0,y:0},10)<0.5);
    assert.ok(hit({x:0,y:0},{x:100,y:0},{x:30,y:0},5)<hit({x:0,y:0},{x:100,y:0},{x:70,y:0},5));
  });
  test('pickup random thresholds use exact chance and weight boundaries',()=>{
    assert.equal(pickups.rollPickup(()=>0.25),null);
    for(const [roll,expected] of [[0,'heal'],[0.449999,'heal'],[0.45,'haste'],[0.749999,'haste'],[0.75,'shield'],[0.9999,'shield']]){
      let count=0;assert.equal(pickups.rollPickup(()=>count++===0?0.249999:roll),expected);
    }
  });
  test('pickup lifetime and field cap stay bounded', () => {
    assert.equal(pickupConfig.PICKUP_CONFIG.lifetimeMs, 15000);
    assert.equal(pickupConfig.PICKUP_CONFIG.maxAlive, 32);
    assert.equal(Number.isInteger(pickupConfig.PICKUP_CONFIG.maxAlive), true);
    assert.ok(pickupConfig.PICKUP_CONFIG.maxAlive > 0);
  });
  test('volcano warnings lock zones and never damage before activation',()=>{
    const e=new environment.EnvironmentSystem('volcano',()=>0.9), p={x:480,y:282};
    e.step(environment.ENVIRONMENT_CONFIG.volcano.calmMs,p);assert.equal(e.phase,'warning');
    const locked=JSON.stringify(e.zones);assert.ok(e.zones.length>=2&&e.zones.length<=3);
    e.step(100,{x:850,y:400});assert.equal(JSON.stringify(e.zones),locked);
    assert.equal(e.affect(p,environment.createColdStatus(),100).damage,0);
    e.step(e.remainingMs,p);e.step(1,p);
    const zone=e.zones[0];
    assert.equal(e.affect(zone,environment.createColdStatus(),1).damage,18);
    assert.equal(e.affect({x:zone.x+zone.radius,y:zone.y},environment.createColdStatus(),1).damage,18);
    assert.equal(e.affect({x:zone.x+zone.radius+0.01,y:zone.y},environment.createColdStatus(),1).damage,0);
    assert.equal(e.isUnsafe(zone),true);
    const area=e.zones.reduce((sum,z)=>sum+Math.PI*z.radius*z.radius,0),a=playerConfig.ARENA;
    assert.ok(area/((a.right-a.left)*(a.bottom-a.top))<0.15);
  });
  test('expired lava still damages from its active slice when a step ends calm', () => {
    const run=steps=>{
      state.resetRun('normal','volcano');
      const e=new environment.EnvironmentSystem('volcano',()=>0),p={x:480,y:282};
      e.step(6000,p);e.step(2600,p);e.remainingMs=5;
      for(const delta of steps){state.tickPlayerTimers(delta);e.step(delta,p);const fx=e.affect(p,environment.createColdStatus(),delta);if(fx.damage)combat.hurtPlayer(fx.damage);}
      return state.getRunState().playerHp;
    };
    assert.equal(run([16]),82);assert.equal(run([5,11]),82);
    state.resetRun('normal','volcano');state.setInvulnerability(600);
    const e=new environment.EnvironmentSystem('volcano',()=>0),p={x:480,y:282};
    e.step(6000,p);e.step(2600,p);e.remainingMs=5;e.step(16,p);
    const effect=e.affect(p,environment.createColdStatus(),16);
    assert.equal(effect.damage,18);assert.equal(combat.hurtPlayer(effect.damage),null);assert.equal(state.getRunState().playerHp,100);
  });
  test('thorns slow both actor statuses only inside active boundaries',()=>{
    const e=new environment.EnvironmentSystem('forest'),zone=e.zones[0];
    e.step(e.remainingMs,zone);assert.equal(e.affect(zone,environment.createColdStatus(),1).speedMult,1);
    e.step(e.remainingMs,zone);
    for(let i=0;i<2;i++)assert.equal(e.affect(zone,environment.createColdStatus(),16).speedMult,0.55);
    assert.equal(e.affect({x:zone.x+zone.radius,y:zone.y},environment.createColdStatus(),16).speedMult,0.55);
    assert.equal(e.affect({x:zone.x+zone.radius+0.01,y:zone.y},environment.createColdStatus(),16).speedMult,1);
  });
  test('forest slow weights active time across warning and calm boundaries', () => {
    const config = environment.ENVIRONMENT_CONFIG.forest;
    for (const [boundary, activeMs] of [[config.calmMs + config.warningMs - 5, 11], [config.calmMs + config.warningMs + config.activeMs - 5, 5]]) {
      const e = new environment.EnvironmentSystem('forest'), point = e.zones[0];
      e.step(boundary, point); assert.equal(e.remainingMs, 5); e.step(16, point);
      const effect = e.affect(point, environment.createColdStatus(), 0);
      assert.ok(Math.abs(effect.speedMult - (1 - (1 - config.speedMult) * activeMs / 16)) < 1e-10);
    }
  });
  test('volcano damage retains active slices when the step ends calm', () => {
    const config = environment.ENVIRONMENT_CONFIG.volcano;
    const e = new environment.EnvironmentSystem('volcano', () => 0), point = { x: 480, y: 282 };
    e.step(config.calmMs + config.warningMs, point);
    e.remainingMs = 5; e.step(16, point);
    assert.equal(e.phase, 'calm');
    assert.equal(e.affect(point, environment.createColdStatus(), 16).damage, config.damage);
  });
  test('cold and environment transitions are invariant to elapsed partition',()=>{
    const point={x:40,y:150};
    const run=steps=>{const e=new environment.EnvironmentSystem('polar'),cold=environment.createColdStatus();for(const delta of steps){e.step(delta,point);e.affect(point,cold,delta);}return {phase:e.phase,remaining:e.remainingMs,...cold};};
    assert.deepEqual(run([13750]),run(Array(550).fill(25)));
    assert.deepEqual(run([21000]),run(Array(840).fill(25)));
  });
  test('zero-delta movement queries never advance cold status',()=>{
    const e=new environment.EnvironmentSystem('polar');e.phase='active';e.remainingMs=8000;
    const fire=maps.MAP_CONFIGS.polar.campfires[0],outside={x:fire.x-fire.radius-0.1,y:fire.y};
    const cold={exposureMs:environment.ENVIRONMENT_CONFIG.polar.exposureMs-10,frozenMs:0,immunityMs:0};
    e.step(16,outside);const before={...cold};const effect=e.affect(outside,cold,0);
    assert.deepEqual(cold,before);assert.equal(effect.frozen,false);assert.equal(effect.warm,false);
    assert.equal(e.affect(fire,cold,16).warm,true);assert.equal(cold.exposureMs,0);assert.equal(cold.frozenMs,0);
  });
  test('warm boundary clears exposure and thaws without damage for both sides',()=>{
    const e=new environment.EnvironmentSystem('polar');e.phase='active';e.remainingMs=8000;
    const fire=maps.MAP_CONFIGS.polar.campfires[0],edge={x:fire.x+fire.radius,y:fire.y};
    for(let i=0;i<2;i++){const cold={exposureMs:1200,frozenMs:500,immunityMs:0};const fx=e.affect(edge,cold,16);assert.equal(fx.warm,true);assert.equal(fx.frozen,false);assert.equal(cold.exposureMs,0);assert.ok(cold.immunityMs>0);}
    assert.equal(e.affect({x:edge.x+0.01,y:edge.y},environment.createColdStatus(),16).warm,false);
  });
  test('environment reset clears warnings and active hazards',()=>{
    for(const id of maps.MAP_IDS){const e=new environment.EnvironmentSystem(id);for(let i=0;i<1800&&e.phase==='calm';i++)e.step(16,{x:480,y:282});assert.notEqual(e.phase,'calm');e.reset();assert.equal(e.phase,'calm');assert.equal(e.isUnsafe({x:480,y:282}),false);}
  });
  test('two characters differ in attack, projectile and trait',()=>{
    const [lulu,naidan]=characters.CHARACTERS;
    assert.deepEqual(characters.CHARACTERS.map(c=>c.id),['lulu','naidan']);
    assert.equal(lulu.attack,'orange'); assert.equal(naidan.attack,'bow');
    assert.notEqual(lulu.projectile,naidan.projectile); assert.notEqual(lulu.portrait,naidan.portrait);
    assert.deepEqual(lulu.basicDamageMultiplier,[1.5,2]); assert.equal(lulu.damageReduction,0);
    assert.deepEqual(naidan.basicDamageMultiplier,[1,1]); assert.equal(naidan.damageReduction,0.1);
    for(const c of characters.CHARACTERS){const [min,max]=c.basicDamageMultiplier;assert.ok(min<=max&&min>=1);assert.ok(c.traitDescription.length>0&&c.skillName.length>0);}
  });
  test('character selection persists across runs and rejects unknown ids',()=>{
    assert.equal(state.getSelectedCharacter().id,'lulu');
    state.selectCharacter('naidan'); assert.equal(state.getSelectedCharacter().id,'naidan');
    state.addKill(); state.resetRun('hard','polar');
    assert.equal(state.getSelectedCharacter().id,'naidan');
    assert.equal(state.getRunState().kills,0); assert.equal(state.getRunState().difficulty,'hard');
    state.selectCharacter('ghost'); assert.equal(state.getSelectedCharacter().id,'lulu');
    assert.equal(state.getSelectedCharacter().name,'水豚噜噜');
  });
  test('damage roll applies the character multiplier before crit',()=>{
    assert.deepEqual(combat.rollDamage(12,1.5,()=>0),{amount:36,crit:true});
    assert.deepEqual(combat.rollDamage(12,1.5,()=>0.99),{amount:18,crit:false});
    state.addAttackDamageBonus(4); assert.equal(combat.resolveDamage(12,2),32); assert.equal(combat.resolveDamage(12),16);
  });
  test('reduction applies after defense, floors at one and leaves shield order intact',()=>{
    state.addShield(10); state.addPlayerDefense(3);
    assert.equal(combat.hurtPlayer(20,0).amount,17);
    state.tickPlayerTimers(600);
    assert.deepEqual(combat.hurtPlayer(20,0.1),{amount:15,absorbed:0,hpDamage:15});
    state.tickPlayerTimers(600); state.addPlayerDefense(200);
    assert.equal(combat.hurtPlayer(4,0.5).amount,1);
  });
});
