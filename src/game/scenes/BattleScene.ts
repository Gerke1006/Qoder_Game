import * as Phaser from 'phaser';
import { AssetKeys, SceneKeys, TitleKeys, type EnemyType, type RewardOption, type Vec2, type PickupKind } from '../types';
import { getEnemyStats, BOSS_CONFIG } from '../data/EnemyConfig';
import { PLAYER_CONFIG, ARENA } from '../data/PlayerConfig';
import { WAVE_CONFIGS, waveHpGrowth } from '../data/WaveConfig';
import { DIFFICULTY_CONFIGS } from '../data/DifficultyConfig';
import { PICKUP_CONFIG } from '../data/PickupConfig';
import {
  addElapsed, addGold, addKill, clearTemporaryEffects, getEffectiveFireRate, getRunState,
  getRunSummary, setCurrentWave, setPhase, setRoundRemaining, setSkillRemaining, tickPlayerTimers
} from '../state/GameState';
import { applyDamage, hurtPlayer, nearestTarget } from '../systems/CombatSystem';
import { chooseEnemy, findSpawnPoint, getBreakMs, isLastWave } from '../systems/WaveSystem';
import { EnvironmentSystem, createColdStatus } from '../systems/EnvironmentSystem';
import { rollPickup } from '../systems/PickupSystem';
import { rollRewards } from '../systems/RewardSystem';
import { applyReward } from '../systems/UpgradeSystem';
import { audio } from '../systems/AudioSystem';
import { Player } from '../entities/Player';
import { Enemy } from '../entities/Enemy';
import { Boss } from '../entities/Boss';
import { Projectile } from '../entities/Projectile';
import { Pickup } from '../entities/Pickup';
import { HUD } from '../ui/HUD';
import { RewardPanel } from '../ui/RewardPanel';
import { PausePanel } from '../ui/PausePanel';
import { MapRenderer } from '../ui/MapRenderer';
import { spawnPlayerHitFloat, spawnDamageFloat, spawnGoldFloat } from '../ui/FloatingText';
import { creamStyle, prefersReducedMotion } from '../ui/Theme';

const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);

export class BattleScene extends Phaser.Scene {
  private hud!: HUD;
  private rewardPanel!: RewardPanel;
  private pausePanel!: PausePanel;
  private player!: Player;
  private environment!: EnvironmentSystem;
  private mapRenderer!: MapRenderer;
  private breakText!: Phaser.GameObjects.Text;
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private pickups: Pickup[] = [];
  private keys = new Set<string>();
  private spawnClock = 0;
  private prepareRemaining = 0;
  private fireClock = 0;
  private skillRequested = false;
  private paused = false;
  private simulationTime = 0;
  private offeredRewards: RewardOption[] = [];

  constructor() { super(SceneKeys.Battle); }

  create(): void {
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.keys.clear();
    this.spawnClock = 0;
    this.fireClock = 0;
    this.skillRequested = false;
    this.paused = false;
    this.simulationTime = 0;
    this.offeredRewards = [];
    this.prepareRemaining = 2600;
    setCurrentWave(0);
    setPhase('prepare');
    audio.setPaused(false);
    audio.setMood('battle');
    this.environment = new EnvironmentSystem(getRunState().mapId);
    this.mapRenderer = new MapRenderer(this, getRunState().mapId);
    this.player = new Player(this, PLAYER_CONFIG.x, PLAYER_CONFIG.y);
    this.breakText = this.add.text(722, 108, '', creamStyle(13, true)).setOrigin(0.5).setDepth(51);
    this.hud = new HUD(this, { onPause: () => this.togglePause(), onMute: () => this.toggleMute(), onSkill: () => this.requestSkill() });
    this.rewardPanel = new RewardPanel(this);
    this.pausePanel = new PausePanel(this);
    this.input.setDefaultCursor('default');
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanUp, this);
    this.refreshPresentation();
  }

  update(_time: number, delta: number): void {
    if (this.paused || ['reward', 'finished'].includes(getRunState().phase)) return;
    if (delta > 250) { this.setPaused(true); return; }
    let remaining = delta;
    while (remaining > 0.001 && !this.paused) {
      const s = getRunState();
      if (s.phase === 'reward' || s.phase === 'finished') break;
      const deadline = s.phase === 'survival' ? s.roundRemainingMs
        : s.phase === 'prepare' || s.phase === 'boss-intro' ? this.prepareRemaining : Infinity;
      const step = Math.min(1000 / 60, remaining, Math.max(0.001, deadline));
      this.simulationTime += step;
      this.simulate(step);
      remaining -= step;
    }
    this.refreshPresentation();
  }

  private simulate(step: number): void {
    const s = getRunState();
    const movement = this.getMovement();
    if (s.phase === 'prepare' || s.phase === 'boss-intro') {
      this.player.stepMovement(movement.x, movement.y, step, 1, false, this.simulationTime);
      this.prepareRemaining = Math.max(0, this.prepareRemaining - step);
      if (this.prepareRemaining <= 0) {
        if (s.phase === 'prepare') this.beginWave();
        else this.beginBoss();
      }
      return;
    }
    if (s.phase !== 'survival' && s.phase !== 'boss') return;
    addElapsed(step);
    tickPlayerTimers(step);
    const previousEnvironmentPhase = this.environment.phase;
    this.environment.step(step, this.player);
    if (this.environment.phase === 'warning' && previousEnvironmentPhase !== 'warning') audio.play('warning');
    const movementEffect = this.environment.affect(this.player, this.player.cold, 0);
    this.player.stepMovement(movement.x, movement.y, step, movementEffect.speedMult, movementEffect.frozen, this.simulationTime);
    const effect = this.environment.affect(this.player, this.player.cold, step);
    if (effect.damage > 0) this.hitPlayer(effect.damage);
    if (s.playerHp <= 0) return;

    for (const enemy of [...this.enemies]) {
      if (!enemy.alive) continue;
      const status = this.environment.affect(enemy, enemy.cold, step);
      const damage = enemy.step(step, this.simulationTime, this.player, status.speedMult, status.frozen);
      if (damage > 0) this.hitPlayer(damage);
      if (s.playerHp <= 0) return;
    }
    this.enemies = this.enemies.filter(enemy => enemy.active);
    this.stepProjectiles(step);
    if (getRunState().phase === 'finished') return;

    for (const pickup of this.pickups) {
      pickup.step(step);
      if (pickup.active && pickup.tryCollect(this.player)) this.showPickup(pickup.kind);
    }
    this.pickups = this.pickups.filter(pickup => pickup.active);

    this.fireClock = Math.max(0, this.fireClock - step);
    if (!effect.frozen) {
      if (this.skillRequested) this.castSkill();
      const target = nearestTarget(this.player, this.enemies, PLAYER_CONFIG.attackRange);
      if (target) {
        this.player.aimAt(target.x, target.y);
        if (this.fireClock <= 0 && !this.player.isAttacking) {
          this.fireClock = 1000 / getEffectiveFireRate();
          this.shoot(target);
        }
      }
    }
    this.skillRequested = false;
    // 攻击骨架在出手帧才交还给场景生成弹体；冻结与暂停期间动画一起停住，不会漏发弹体。
    if (!effect.frozen) this.player.stepAttack(step);

    if (s.phase === 'survival') {
      setRoundRemaining(s.roundRemainingMs - step);
      if (s.roundRemainingMs <= 0) { this.endSurvival(); return; }
      const config = WAVE_CONFIGS[s.currentWave];
      this.spawnClock += step;
      if (this.spawnClock >= config.spawnIntervalMs) {
        this.spawnClock %= config.spawnIntervalMs;
        if (this.enemies.filter(enemy => enemy.alive).length < config.maxAlive) this.spawnEnemy(chooseEnemy(s.currentWave));
      }
    }
  }

  private beginWave(): void {
    const s = getRunState();
    setPhase('survival');
    setRoundRemaining(WAVE_CONFIGS[s.currentWave].durationMs);
    this.spawnClock = WAVE_CONFIGS[s.currentWave].spawnIntervalMs;
    this.environment.reset();
    audio.setMood('battle');
    audio.play('wave');
    this.hud.showBanner(`第 ${s.currentWave + 1} / 5 回合`, '移动避险 · 自动攻击 · 坚持到倒计时结束');
  }

  private spawnEnemy(type: EnemyType, at?: Vec2): Enemy | null {
    const base = getEnemyStats(type);
    const point = at ?? findSpawnPoint(this.player, p => this.environment.isUnsafe(p), base.size / 2);
    if (!point) return null;
    const profile = DIFFICULTY_CONFIGS[getRunState().difficulty];
    // 回合越深越耐打，否则高倍率角色可以让站桩自动攻击清空整局，后期回合失去压力。
    const stats = { ...base, maxHp: Math.round(base.maxHp * profile.enemyHpMult * waveHpGrowth(getRunState().currentWave)) };
    const enemy = type === 'boss'
      ? new Boss(this, stats, point.x, point.y, profile.enemySpeedMult)
      : new Enemy(this, stats, point.x, point.y, profile.enemySpeedMult);
    if (enemy instanceof Boss) {
      enemy.onSummon = () => {
        if (getRunState().phase !== 'boss' || this.enemies.filter(e => e.alive && !(e instanceof Boss)).length >= BOSS_CONFIG.maxSummonsAlive) return false;
        return this.spawnEnemy('grunt') !== null;
      };
    }
    this.enemies.push(enemy);
    return enemy;
  }

  private beginBoss(): void {
    const boss = this.spawnEnemy('boss');
    if (!boss) { this.prepareRemaining = 300; return; }
    setPhase('boss');
    this.environment.reset();
    audio.setMood('boss');
    this.hud.showBanner('', '击败小鸟王，即可完成本次冒险', TitleKeys.Boss);
    if (!prefersReducedMotion()) this.cameras.main.shake(160, 0.003);
  }

  private hitPlayer(baseDamage: number): void {
    const damage = hurtPlayer(baseDamage, this.player.character.damageReduction);
    if (!damage) return;
    spawnPlayerHitFloat(this, this.player.x, this.player.y - 30, damage.hpDamage || damage.absorbed);
    this.hud.flashPlayer();
    audio.play('hurt');
    if (!prefersReducedMotion()) this.cameras.main.shake(100, 0.002);
    if (getRunState().playerHp <= 0) this.finish(false);
  }

  private stepProjectiles(step: number): void {
    for (const projectile of this.projectiles) {
      projectile.step(step);
      let target: Enemy | null = null;
      let firstHit = Infinity;
      for (const enemy of this.enemies) {
        if (!enemy.targetable) continue;
        const fraction = projectile.hitFraction(enemy, enemy.stats.size * 0.45 + 6);
        if (fraction !== null && fraction < firstHit) { target = enemy; firstHit = fraction; }
      }
      if (target) {
        const damage = applyDamage(target, projectile.damage, projectile.damageMultiplier);
        spawnDamageFloat(this, target.x, target.y - target.stats.size * 0.55, damage.amount, damage.crit);
        this.hitSpark(projectile.previousX + (projectile.x - projectile.previousX) * firstHit,
          projectile.previousY + (projectile.y - projectile.previousY) * firstHit, damage.crit);
        audio.play(damage.crit ? 'crit' : 'hit');
        projectile.destroy();
        if (!target.alive) this.onKill(target);
        if (getRunState().phase === 'finished') return;
      } else if (projectile.outOfBounds) projectile.destroy();
    }
    this.projectiles = this.projectiles.filter(projectile => projectile.active);
  }

  private onKill(enemy: Enemy): void {
    addKill();
    addGold(enemy.goldReward);
    spawnGoldFloat(this, enemy.x, enemy.y - 24, enemy.goldReward);
    audio.play('kill');
    if (enemy instanceof Boss) { this.finish(true); return; }
    if (this.pickups.filter(pickup => pickup.active).length >= PICKUP_CONFIG.maxAlive) return;
    const kind = rollPickup();
    if (kind) this.pickups.push(new Pickup(this,
      Phaser.Math.Clamp(enemy.x, ARENA.left + 18, ARENA.right - 18),
      Phaser.Math.Clamp(enemy.y, ARENA.top + 18, ARENA.bottom - 18), kind));
  }

  /** 普攻由角色骨架在出手帧回调，弹体从手部位置生成并携带角色伤害倍率。 */
  private shoot(target: Enemy): void {
    const interval = 1000 / getEffectiveFireRate();
    this.player.attackAt(target.x, target.y, (hand) => {
      const angle = Phaser.Math.Angle.Between(hand.x, hand.y, target.x, target.y);
      const projectile = new Projectile(this, hand.x, hand.y, PLAYER_CONFIG.baseDamage, this.player.character.projectile);
      const [minMultiplier, maxMultiplier] = this.player.character.basicDamageMultiplier;
      projectile.damageMultiplier = Phaser.Math.FloatBetween(minMultiplier, maxMultiplier);
      projectile.target = target;
      projectile.launch(angle, PLAYER_CONFIG.projectileSpeed, PLAYER_CONFIG.homingTurnRate);
      this.projectiles.push(projectile);
      this.player.recoil();
      audio.play('shoot');
    }, Math.min(340, interval * 0.9));
  }

  private requestSkill(): void {
    if (!this.paused && ['survival', 'boss'].includes(getRunState().phase)) this.skillRequested = true;
  }

  private castSkill(): void {
    const s = getRunState();
    if (this.paused || !['survival', 'boss'].includes(s.phase) || s.skillRemainingMs > 0 || this.player.cold.frozenMs > 0) return;
    setSkillRemaining(PLAYER_CONFIG.skillCooldownMs);
    const aim = nearestTarget(this.player, this.enemies, PLAYER_CONFIG.attackRange) ?? { x: this.player.x + 120, y: this.player.y };
    this.player.attackAt(aim.x, aim.y, (hand) => {
      for (let i = 0; i < PLAYER_CONFIG.skillArrows; i++) {
        const angle = i * Math.PI * 2 / PLAYER_CONFIG.skillArrows;
        const projectile = new Projectile(this, hand.x, hand.y, PLAYER_CONFIG.skillDamage, this.player.character.projectile);
        projectile.launch(angle, PLAYER_CONFIG.projectileSpeed);
        this.projectiles.push(projectile);
      }
      this.player.recoil();
      this.hitSpark(this.player.x, this.player.y, true);
      audio.play('skill');
    }, 420);
  }

  private endSurvival(): void {
    this.clearField();
    if (isLastWave(getRunState().currentWave)) {
      setPhase('boss-intro');
      this.prepareRemaining = BOSS_CONFIG.introMs;
      this.hud.showBanner('', '最后的试炼即将开始', TitleKeys.Boss);
      return;
    }
    setPhase('reward');
    this.clearInput();
    audio.setMood('reward');
    this.offeredRewards = rollRewards();
    this.rewardPanel.show(this.offeredRewards, reward => this.pickReward(reward), () => this.pickReward());
  }

  private pickReward(reward?: RewardOption): void {
    if (getRunState().phase !== 'reward') return;
    if (reward && !this.offeredRewards.some(option => option.id === reward.id)) return;
    const applied = reward ? applyReward(reward) : false;
    this.rewardPanel.hide();
    this.offeredRewards = [];
    this.clearInput();
    this.prepareRemaining = getBreakMs(getRunState().currentWave);
    setCurrentWave(getRunState().currentWave + 1);
    setPhase('prepare');
    audio.setMood('battle');
    if (reward && applied) { audio.play('reward'); this.hud.showUpgrade(reward); }
    this.hud.refresh();
  }

  private clearField(): void {
    this.player.cancelAttack();
    for (const entity of [...this.enemies, ...this.projectiles, ...this.pickups]) if (entity.active) entity.destroy();
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.environment.reset();
    Object.assign(this.player.cold, createColdStatus());
    clearTemporaryEffects();
    this.fireClock = 0;
    this.skillRequested = false;
  }

  private finish(win: boolean): void {
    if (getRunState().phase === 'finished') return;
    setPhase('finished');
    this.clearInput();
    const summary = getRunSummary(win);
    this.clearField();
    audio.setPaused(false);
    audio.setMood(win ? 'victory' : 'defeat');
    audio.play(win ? 'win' : 'lose');
    this.hud.showBanner('', win ? '五轮生存与首领试炼已完成' : '本次冒险结束', win ? TitleKeys.Victory : TitleKeys.Defeat);
    this.refreshPresentation();
    this.time.delayedCall(1400, () => this.scene.start(SceneKeys.Result, summary));
  }

  private refreshPresentation(): void {
    const s = getRunState();
    this.mapRenderer.update(this.environment);
    this.player.updateAppearance(this.simulationTime, s.shield, s.invulnerableMs > 0, this.player.cold.frozenMs > 0);
    this.breakText.setText(s.phase === 'prepare' ? `准备 ${Math.ceil(this.prepareRemaining / 1000)} 秒 · 可移动熟悉地形` : '');
    this.hud.setSkillCooldown(s.skillRemainingMs);
    const boss = this.enemies.find(enemy => enemy instanceof Boss && enemy.alive);
    this.hud.setBossHealth(boss?.hp ?? 0, boss?.maxHp ?? 1);
    const status = this.environment.affect(this.player, { ...this.player.cold }, 0);
    this.hud.setEnvironment(status.frozen);
    this.hud.refresh();
  }

  private getMovement(): Vec2 {
    return { x: Number(this.keys.has('d') || this.keys.has('arrowright')) - Number(this.keys.has('a') || this.keys.has('arrowleft')),
      y: Number(this.keys.has('s') || this.keys.has('arrowdown')) - Number(this.keys.has('w') || this.keys.has('arrowup')) };
  }
  private clearInput(): void { this.keys.clear(); this.skillRequested = false; }
  private onKeyDown = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if (MOVE_KEYS.has(key) || key === ' ' || key === 'escape') event.preventDefault();
    if (event.repeat) return;
    if (key === 'escape') { this.togglePause(); return; }
    if (this.paused || ['reward', 'finished'].includes(getRunState().phase)) return;
    if (MOVE_KEYS.has(key)) this.keys.add(key);
    if (key === ' ') this.requestSkill();
  };
  private onKeyUp = (event: KeyboardEvent): void => { this.keys.delete(event.key.toLowerCase()); };
  private onBlur = (): void => { this.clearInput(); this.setPaused(true); };
  private onVisibility = (): void => { if (document.hidden) this.onBlur(); };

  private togglePause(): void {
    if (getRunState().phase === 'reward') { this.rewardPanel.dismiss(); return; }
    this.setPaused(!this.paused);
  }
  private setPaused(paused: boolean): void {
    if (['finished', 'reward'].includes(getRunState().phase) || paused === this.paused) return;
    this.paused = paused;
    this.clearInput();
    audio.setPaused(paused);
    if (!paused) { this.pausePanel.hide(); return; }
    this.pausePanel.show({ onResume: () => this.setPaused(false),
      onRestart: () => this.scene.start(SceneKeys.RunLoading, { difficulty: getRunState().difficulty }),
      onMenu: () => { setPhase('idle'); this.scene.start(SceneKeys.MainMenu); }, onMute: () => this.toggleMute() });
  }
  private toggleMute(): void { audio.toggleMuted(); this.hud.syncMuteLabel(); this.pausePanel.syncMute(); }

  private showPickup(kind: PickupKind): void {
    const text = this.add.text(this.player.x, this.player.y - 40,
      { heal: '生命恢复', haste: '急速 8 秒', shield: '护盾增强' }[kind] ?? '', creamStyle(15, true)).setOrigin(0.5).setDepth(45);
    audio.play(kind);
    if (prefersReducedMotion()) this.time.delayedCall(850, () => text.destroy());
    else this.tweens.add({ targets: text, y: text.y - 24, alpha: 0, duration: 850, onComplete: () => text.destroy() });
  }
  private hitSpark(x: number, y: number, crit: boolean): void {
    if (prefersReducedMotion()) return;
    const burst = this.add.particles(x, y, AssetKeys.Spark, { speed: { min: 30, max: crit ? 140 : 80 }, lifespan: 260,
      scale: { start: crit ? 0.6 : 0.4, end: 0 }, tint: crit ? 0xf0b429 : 0xf6e7c8, emitting: false }).setDepth(27);
    burst.explode(crit ? 10 : 5);
    this.time.delayedCall(320, () => burst.destroy());
  }
  private cleanUp(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.clearInput();
    this.clearField();
    this.mapRenderer.destroy();
    this.hud.destroy();
    this.rewardPanel.destroy();
    this.pausePanel.destroy();
    audio.setPaused(false);
  }
}
