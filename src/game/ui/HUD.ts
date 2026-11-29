import * as Phaser from 'phaser';
import { TitleKeys, UiKeys, type TitleKey, type RewardOption } from '../types';
import { getRunState, getEffectiveFireRate, getSelectedCharacter } from '../state/GameState';
import { PLAYER_CONFIG } from '../data/PlayerConfig';
import { MAP_CONFIGS } from '../data/MapConfig';
import { rewardIcon } from '../data/RewardConfig';
import { formatTime } from '../utils/BestRecord';
import { audio } from '../systems/AudioSystem';
import { createBar, type Bar } from './Bar';
import { createArtButton, createTopButton, type ArtButton } from './Button';
import { createArtHeading, createPlaque, creamStyle, Palette, prefersReducedMotion } from './Theme';

export interface HudCallbacks {
  onPause(): void;
  onMute(): void;
  onSkill(): void;
}

/** All permanent chrome stays outside arena [28, 932] × [96, 486]; the two bands are 94px and 54px tall. */
export class HUD {
  private readonly scene: Phaser.Scene;
  private readonly root: Phaser.GameObjects.Container;
  private readonly hpBar: Bar;
  private readonly shieldBar: Phaser.GameObjects.Graphics;
  private readonly hpText: Phaser.GameObjects.Text;
  private readonly shieldText: Phaser.GameObjects.Text;
  private readonly mapText: Phaser.GameObjects.Text;
  private readonly waveText: Phaser.GameObjects.Text;
  private readonly countdown: Phaser.GameObjects.Text;
  private readonly haste: Phaser.GameObjects.Text;
  private readonly stats: Phaser.GameObjects.Text;
  private readonly damageText: Phaser.GameObjects.Text;
  private readonly speedText: Phaser.GameObjects.Text;
  private readonly defenseText: Phaser.GameObjects.Text;
  private readonly hint: Phaser.GameObjects.Text;
  private readonly muteButton: ArtButton;
  private readonly skillButton: ArtButton;
  private readonly skillCount: Phaser.GameObjects.Text;
  private readonly bossRoot: Phaser.GameObjects.Container;
  private readonly bossBar: Bar;
  private readonly bossHpText: Phaser.GameObjects.Text;
  private banner: Phaser.GameObjects.Container | null = null;
  private upgradeToast: Phaser.GameObjects.Container | null = null;
  private bannerTimer: Phaser.Time.TimerEvent | null = null;
  private toastTimer: Phaser.Time.TimerEvent | null = null;
  private flashTimer: Phaser.Time.TimerEvent | null = null;
  private frozen = false;
  private destroyed = false;
  private cache = new Map<string, string>();
  private readonly characterName: string;

  constructor(scene: Phaser.Scene, callbacks: HudCallbacks) {
    const character = getSelectedCharacter();
    this.characterName = character.name;
    this.scene = scene;
    this.root = scene.add.container(0, 0).setDepth(50).setName('battle-hud');
    const chrome = scene.add.graphics();
    chrome.fillStyle(0x0b1916, 0.96).fillRect(0, 0, 960, 94).fillRect(0, 486, 960, 54);
    chrome.lineStyle(1, 0xd4b56a, 0.5).lineBetween(28, 94, 932, 94).lineBetween(28, 486, 932, 486);
    chrome.lineStyle(1, 0xb3c7a3, 0.18).lineBetween(324, 8, 324, 62).lineBetween(630, 8, 630, 62);
    this.root.add(chrome);

    const heart = scene.add.image(40, 22, UiKeys.IconHeart).setDisplaySize(26, 26);
    this.hpBar = createBar(scene, 176, 22, 200, 22);
    this.hpText = scene.add.text(176, 22, '', creamStyle(13, true)).setOrigin(0.5).setName('player-health');
    this.shieldBar = scene.add.graphics();
    this.shieldText = scene.add.text(72, 43, '', { ...creamStyle(11), color: '#b1e0fa' }).setOrigin(1, 0.5).setName('player-shield');
    this.root.add([heart, this.hpBar.container, this.hpText, this.shieldBar, this.shieldText]);

    this.mapText = scene.add.text(478, 14, '', { ...creamStyle(12), color: '#ddc791' }).setOrigin(0.5).setName('hud-map');
    this.waveText = scene.add.text(478, 34, '', creamStyle(15, true)).setOrigin(0.5).setName('hud-wave');
    this.countdown = scene.add.text(478, 64, '', creamStyle(26, true)).setOrigin(0.5).setName('round-countdown');
    this.root.add([this.mapText, this.waveText, this.countdown]);

    this.muteButton = createTopButton(scene, 700, 22, '', callbacks.onMute, 120);
    const pause = createTopButton(scene, 846, 22, '暂停 / ESC', callbacks.onPause, 128);
    this.haste = scene.add.text(28, 68, '', { ...creamStyle(12, true), color: '#b6ed93' }).setOrigin(0, 0.5).setName('haste-status');
    this.root.add([this.muteButton.container, pause.container, this.haste]);
    this.syncMuteLabel();

    this.bossBar = createBar(scene, 0, 10, 300, 16);
    this.bossHpText = scene.add.text(0, -9, '', creamStyle(11, true)).setOrigin(0.5);
    this.bossRoot = scene.add.container(790, 52, [this.bossBar.container, this.bossHpText]).setVisible(false).setName('boss-health');
    this.root.add(this.bossRoot);

    this.damageText = scene.add.text(61, 502, '', creamStyle(14, true)).setOrigin(0, 0.5);
    this.speedText = scene.add.text(190, 502, '', creamStyle(14, true)).setOrigin(0, 0.5);
    this.defenseText = scene.add.text(329, 502, '', creamStyle(14, true)).setOrigin(0, 0.5);
    for (const [x, key] of [[39, UiKeys.IconDamage], [168, UiKeys.IconSpeed], [307, UiKeys.IconDefense]] as const) {
      this.root.add(scene.add.image(x, 502, key).setDisplaySize(24, 24));
    }
    this.root.add([this.damageText, this.speedText, this.defenseText]);
    this.stats = scene.add.text(28, 526, '', { ...creamStyle(11), color: '#c5c6ab' }).setOrigin(0, 0.5);
    this.hint = scene.add.text(470, 526, `自动${character.attackLabel} · 空格${character.skillName}`, creamStyle(11)).setOrigin(0.5);
    this.root.add([this.stats, this.hint]);
    this.skillButton = createArtButton(scene, 846, 508, character.skillName, callbacks.onSkill, { width: 150, height: 40, fontSize: 16, name: 'skill-button' });
    this.skillCount = scene.add.text(846, 532, '', creamStyle(11, true)).setOrigin(0.5).setName('skill-cooldown');
    this.root.add([this.skillButton.container, this.skillCount]);
    this.refresh();
  }

  private setText(key: string, text: Phaser.GameObjects.Text, value: string): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    text.setText(value);
  }

  refresh(): void {
    if (this.destroyed) return;
    const s = getRunState();
    this.hpBar.setRatio(s.playerMaxHp > 0 ? s.playerHp / s.playerMaxHp : 0);
    this.setText('hp', this.hpText, `生命 ${Math.ceil(s.playerHp)} / ${s.playerMaxHp}`);
    this.shieldBar.clear().fillStyle(0x2b434e).fillRoundedRect(76, 40, 200, 6, 3);
    const shieldRatio = s.shieldCap > 0 ? Phaser.Math.Clamp(s.shield / s.shieldCap, 0, 1) : 0;
    if (shieldRatio > 0) this.shieldBar.fillStyle(0x98d7f5).fillRoundedRect(76, 40, 200 * shieldRatio, 6, 3);
    this.setText('shield', this.shieldText, `护盾 ${Math.ceil(s.shield)} / ${s.shieldCap}`);
    this.setText('map', this.mapText, MAP_CONFIGS[s.mapId].name);
    const boss = s.phase === 'boss' || s.phase === 'boss-intro';
    const wave = boss ? '首领决战' : `第 ${Math.max(1, s.currentWave + 1)} / ${s.totalWaves} 回合`;
    this.setText('wave', this.waveText, wave);
    const seconds = Math.ceil(s.roundRemainingMs / 1000);
    this.setText('countdown', this.countdown, boss ? (s.phase === 'boss-intro' ? '首领来袭' : '击败最终首领')
      : s.phase === 'prepare' ? '准备出发' : s.phase === 'reward' ? '回合完成' : `${seconds} 秒`);
    this.countdown.setFontSize(boss ? 20 : s.phase === 'survival' ? 26 : 20);
    this.countdown.setColor(!boss && s.phase === 'survival' && seconds <= 10 ? '#ffd187' : Palette.cream);
    this.setText('haste', this.haste, s.hasteRemainingMs > 0 ? `急速 ×1.5 · ${(s.hasteRemainingMs / 1000).toFixed(1)} 秒` : '移动即战斗 · 留意环境预警');
    this.setText('damage', this.damageText, `攻击 ${PLAYER_CONFIG.baseDamage + s.attackDamageBonus}`);
    this.setText('speed', this.speedText, `${getEffectiveFireRate().toFixed(1)} 发/秒`);
    this.setText('defense', this.defenseText, `防御 ${s.playerDefense}`);
    this.setText('stats', this.stats, `${this.characterName}   ·   金币 ${s.gold}   ·   击杀 ${s.kills}   ·   生存 ${formatTime(s.elapsedMs)}`);
    this.setSkillCooldown(s.skillRemainingMs);
  }

  setSkillCooldown(ms: number): void {
    if (this.destroyed) return;
    this.skillButton.setDisabled(ms > 0 || this.frozen);
    this.setText('skill', this.skillCount, this.frozen ? '冻结中 · 暂不可施放' : ms > 0 ? `冷却 ${Math.ceil(ms / 1000)} 秒` : '空格 · 已就绪');
  }

  setBossHealth(hp: number, maxHp: number): void {
    if (this.destroyed) return;
    this.bossRoot.setVisible(hp > 0 && maxHp > 0);
    this.bossBar.setRatio(maxHp > 0 ? hp / maxHp : 0);
    this.bossHpText.setText(`最终首领  ${Math.max(0, Math.ceil(hp))} / ${maxHp}`);
  }

  setEnvironment(frozen: boolean): void {
    if (this.destroyed) return;
    this.frozen = frozen;
    this.setSkillCooldown(getRunState().skillRemainingMs);
  }

  showUpgrade(reward: RewardOption): void {
    if (this.destroyed) return;
    this.toastTimer?.remove(false);
    this.removePresentation(this.upgradeToast);
    this.hint.setVisible(false);
    const toast = this.scene.add.container(500, 512).setName('upgrade-toast');
    toast.add([
      createPlaque(this.scene, 0, 0, 300, 44),
      this.scene.add.image(-120, 0, rewardIcon(reward.effect)).setDisplaySize(28, 28),
      createArtHeading(this.scene, 0, -11, TitleKeys.Upgrade, 100, 24),
      this.scene.add.text(12, 12, `${reward.title} · 已生效`, creamStyle(12, true)).setOrigin(0.5)
    ]);
    this.root.add(toast);
    this.upgradeToast = toast;
    if (!prefersReducedMotion()) {
      toast.setAlpha(0);
      this.scene.tweens.add({ targets: toast, alpha: 1, duration: 130 });
    }
    this.toastTimer = this.scene.time.delayedCall(1800, () => {
      this.toastTimer = null;
      this.removePresentation(toast);
      this.upgradeToast = null;
      this.hint.setVisible(true);
    });
    this.refresh();
  }

  /** Preparation/entry banners stay in the top strip, never over a hazard or the player. */
  showBanner(title: string, subtitle = '', artKey?: TitleKey): void {
    if (this.destroyed) return;
    this.bannerTimer?.remove(false);
    this.removePresentation(this.banner);
    const banner = this.scene.add.container(478, 48).setName('battle-banner').setData('title', title);
    banner.add(createPlaque(this.scene, 0, 0, 460, 40));
    banner.add(artKey
      ? createArtHeading(this.scene, subtitle ? -119 : 0, 0, artKey, subtitle ? 186 : 340, 30)
      : this.scene.add.text(subtitle ? -119 : 0, 0, title, creamStyle(17, true)).setOrigin(0.5));
    if (subtitle) banner.add(this.scene.add.text(96, 0, subtitle, { ...creamStyle(11), align: 'center', wordWrap: { width: 226, useAdvancedWrap: true } }).setOrigin(0.5));
    // 顶部带里横幅与回合读数共用中栏，出现时让位，避免两层文字叠在一起。
    for (const item of [this.mapText, this.waveText, this.countdown]) item.setVisible(false);
    this.banner = banner;
    this.root.add(banner);
    this.bannerTimer = this.scene.time.delayedCall(1400, () => {
      this.bannerTimer = null;
      this.removePresentation(banner);
      this.banner = null;
      for (const item of [this.mapText, this.waveText, this.countdown]) item.setVisible(true);
    });
  }

  flashPlayer(): void {
    if (this.destroyed) return;
    this.flashTimer?.remove(false);
    this.hpText.setColor(Palette.danger);
    this.flashTimer = this.scene.time.delayedCall(300, () => {
      this.flashTimer = null;
      this.hpText.setColor(Palette.cream);
    });
  }

  syncMuteLabel(): void { this.muteButton.setLabel(audio.isMuted() ? '声音：关' : '声音：开'); }

  private removePresentation(object: Phaser.GameObjects.Container | null): void {
    if (!object) return;
    this.scene.tweens.killTweensOf(object);
    object.destroy();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.bannerTimer?.remove(false);
    this.toastTimer?.remove(false);
    this.flashTimer?.remove(false);
    this.removePresentation(this.banner);
    this.removePresentation(this.upgradeToast);
    this.root.destroy();
    this.cache.clear();
  }
}
