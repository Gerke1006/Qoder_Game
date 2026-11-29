import { getRunState } from '../src/game/state/GameState.ts';
import { MAP_CONFIGS, MAP_IDS } from '../src/game/data/MapConfig.ts';
import { SceneKeys } from '../src/game/types/index.ts';
import { ARENA, PLAYER_CONFIG } from '../src/game/data/PlayerConfig.ts';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const keyEvent = (type, key) => window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
const tap = key => { keyEvent('keydown', key); keyEvent('keyup', key); };

export async function runRealtimePlay(mapId, difficulty = 'easy') {
  const game = window.game;
  if (!game?.loop.running || !MAP_IDS.includes(mapId)) throw new Error('Live development game and valid map required');
  if (!['easy', 'normal', 'hard'].includes(difficulty)) throw new Error(`Unknown difficulty ${difficulty}`);
  const loading = game.scene.keys[SceneKeys.RunLoading], originalInit = loading.init;
  const report = { mapId, difficulty, automatedKeyboard: true, accelerated: false, samples: [], screenshots: {}, pauses: 0, result: null };
  window.__realtimePlay = report;
  const held = new Set();
  const setKeys = keys => {
    for (const key of held) if (!keys.includes(key)) { keyEvent('keyup', key); held.delete(key); }
    for (const key of keys) if (!held.has(key)) { keyEvent('keydown', key); held.add(key); }
  };
  const capture = name => {
    game.events.once('postrender', () => { report.screenshots[name] = game.canvas.toDataURL('image/png'); });
  };
  const waitScene = async key => {
    const until = performance.now() + 30000;
    while (!game.scene.isActive(key) && performance.now() < until) await delay(50);
    if (!game.scene.isActive(key)) throw new Error(`Timed out entering ${key}`);
  };
  try {
    await waitScene(SceneKeys.MainMenu);
    tap('Enter'); await waitScene(SceneKeys.Difficulty); tap(String(['easy', 'normal', 'hard'].indexOf(difficulty) + 1));
    loading.init = function (data) {
      const random = Math.random;
      Math.random = () => (MAP_IDS.indexOf(mapId) + 0.5) / MAP_IDS.length;
      try { return originalInit.call(this, data); } finally { Math.random = random; loading.init = originalInit; }
    };
    tap('Enter'); await waitScene(SceneKeys.Battle);
    const started = performance.now(), deadline = started + 420000;
    let sampleAt = started, angle = 0, lastPhase = '', lastEnvironment = '', lastWave = -1;
    while (performance.now() < deadline && !game.scene.isActive(SceneKeys.Result)) {
      const battle = game.scene.keys[SceneKeys.Battle], s = getRunState();
      if (!battle.sys.isActive()) { await delay(50); continue; }
      if (battle.paused) { setKeys([]); report.pauses++; tap('Escape'); }
      if (s.phase !== lastPhase || s.currentWave !== lastWave) {
        setKeys([]); capture(`realtime-${mapId}-${s.currentWave + 1}-${s.phase}`);
        lastPhase = s.phase; lastWave = s.currentWave;
      }
      if (s.phase === 'reward') {
        const ranked = battle.offeredRewards.map((reward, index) => ({ index, score:
          reward.effect.kind === 'health' ? (s.playerHp / s.playerMaxHp < 0.5 ? 100 : 2) :
          reward.effect.kind === 'damage' ? reward.effect.value * 3 : reward.effect.kind === 'fireRate' ? reward.effect.value * 30 : 1
        })).sort((a, b) => b.score - a.score);
        tap(String(ranked[0].index + 1));
      } else if (s.phase === 'survival' || s.phase === 'boss' || s.phase === 'prepare') {
        const p = battle.player, env = battle.environment;
        if (env.phase !== lastEnvironment) {
          if (env.phase !== 'calm' && !report.screenshots[`realtime-${mapId}-${env.phase}`]) capture(`realtime-${mapId}-${env.phase}`);
          lastEnvironment = env.phase;
        }
        angle += 0.045;
        let goal = { x: 480 + Math.cos(angle) * 330, y: 291 + Math.sin(angle) * 106 };
        if (mapId === 'polar' && env.phase !== 'calm') {
          goal = [...MAP_CONFIGS.polar.campfires].sort((a, b) => Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
        }
        const candidates = [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]];
        const options = candidates.map(([dx,dy]) => {
          const length = Math.hypot(dx,dy) || 1;
          const point = { x:p.x+dx/length*PLAYER_CONFIG.moveSpeed*0.35, y:p.y+dy/length*PLAYER_CONFIG.moveSpeed*0.35 };
          let cost = Math.hypot(point.x-goal.x,point.y-goal.y);
          if (point.x<ARENA.left+20 || point.x>ARENA.right-20 || point.y<ARENA.top+20 || point.y>ARENA.bottom-20) cost+=10000;
          for (const enemy of battle.enemies) {
            if (!enemy.alive) continue;
            const distance=Math.hypot(point.x-enemy.x,point.y-enemy.y), safe=enemy.stats.attackRange+50;
            if (distance<safe) cost+=(safe-distance)*18;
          }
          if (mapId==='volcano' && env.phase!=='calm') for(const zone of env.zones) {
            const distance=Math.hypot(point.x-zone.x,point.y-zone.y);
            if(distance<zone.radius+20)cost+=(zone.radius+20-distance)*30;
          }
          if(mapId==='polar' && env.phase!=='calm' && Math.hypot(point.x-goal.x,point.y-goal.y)>goal.radius-15)cost+=200;
          if(mapId==='forest' && env.phase==='active') for(const zone of env.zones) {
            if(Math.hypot(point.x-zone.x,point.y-zone.y)<zone.radius)cost+=60;
          }
          return {dx,dy,cost};
        }).sort((a,b)=>a.cost-b.cost);
        const {dx,dy}=options[0];
        setKeys([...(dx<0?['a']:dx>0?['d']:[]),...(dy<0?['w']:dy>0?['s']:[])]);
        if(s.skillRemainingMs===0 && battle.enemies.some(e=>e.targetable&&Math.hypot(e.x-p.x,e.y-p.y)<280))tap(' ');
      } else setKeys([]);
      if(performance.now()>=sampleAt){
        sampleAt=performance.now()+1000;
        report.samples.push({wallMs:Math.round(performance.now()-started),combatMs:s.elapsedMs,phase:s.phase,wave:s.currentWave+1,hp:s.playerHp,maxHp:s.playerMaxHp,kills:s.kills,
          enemies:battle.enemies.filter(e=>e.alive).length,projectiles:battle.projectiles.length,pickups:battle.pickups.length,environment:battle.environment.phase,
          position:[Math.round(battle.player.x),Math.round(battle.player.y)],frozenMs:battle.player.cold.frozenMs});
      }
      await delay(100);
    }
    setKeys([]);
    if(!game.scene.isActive(SceneKeys.Result))throw new Error('Realtime play did not finish in seven minutes');
    report.wallMs=Math.round(performance.now()-started);
    report.result={...game.scene.keys[SceneKeys.Result].summary};
    capture(`realtime-${mapId}-result`);await delay(100);
    return report;
  } finally {setKeys([]);loading.init=originalInit;}
}
