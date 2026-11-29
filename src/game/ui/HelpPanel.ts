import * as Phaser from 'phaser';
import { DESIGN_SIZE, TitleKeys } from '../types';
import { getSelectedCharacter } from '../state/GameState';
import { createArtButton } from './Button';
import { createArtHeading, createPanel, inkStyle, Palette } from './Theme';

/** The single source of gameplay help, shared by entry/pause surfaces. */
export class HelpPanel {
  private root: Phaser.GameObjects.Container | null = null;
  private keys: ((event: KeyboardEvent) => void) | null = null;

  constructor(private readonly scene: Phaser.Scene) {}
  get visible(): boolean { return this.root !== null; }

  show(): void {
    if (this.root) return;
    const cx = DESIGN_SIZE.width / 2;
    const scrim = this.scene.add.rectangle(cx, 270, 960, 540, 0x08120c, 0.8).setInteractive();
    const block = (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData): void => event.stopPropagation();
    scrim.on(Phaser.Input.Events.POINTER_DOWN, block).on(Phaser.Input.Events.POINTER_UP, block);
    const panel = createPanel(this.scene, cx, 270, 780, 498);
    const title = createArtHeading(this.scene, cx, 87, TitleKeys.Help, 276, 66);
    const body = this.scene.add.text(cx, 140, [
      'WASD / 方向键移动；自动瞄准并射击范围内最近的敌人。',
      `空格 / 技能按钮释放环形${getSelectedCharacter().skillName}；冻结时无法移动、攻击或施放技能。`,
      '每回合撑满倒计时即可晋级，无需清场；敌方生命逐回合提升，前四回合后可选永久强化。',
      '完成第五回合生存后，还必须击败最终 Boss 才能获胜。',
      '防御减伤后先扣护盾，再扣生命；生命耗尽立即失败。',
      '林地绕开生长的荆棘；火山避开预警圈；极地靠近火堆避寒。',
      '靠近掉落自动拾取：回血、短时急速、护盾；满血/满盾不浪费补给。',
      '强化按 1 / 2 / 3 选择；ESC 或空白跳过。ESC 暂停，休息不会计时。'
    ].map((line) => `· ${line}`).join('\n'), {
      ...inkStyle(15), lineSpacing: 13, wordWrap: { width: 650, useAdvancedWrap: true }
    }).setOrigin(0.5, 0);
    const hint = this.scene.add.text(cx, 411, '每局随机一张地图，五回合与首领决战使用同一地貌。', { ...inkStyle(13), color: Palette.inkSoft }).setOrigin(0.5);
    const close = createArtButton(this.scene, cx, 455, '明白了', () => this.hide(), { width: 196, height: 44, name: 'close-help' });
    this.root = this.scene.add.container(0, 0, [scrim, panel, title, body, hint, close.container]).setDepth(110).setName('help-panel');
    this.keys = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat && event.key === 'Escape') this.hide();
    };
    window.addEventListener('keydown', this.keys, true);
  }

  hide(): void {
    if (this.keys) window.removeEventListener('keydown', this.keys, true);
    this.keys = null;
    this.root?.destroy();
    this.root = null;
  }
  destroy(): void { this.hide(); }
}
