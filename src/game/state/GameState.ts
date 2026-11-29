import type { Difficulty, MapId, RunState, RunSummary } from '../types';
import { TOTAL_WAVES } from '../data/WaveConfig';
import { DIFFICULTY_CONFIGS } from '../data/DifficultyConfig';
import { PLAYER_CONFIG } from '../data/PlayerConfig';
import { getCharacter, type CharacterConfig, type CharacterId } from '../data/CharacterConfig';

function initial(difficulty: Difficulty, mapId: MapId): RunState {
  const hp = DIFFICULTY_CONFIGS[difficulty].playerHp;
  return { phase: 'idle', difficulty, mapId, currentWave: -1, totalWaves: TOTAL_WAVES,
    playerHp: hp, playerMaxHp: hp, playerDefense: 0, shield: 0, shieldCap: PLAYER_CONFIG.shieldCap,
    roundRemainingMs: 0, skillRemainingMs: 0, hasteRemainingMs: 0, invulnerableMs: 0,
    gold: 0, kills: 0, elapsedMs: 0, attackDamageBonus: 0, fireRateBonus: 0, takenRewardIds: [] };
}
const runState = initial('normal', 'forest');
let selectedCharacter: CharacterId = 'lulu';

/** 出战角色：主菜单选择，战斗与 HUD 只读这里。 */
export function getSelectedCharacter(): CharacterConfig {
  return getCharacter(selectedCharacter);
}

export function selectCharacter(id: CharacterId): void {
  selectedCharacter = getCharacter(id).id;
}

export function getRunState(): RunState { return runState; }
export function resetRun(difficulty: Difficulty = runState.difficulty, mapId: MapId = runState.mapId): void {
  Object.assign(runState, initial(difficulty, mapId));
}
export function setDifficulty(value: Difficulty): void { runState.difficulty = value; }
export function setMapId(value: MapId): void { runState.mapId = value; }
export function setPhase(value: RunState['phase']): void { runState.phase = value; }
export function setCurrentWave(value: number): void { runState.currentWave = value; }
export function setRoundRemaining(value: number): void { runState.roundRemainingMs = Math.max(0, value); }
export function setSkillRemaining(value: number): void { runState.skillRemainingMs = Math.max(0, value); }
export function addGold(value: number): void { runState.gold = Math.max(0, runState.gold + value); }
export function addKill(): void { runState.kills++; }
export function addElapsed(value: number): void { runState.elapsedMs += value; }
export function healPlayer(value: number): void { runState.playerHp = Math.min(runState.playerMaxHp, runState.playerHp + value); }
export function addMaxHealth(value: number): void { runState.playerMaxHp += value; healPlayer(value); }
export function addPlayerDefense(value: number): void { runState.playerDefense += value; }
export function addShield(value: number): void { runState.shield = Math.min(runState.shieldCap, runState.shield + value); }
export function addAttackDamageBonus(value: number): void { runState.attackDamageBonus += value; }
export function addFireRateBonus(value: number): void { runState.fireRateBonus += value; }
export function setHaste(value: number): void { runState.hasteRemainingMs = value; }
export function setInvulnerability(value: number): void { runState.invulnerableMs = value; }
export function damagePlayer(amount: number): { absorbed: number; hpDamage: number } {
  const absorbed = Math.min(runState.shield, amount);
  const hpDamage = Math.min(runState.playerHp, Math.max(0, amount - absorbed));
  runState.shield -= absorbed;
  runState.playerHp -= hpDamage;
  return { absorbed, hpDamage };
}
export function tickPlayerTimers(delta: number): void {
  runState.invulnerableMs = Math.max(0, runState.invulnerableMs - delta);
  runState.hasteRemainingMs = Math.max(0, runState.hasteRemainingMs - delta);
  runState.skillRemainingMs = Math.max(0, runState.skillRemainingMs - delta);
}
export function clearTemporaryEffects(): void { runState.hasteRemainingMs = 0; runState.invulnerableMs = 0; }
export function getEffectiveFireRate(): number {
  return (PLAYER_CONFIG.fireRate + runState.fireRateBonus) * (runState.hasteRemainingMs > 0 ? 1.5 : 1);
}
export function recordReward(id: string): void { if (!runState.takenRewardIds.includes(id)) runState.takenRewardIds.push(id); }
export function getRunSummary(win: boolean): RunSummary {
  return { win, mapId: runState.mapId, difficulty: runState.difficulty, wave: runState.currentWave,
    totalWaves: runState.totalWaves, kills: runState.kills, gold: runState.gold, elapsedMs: runState.elapsedMs,
    takenRewardIds: [...runState.takenRewardIds] };
}
