import {
  BUILDING_DEFS,
  BuildingType,
  TRAINABLE_UNIT_TYPES,
  UNIT_DEFS,
  WAR_TECH_DEFS,
  declareWar,
  enqueueUnitTraining,
  ensureRivalCity,
  ensureWarfareState,
  isFortificationBuilding,
  isUnderConstruction,
  isWarfareEnabled,
  issueUnitsOrder,
  launchRivalAttackWave,
  repairFortification,
  resolveWarAftermath,
  spawnEnemyCamp,
  spawnRaidWave,
  startWarTechResearch,
  toggleWallGateLock,
  type CityState,
  type UnitType,
  type WarTechId,
} from '@cityzen/shared';
import type { CommandMode } from '../input/CommandMode.js';

export interface WarfarePanelCallbacks {
  dockParent?: HTMLElement;
  getCityState: () => CityState | null;
  getCommandMode: () => CommandMode;
  isExploreMode: () => boolean;
  getExplorePosition: () => { x: number; z: number } | null;
  onOpenChange?: (open: boolean) => void;
  /** Open the build toolbar to the relevant category and select this building for placement. */
  onSelectBuildTool?: (type: BuildingType) => void;
  /** Deploy a basic fortified starter base (for war campaigns / quick skirmish start). */
  onDeployStarterBase?: () => void;
  /** Pan the camera to a grid cell (e.g. enemy camp or squad). */
  onFocusPoint?: (x: number, z: number) => void;
  /** Claim the conquered rival city tile as a player-owned city. */
  onClaimRivalCity?: () => void;
  onUnitTrained?: () => void;
  onRtsToggled?: (active: boolean) => void;
  /** Switch back to the arrow/pointer tool before activating troop command actions. */
  onEnsurePointerTool?: () => void;
  onToast?: (msg: string) => void;
}

/**
 * C&C-inspired Warfare Panel consolidated into CityZen's `.utility-layer-dock` toolbar design:
 * - Toggled from the round Army & War Resources button in the layer/resources rail (never covers other bars)
 * - Displays War Resources (Food, Iron, Stone, Manpower, Army) + RTS Command toggle + Train / Forge / Walls / Battle tabs
 * - Live War Banner & Victory/Defeat aftermath modal
 * - Explore-mode close-up Squad Command bar (Follow, Hold, Charge, Man Wall)
 */
export class WarfarePanel {
  private readonly drawer: HTMLDivElement;
  private readonly exploreBar: HTMLDivElement;
  private readonly warBanner: HTMLDivElement;
  private readonly outcomeModal: HTMLDivElement;
  private drawerOpen = false;
  private activeTab: 'train' | 'forge' | 'defenses' | 'skirmish' = 'train';
  private lastRenderKey = '';

  constructor(private readonly cb: WarfarePanelCallbacks) {
    // 1. Docked panel using CityZen's `.utility-layer-panel` style (flows cleanly below the layer switcher rail)
    this.drawer = document.createElement('div');
    this.drawer.id = 'warfare-command-drawer';
    this.drawer.className = 'utility-layer-panel warfare-panel';
    this.drawer.hidden = true;
    this.drawer.style.cssText = 'pointer-events:auto;width:320px;max-height:calc(100dvh - 210px);overflow-y:auto;';
    (this.cb.dockParent ?? document.body).appendChild(this.drawer);

    // 2. Explore-mode close-up squad bar (bottom-center)
    this.exploreBar = document.createElement('div');
    this.exploreBar.id = 'warfare-explore-squad-bar';
    this.exploreBar.className = 'build-rail';
    this.exploreBar.style.cssText = [
      'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:95;display:none;',
      'flex-direction:row;align-items:center;gap:6px;padding:6px 10px;',
    ].join('');
    document.body.appendChild(this.exploreBar);

    // 3. Live Active War Banner (cleanly below the top resource bar, centered)
    this.warBanner = document.createElement('div');
    this.warBanner.id = 'warfare-active-war-banner';
    this.warBanner.className = 'build-rail';
    this.warBanner.style.cssText = [
      'position:fixed;top:82px;left:50%;transform:translateX(-50%);z-index:88;display:none;',
      'flex-direction:row;align-items:center;gap:12px;padding:6px 14px;',
      'border:1px solid rgba(239,68,68,0.6);color:#fef3c7;font:600 12px/1.2 system-ui,-apple-system,sans-serif;',
    ].join('');
    document.body.appendChild(this.warBanner);

    // 4. Victory / Defeat After-Action Modal (centered overlay)
    this.outcomeModal = document.createElement('div');
    this.outcomeModal.id = 'warfare-outcome-modal';
    this.outcomeModal.style.cssText = [
      'position:fixed;inset:0;z-index:160;display:none;align-items:center;justify-content:center;',
      'background:rgba(10,8,7,0.68);backdrop-filter:blur(6px);',
      'font:500 13px/1.45 system-ui,-apple-system,sans-serif;',
    ].join('');
    document.body.appendChild(this.outcomeModal);

    window.addEventListener('keydown', this.onKeyDown);
  }

  isOpen(): boolean {
    return this.drawerOpen;
  }

  setOpen(open: boolean): void {
    if (this.drawerOpen === open) return;
    this.drawerOpen = open;
    if (!open && this.cb.getCommandMode().isActive()) {
      this.cb.getCommandMode().setActive(false);
    }
    this.cb.onOpenChange?.(open);
    this.lastRenderKey = '';
    this.update();
  }

  toggle(): void {
    this.setOpen(!this.drawerOpen);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const city = this.cb.getCityState();
    if (!city || !isWarfareEnabled(city)) return;

    if (this.cb.isExploreMode()) {
      const k = e.key.toLowerCase();
      if (k === 'g') this.issueExploreSquadOrder('follow');
      else if (k === 'h') this.issueExploreSquadOrder('hold');
      else if (k === 'j') this.issueExploreSquadOrder('charge');
      else if (k === 'k') this.issueExploreSquadOrder('garrison');
    }
  };

  private issueExploreSquadOrder(kind: 'follow' | 'hold' | 'charge' | 'garrison'): void {
    const city = this.cb.getCityState();
    if (!city?.warfare) return;
    const pos = this.cb.getExplorePosition();
    const playerCombat = city.warfare.units.filter(u => u.faction === 'player' && u.role !== 'harvester');
    if (playerCombat.length === 0) {
      this.cb.onToast?.('No soldiers trained yet — train troops at the Barracks!');
      return;
    }
    // Prefer units within 14 cells of the player, otherwise rally all combat units
    const nearby = pos
      ? playerCombat.filter(u => Math.hypot(u.x - pos.x, u.z - pos.z) <= 14)
      : playerCombat;
    const ids = (nearby.length ? nearby : playerCombat).map(u => u.id);

    if (kind === 'follow') {
      issueUnitsOrder(city, ids, { kind: 'follow_player' });
      this.cb.onToast?.(`${ids.length} soldiers following you!`);
    } else if (kind === 'hold') {
      issueUnitsOrder(city, ids, { kind: 'hold' });
      this.cb.onToast?.(`${ids.length} soldiers holding position.`);
    } else if (kind === 'charge') {
      const enemy = city.warfare.units.find(u => u.faction === 'enemy');
      const camp = city.warfare.enemyCamps.find(c => c.active);
      if (enemy) {
        issueUnitsOrder(city, ids, { kind: 'attack_unit', targetId: enemy.id });
        this.cb.onToast?.(`Charging ${ids.length} soldiers at raiders!`);
      } else if (camp) {
        issueUnitsOrder(city, ids, { kind: 'attack_camp', campId: camp.id });
        this.cb.onToast?.(`Charging ${ids.length} soldiers at ${camp.name}!`);
      } else if (pos) {
        issueUnitsOrder(city, ids, { kind: 'attack_move', x: pos.x + 3, z: pos.z + 3 });
        this.cb.onToast?.(`Advancing ${ids.length} soldiers forward.`);
      }
    } else if (kind === 'garrison') {
      const fort = city.buildings.find(b => isFortificationBuilding(b.type));
      if (!fort) {
        this.cb.onToast?.('Build a City Wall or Watchtower first!');
        return;
      }
      issueUnitsOrder(city, ids, { kind: 'garrison', buildingId: fort.id });
      this.cb.onToast?.(`Ordering ${ids.length} troops to man the ramparts!`);
    }
  }

  update(): void {
    const city = this.cb.getCityState();
    if (!city || !isWarfareEnabled(city)) {
      this.drawer.hidden = true;
      this.exploreBar.style.display = 'none';
      this.warBanner.style.display = 'none';
      this.outcomeModal.style.display = 'none';
      return;
    }

    const w = ensureWarfareState(city);
    const explore = this.cb.isExploreMode();
    const cmd = this.cb.getCommandMode();
    const selectedCount = cmd.getSelectedUnitIds().length;
    const playerArmyCount = w.units.filter(u => u.faction === 'player' && u.role !== 'harvester').length;
    const enemyCount = w.units.filter(u => u.faction === 'enemy').length;
    const activeCamps = w.enemyCamps.filter(c => c.active).length;

    const key = [
      Math.floor(w.resources.food),
      Math.floor(w.resources.iron),
      Math.floor(w.resources.stone),
      w.resources.manpowerAvailable,
      w.resources.manpowerCap,
      playerArmyCount,
      enemyCount,
      activeCamps,
      w.trainingQueue.length,
      w.trainingQueue.map(q => `${q.unitType}:${q.progress.toFixed(2)}`).join(','),
      w.researchingTech ? `${w.researchingTech.techId}:${w.researchingTech.progress.toFixed(2)}` : '',
      w.researchedTechs.length,
      this.drawerOpen ? 1 : 0,
      this.activeTab,
      cmd.isActive() ? 1 : 0,
      cmd.isSettingRallyPoint() ? 1 : 0,
      Object.keys(w.rallyPoints).length,
      selectedCount,
      explore ? 1 : 0,
      city.buildings.length,
      w.activeWar?.status ?? 'peace',
      Math.round(w.activeWar?.strongholdHp ?? 0),
      w.rivalCity?.status ?? 'none',
      w.rivalCity?.alerted ? 1 : 0,
      w.rivalCity?.nextAttackTicks ?? 0,
      w.rivalCity?.facilities.filter(f => !f.destroyed).length ?? 0,
      Math.round(w.rivalCity?.facilities.find(f => f.kind === 'keep')?.hp ?? 0),
    ].join('|');

    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    // 1. Render Explore Mode Squad Bar
    if (explore) {
      this.exploreBar.style.display = 'flex';
      this.exploreBar.innerHTML = `
        <span style="color:#e7c873;margin-right:4px;">⚔️ Squad (${playerArmyCount})</span>
        <button data-ex="follow" style="${btnStyle('#2b4a2f')}">[G] Follow Me</button>
        <button data-ex="hold" style="${btnStyle('#3b352c')}">[H] Hold</button>
        <button data-ex="charge" style="${btnStyle('#7a2323')}">[J] Charge!</button>
        <button data-ex="garrison" style="${btnStyle('#31445c')}">[K] Man Wall</button>
      `;
      this.exploreBar.querySelectorAll<HTMLButtonElement>('[data-ex]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.issueExploreSquadOrder(btn.dataset.ex as 'follow' | 'hold' | 'charge' | 'garrison');
        });
      });
    } else {
      this.exploreBar.style.display = 'none';
    }

    // 2. Live Active War Banner & Victory/Defeat Outcome Modal
    this.renderWarOverlay(city);

    // 3. Render Docked Warfare Panel (only when toggled on from the layer/resources rail)
    if (!this.drawerOpen || explore) {
      this.drawer.hidden = true;
      return;
    }
    this.drawer.hidden = false;
    this.renderDrawer(city);
  }

  private renderWarOverlay(city: CityState): void {
    const w = ensureWarfareState(city);
    const war = w.activeWar;
    if (!war) {
      this.warBanner.style.display = 'none';
      this.outcomeModal.style.display = 'none';
      return;
    }

    const campsLeft = war.targetCampIds.filter(cid => w.enemyCamps.some(c => c.id === cid && c.active)).length;
    const rival = w.rivalCity;
    const rivalKeep = rival?.facilities.find(f => f.kind === 'keep');
    const rivalKeepPct = rivalKeep ? Math.max(0, Math.round((rivalKeep.hp / Math.max(1, rivalKeep.maxHp)) * 100)) : 0;
    const enemiesLeft = w.units.filter(u => u.faction === 'enemy').length;
    const keepPct = Math.max(0, Math.round((war.strongholdHp / Math.max(1, war.strongholdMaxHp)) * 100));

    if (war.status === 'active') {
      this.outcomeModal.style.display = 'none';
      this.warBanner.style.display = 'flex';
      this.warBanner.innerHTML = `
        <span style="color:#f87171;font-weight:800;">⚔️ AT WAR</span>
        <span>🏰 Your Keep: <b style="color:${keepPct > 40 ? '#4ade80' : '#f87171'}">${keepPct}%</b></span>
        ${rival && rival.status === 'active'
          ? `<span>🏴 ${rival.name}: <b style="color:#fca5a5">${rivalKeepPct}%</b></span>`
          : `<span>⛺ Camps: <b>${campsLeft}/${war.targetCampIds.length}</b></span>`}
        <span>☠ Enemies: <b>${enemiesLeft}</b></span>
      `;
      return;
    }

    this.warBanner.style.display = 'none';
    this.outcomeModal.style.display = 'flex';
    const isVictory = war.status === 'victory';
    const killed = Math.max(0, w.stats.enemiesDefeated - war.startEnemiesDefeated);
    const lost = Math.max(0, w.stats.casualties - war.startCasualties);
    const razed = Math.max(0, w.stats.campsDestroyed - war.startCampsDestroyed);
    const accent = isVictory ? '#22c55e' : '#ef4444';

    this.outcomeModal.innerHTML = `
      <div style="width:380px;max-width:92vw;padding:22px;border-radius:16px;background:rgba(24,20,17,0.97);color:#f3ede0;border:2px solid ${accent};box-shadow:0 20px 50px rgba(0,0,0,0.65);text-align:center;">
        <div style="font-size:28px;margin-bottom:4px;">${isVictory ? '🏆' : '🔥'}</div>
        <div style="font-size:22px;font-weight:800;letter-spacing:0.06em;color:${accent};">
          ${isVictory ? 'VICTORY' : 'DEFEAT'}
        </div>
        <div style="font-size:13px;color:#d6cbb7;margin:6px 0 14px;">
          ${isVictory
            ? `You crushed ${war.enemyFactionName} and secured peace across ${city.name}!`
            : `${war.enemyFactionName} breached your defenses and overwhelmed the Keep of ${city.name}.`}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:14px;">
          <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.06);"><div style="font-size:16px;font-weight:800;">${killed}</div><div style="font-size:10.5px;color:#bfb39b;">Enemies Slain</div></div>
          <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.06);"><div style="font-size:16px;font-weight:800;">${razed}</div><div style="font-size:10.5px;color:#bfb39b;">Camps Razed</div></div>
          <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.06);"><div style="font-size:16px;font-weight:800;">${lost}</div><div style="font-size:10.5px;color:#bfb39b;">Casualties</div></div>
        </div>
        ${isVictory && war.victorySpoils ? `
          <div style="padding:8px 10px;border-radius:8px;background:rgba(34,197,94,0.12);border:1px solid rgba(34,197,94,0.35);margin-bottom:14px;font-size:12px;">
            <b>War Spoils:</b> +£${(war.victorySpoils.money / 1000).toFixed(0)}k · +⛏️${war.victorySpoils.iron} Iron · +🪨${war.victorySpoils.stone} Stone
          </div>
        ` : ''}
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          ${isVictory
            ? `${rival && rival.status === 'conquered' && !rival.claimed
                ? `<button data-war-end="claim" style="${btnStyle('#1d4ed8')}padding:8px 16px;font-size:13px;">🏰 Claim ${rival.name}</button>`
                : ''}
               <button data-war-end="continue" style="${btnStyle('#166534')}padding:8px 16px;font-size:13px;">Continue in Peace</button>`
            : `<button data-war-end="pay_tribute" style="${btnStyle('#6b4c22')}padding:8px 14px;font-size:12px;">Pay Tribute for Peace</button>
               <button data-war-end="retry" style="${btnStyle('#991b1b')}padding:8px 14px;font-size:12px;">Rally & Retry Battle</button>`}
        </div>
      </div>
    `;

    this.outcomeModal.querySelectorAll<HTMLButtonElement>('[data-war-end]').forEach(btn => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.warEnd as 'claim' | 'continue' | 'pay_tribute' | 'retry';
        if (act === 'claim') {
          this.cb.onClaimRivalCity?.();
          resolveWarAftermath(city, 'continue');
        } else {
          const res = resolveWarAftermath(city, act);
          this.cb.onToast?.(res.message);
        }
        this.lastRenderKey = '';
        this.update();
      });
    });
  }

  private renderDrawer(city: CityState): void {
    const w = ensureWarfareState(city);
    const cmd = this.cb.getCommandMode();
    const selectedIds = cmd.getSelectedUnitIds();

    const tabs: Array<{ id: 'train' | 'forge' | 'defenses' | 'skirmish'; label: string }> = [
      { id: 'train', label: '⚔ Train' },
      { id: 'forge', label: '🔨 Forge' },
      { id: 'defenses', label: '🏰 Walls' },
      { id: 'skirmish', label: '🔥 Battle' },
    ];

    let bodyHtml = '';

    if (this.activeTab === 'train') {
      bodyHtml += `<div style="font-size:11px;color:#c9bda6;margin-bottom:4px;">C&C Production Queue — build Barracks, Archery Range, Stables, or Granary to recruit.</div>`;
      for (const ut of TRAINABLE_UNIT_TYPES) {
        const def = UNIT_DEFS[ut];
        const b = city.buildings.find(x => x.type === def.trainedAt);
        const techLocked = def.requiresTech && !w.researchedTechs.includes(def.requiresTech);
        const queued = w.trainingQueue.filter(q => q.unitType === ut);
        const activeProg = queued[0]?.progress ?? 0;
        const disabled = !b || Boolean(techLocked);
        const rankStars = '★'.repeat(def.rank);
        bodyHtml += `
          <div style="padding:7px 8px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);margin-bottom:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div><b>${def.label}</b> <span style="color:#f5c542;font-size:11px;">${rankStars}</span></div>
              <button data-train="${ut}" ${disabled ? 'disabled' : ''} style="${btnStyle(disabled ? '#333' : '#2d5a36')}">
                Train${queued.length ? ` (${queued.length})` : ''}
              </button>
            </div>
            <div style="font-size:10.5px;color:#bfb39b;margin-top:3px;">
              £${(def.cost.money / 1000).toFixed(0)}k · 🌾${def.cost.food} · ⛏️${def.cost.iron} · 🛡️${def.cost.manpower} pop
            </div>
            ${!b ? `<button type="button" data-build-link="${def.trainedAt}" style="${linkStyle('#fca5a5')}">Requires ${BUILDING_DEFS[def.trainedAt].label} — Open in toolbar →</button>` : ''}
            ${techLocked ? `<button type="button" data-forge-link="${def.requiresTech}" style="${linkStyle('#fcd34d')}">Requires ${WAR_TECH_DEFS[def.requiresTech!].label} — Open Forge →</button>` : ''}
            ${queued.length > 0 ? `<div style="height:4px;background:#222;border-radius:2px;margin-top:4px;overflow:hidden;"><div style="height:100%;width:${Math.round(activeProg * 100)}%;background:#4ade80;transition:width 0.25s linear;"></div></div>` : ''}
          </div>
        `;
      }
    } else if (this.activeTab === 'forge') {
      const smith = city.buildings.find(b => b.type === BuildingType.MIL_BLACKSMITH);
      bodyHtml += `<div style="font-size:11px;color:#c9bda6;margin-bottom:6px;">Blacksmith Upgrades unlock higher-rank soldiers & armor bonuses.</div>`;
      for (const tech of Object.values(WAR_TECH_DEFS)) {
        const done = w.researchedTechs.includes(tech.id);
        const researching = w.researchingTech?.techId === tech.id;
        const missingPrereq = tech.requiresTech && !w.researchedTechs.includes(tech.requiresTech);
        const disabled = !smith || done || Boolean(w.researchingTech) || Boolean(missingPrereq);
        bodyHtml += `
          <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);margin-bottom:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <b>${tech.label}</b>
              <button data-tech="${tech.id}" ${disabled ? 'disabled' : ''} style="${btnStyle(done ? '#1f4d36' : disabled ? '#333' : '#7c4d1f')}">
                ${done ? '✓ Forged' : researching ? `${Math.round((w.researchingTech!.progress) * 100)}%` : 'Forge'}
              </button>
            </div>
            <div style="font-size:10.5px;color:#d6cbb7;margin-top:3px;">${tech.description}</div>
            <div style="font-size:10px;color:#bfb39b;margin-top:2px;">£${(tech.cost.money / 1000).toFixed(0)}k · 🌾${tech.cost.food} · ⛏️${tech.cost.iron} · 🪨${tech.cost.stone}</div>
            ${researching ? `<div style="height:4px;background:#222;border-radius:2px;margin-top:5px;overflow:hidden;"><div style="height:100%;width:${Math.round((w.researchingTech!.progress) * 100)}%;background:#f59e0b;transition:width 0.25s linear;"></div></div>` : ''}
          </div>
        `;
      }
      if (!smith) {
        bodyHtml += `<button type="button" data-build-link="${BuildingType.MIL_BLACKSMITH}" style="${linkStyle('#fca5a5')}">Needs a Blacksmith — Open Blacksmith in toolbar →</button>`;
      }
    } else if (this.activeTab === 'defenses') {
      const forts = city.buildings.filter(b => isFortificationBuilding(b.type));
      const damaged = forts.filter(b => (w.fortifications[b.id]?.hp ?? 1) < (w.fortifications[b.id]?.maxHp ?? 1));
      const locked = forts.filter(b => w.fortifications[b.id]?.gateLocked).length;
      bodyHtml += `
        <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.05);margin-bottom:6px;">
          <div><b>Fortifications:</b> ${forts.length} wall/tower cells</div>
          <div><b>Damaged:</b> ${damaged.length} · <b>Locked Gates:</b> ${locked}</div>
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
            <button data-def="lock-gates" style="${btnStyle('#4a3b2c')}">🔒 Toggle Gates</button>
            <button data-def="repair-all" style="${btnStyle('#2d5a36')}">🛠 Repair All</button>
            <button data-def="garrison-archers" style="${btnStyle('#31445c')}">🏹 Garrison Archers</button>
          </div>
          ${forts.length === 0 ? `<div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" data-build-link="${BuildingType.CITY_WALL}" style="${linkStyle('#fcd34d')}">Needs City Wall →</button>
            <button type="button" data-build-link="${BuildingType.MIL_WATCHTOWER}" style="${linkStyle('#fcd34d')}">Needs Watchtower →</button>
          </div>` : ''}
        </div>
        <div style="font-size:11px;color:#c9bda6;">Tip: In Command Mode, right-click any City Wall or Watchtower with archers selected to perch them on the ramparts for +range & cover!</div>
      `;
    } else {
      const rival = w.rivalCity ?? ensureRivalCity(city);
      const warsWon = w.stats.warsWon ?? 0;
      const warsLost = w.stats.warsLost ?? 0;
      const hasBase = city.buildings.some(b => b.type === BuildingType.MIL_BARRACKS);
      const rivalKeep = rival.facilities.find(f => f.kind === 'keep');
      const keepPct = rivalKeep ? Math.max(0, Math.round((rivalKeep.hp / Math.max(1, rivalKeep.maxHp)) * 100)) : 0;
      const hasBarracks = rival.facilities.some(f => f.kind === 'barracks' && !f.destroyed);
      const hasArchery = rival.facilities.some(f => f.kind === 'archery_range' && !f.destroyed);
      const towersLeft = rival.facilities.filter(f => f.kind === 'watchtower' && !f.destroyed).length;
      const gridW = city.grid[0]?.length || 64;
      const attackersInHome = w.units.filter(u => u.faction === 'enemy' && u.x < gridW).length;

      const gapTiles = Math.max(0, rival.tileDx - 1);
      const waitSecs = Math.max(1, rival.nextAttackTicks);
      const waitLabel = waitSecs >= 60
        ? `${Math.floor(waitSecs / 60)}m ${String(waitSecs % 60).padStart(2, '0')}s`
        : `${waitSecs}s`;

      bodyHtml += `
        <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid rgba(239,68,68,0.28);margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <b style="color:#fca5a5;">🏴 ${rival.name}</b>
            <span style="font-size:10.5px;color:${rival.status === 'conquered' ? '#4ade80' : '#fcd34d'};">
              ${rival.status === 'conquered' ? '✓ Conquered' : gapTiles > 0 ? `${gapTiles} blank tile${gapTiles > 1 ? 's' : ''} east` : 'Adjacent east'}
            </span>
          </div>
          ${rival.status === 'active' ? `
            <div style="font-size:11px;color:#e5dcc8;">
              Keep: <b>${keepPct}%</b> · Barracks: <b>${hasBarracks ? 'Standing' : 'Razed'}</b> · Archery: <b>${hasArchery ? 'Standing' : 'Razed'}</b> · Towers: <b>${towersLeft}</b>
            </div>
            <div style="font-size:11px;color:${!rival.alerted ? '#93c5fd' : rival.wavesSent === 0 && attackersInHome === 0 ? '#fca5a5' : '#fcd34d'};margin-top:3px;">
              ${attackersInHome > 0
                ? `⚔️ ${attackersInHome} attackers marching on your city!`
                : !rival.alerted
                  ? `🕊️ Unalerted — scouts see no threat yet (muster ${rival.triggerArmySize} soldiers)`
                  : rival.wavesSent === 0
                    ? `👁️ Scouts reported your army! Rival HQ mobilizing (${waitLabel})`
                    : `⏳ Next rival wave in ${waitLabel}`}
            </div>
          ` : `
            <div style="font-size:11px;color:#86efac;">The rival Keep has fallen! ${rival.claimed ? 'Territory claimed.' : 'Claim this tile as your own city.'}</div>
          `}
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
            <button data-battle="scout-rival" style="${btnStyle('#991b1b')}">🎯 Scout Rival City</button>
            <button data-battle="focus-home" style="${btnStyle('#2b4a2f')}">🏠 My City</button>
            ${rival.status === 'active' ? `<button data-battle="provoke-wave" style="${btnStyle('#7c2d12')}">📯 Send Wave Now</button>` : ''}
            ${rival.status === 'conquered' && !rival.claimed ? `<button data-battle="claim-rival" style="${btnStyle('#1d4ed8')}">🏰 Claim City</button>` : ''}
          </div>
        </div>
        <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.05);margin-bottom:6px;font-size:11px;">
          <div><b>Wars Won:</b> ${warsWon} · <b>Lost:</b> ${warsLost} · <b>Enemies Defeated:</b> ${w.stats.enemiesDefeated} · <b>Casualties:</b> ${w.stats.casualties}</div>
          <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">
            ${!hasBase ? `<button data-battle="deploy-base" style="${btnStyle('#2b5239')}">🏰 Deploy Starter Base</button>` : ''}
            <button data-battle="select-all" style="${btnStyle('#2b4a2f')}">⚔ Select All Troops</button>
          </div>
        </div>
        <div style="font-size:11px;color:#c9bda6;"><b>Strategy:</b> Defend your Keep from rival warbands, or select your army and march east across the border to destroy their Barracks, Towers, and Main Keep!</div>
      `;
    }

    const hasRally = Object.keys(w.rallyPoints).length > 0;
    const settingRally = cmd.isSettingRallyPoint();
    const gridW = city.grid[0]?.length || 64;
    const attackerOnHome = w.units.find(u => u.faction === 'enemy' && u.x < gridW);
    const enemyTarget = attackerOnHome
      ?? (w.rivalCity?.status === 'active' ? { x: w.rivalCity.centerX, z: w.rivalCity.centerZ } : undefined)
      ?? w.units.find(u => u.faction === 'enemy')
      ?? w.enemyCamps.find(c => c.active);

    const squadFooter = `
      <div style="border-top:1px solid rgba(255,255,255,0.12);padding-top:8px;margin-top:4px;display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;flex-wrap:wrap;">
          <span style="font-size:11px;">Selected: <b>${selectedIds.length}</b>${selectedIds.length > 0 ? ` <button data-sq="clear" style="${linkStyle('#9ca3af')}margin-top:0;margin-left:4px;">Clear</button>` : ''}</span>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            <button data-sq="select-all" style="${btnStyle('#2b4a2f')}">All</button>
            <button data-sq="rally-flag" title="Click map to plant a muster flag for newly trained soldiers" style="${btnStyle(settingRally ? '#a16207' : hasRally ? '#1f4d36' : '#3b352c')}">🚩 ${settingRally ? 'Click Map…' : 'Rally'}</button>
            <button data-sq="attack-move" style="${btnStyle('#7a2323')}">Attack</button>
            <button data-sq="hold" style="${btnStyle('#3b352c')}">Hold</button>
            ${enemyTarget ? `<button data-sq="focus-enemy" title="Pan camera to attackers or rival city" style="${btnStyle('#991b1b')}">🎯 ${attackerOnHome ? 'Attackers' : 'Rival'}</button>` : ''}
          </div>
        </div>
        <div style="font-size:10px;color:#a89c86;line-height:1.25;">
          Click or drag-box soldiers to select · Click ground, enemy, or rival building to send
        </div>
      </div>
    `;

    const playerArmyCount = w.units.filter(u => u.faction === 'player' && u.role !== 'harvester').length;
    const enemyCount = w.units.filter(u => u.faction === 'enemy').length;

    this.drawer.innerHTML = `
      <div class="utility-layer-header" style="margin-bottom:6px;">
        <h3 style="margin:0;font-size:13px;color:#e7c873;">⚔️ Army & War Resources</h3>
        <div style="display:flex;align-items:center;gap:6px;">
          <button data-act="toggle-cmd" style="${btnStyle(cmd.isActive() ? '#166534' : '#3a2d21')}border-color:${cmd.isActive() ? '#4ade80' : 'rgba(255,255,255,0.22)'};">
            ${cmd.isActive() ? '✓ RTS On' : '⚔ RTS'}
          </button>
          <button data-act="close-panel" class="tool-round-btn tool-round-btn-sm utility-layer-close" aria-label="Close warfare panel" style="width:24px;height:24px;font-size:13px;">✕</button>
        </div>
      </div>
      <div class="utility-layer-stats" style="display:flex;flex-wrap:wrap;gap:6px 10px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.05);margin-bottom:8px;font-size:11.5px;font-weight:600;">
        <button type="button" data-build-link="${BuildingType.ZONE_AGRICULTURE}" title="Food — click to build Fields" style="${pillLinkStyle()}">🌾 ${Math.floor(w.resources.food)}/${w.resources.foodCap}</button>
        <button type="button" data-build-link="${BuildingType.MIL_MINE}" title="Iron Ore — click to build Iron & Stone Mine" style="${pillLinkStyle()}">⛏️ ${Math.floor(w.resources.iron)}/${w.resources.ironCap}</button>
        <button type="button" data-build-link="${BuildingType.MIL_MINE}" title="Stone — click to build Iron & Stone Mine" style="${pillLinkStyle()}">🪨 ${Math.floor(w.resources.stone)}/${w.resources.stoneCap}</button>
        <button type="button" data-build-link="${BuildingType.ZONE_RESIDENTIAL}" title="Manpower — click to zone Residential homes" style="${pillLinkStyle()}">🛡️ ${w.resources.manpowerAvailable}/${w.resources.manpowerCap}</button>
        <span title="Active Soldiers">⚔️ ${playerArmyCount}${enemyCount > 0 ? ` <b style="color:#f87171">vs ${enemyCount}</b>` : ''}</span>
      </div>
      <div style="display:flex;gap:4px;margin-bottom:6px;">
        ${tabs.map(t => `<button data-tab="${t.id}" style="flex:1;padding:5px 4px;border-radius:6px;border:1px solid ${this.activeTab === t.id ? '#e7c873' : 'rgba(255,255,255,0.15)'};background:${this.activeTab === t.id ? 'rgba(231,200,115,0.18)' : 'transparent'};color:var(--hud-text,#f3ede0);cursor:pointer;font-size:11px;font-weight:700;">${t.label}</button>`).join('')}
      </div>
      <div>${bodyHtml}</div>
      ${squadFooter}
    `;

    this.drawer.querySelector('[data-act="toggle-cmd"]')?.addEventListener('click', () => {
      const next = !cmd.isActive();
      if (next) this.cb.onEnsurePointerTool?.();
      cmd.setActive(next);
      this.cb.onRtsToggled?.(next);
      this.lastRenderKey = '';
      this.update();
    });
    this.drawer.querySelector('[data-act="close-panel"]')?.addEventListener('click', () => {
      this.setOpen(false);
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('[data-build-link]').forEach(btn => {
      btn.addEventListener('click', () => {
        const bt = btn.dataset.buildLink as BuildingType;
        this.cb.onSelectBuildTool?.(bt);
      });
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('[data-forge-link]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hasSmith = city.buildings.some(b => b.type === BuildingType.MIL_BLACKSMITH);
        this.activeTab = 'forge';
        this.lastRenderKey = '';
        this.update();
        if (!hasSmith) {
          this.cb.onSelectBuildTool?.(BuildingType.MIL_BLACKSMITH);
        }
      });
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab as typeof this.activeTab;
        this.lastRenderKey = '';
        this.update();
      });
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('[data-train]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ut = btn.dataset.train as UnitType;
        const nowMs = city.clock?.gameTimeMs ?? 0;
        const candidates = city.buildings.filter(x => x.type === UNIT_DEFS[ut].trainedAt);
        const ready = candidates.filter(x => !isUnderConstruction(x, nowMs));
        const pool = ready.length > 0 ? ready : candidates;
        const b = pool.reduce((best, cur) => {
          const bestQ = w.trainingQueue.filter(q => q.buildingId === best.id).length;
          const curQ = w.trainingQueue.filter(q => q.buildingId === cur.id).length;
          return curQ < bestQ ? cur : best;
        }, pool[0]);
        if (!b) return;
        const res = enqueueUnitTraining(city, b.id, ut);
        if (!res.success && res.error) this.cb.onToast?.(res.error);
        else {
          this.cb.onToast?.(`Training ${UNIT_DEFS[ut].label}...`);
          this.cb.onUnitTrained?.();
        }
        this.lastRenderKey = '';
        this.update();
      });
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('[data-tech]').forEach(btn => {
      btn.addEventListener('click', () => {
        const techId = btn.dataset.tech as WarTechId;
        const nowMs = city.clock?.gameTimeMs ?? 0;
        const smiths = city.buildings.filter(b => b.type === BuildingType.MIL_BLACKSMITH);
        const smith = smiths.find(b => !isUnderConstruction(b, nowMs)) ?? smiths[0];
        if (!smith) return;
        const res = startWarTechResearch(city, smith.id, techId);
        if (!res.success && res.error) this.cb.onToast?.(res.error);
        else this.cb.onToast?.(`Forging ${WAR_TECH_DEFS[techId].label}...`);
        this.lastRenderKey = '';
        this.update();
      });
    });

    this.drawer.querySelector('[data-def="lock-gates"]')?.addEventListener('click', () => {
      for (const b of city.buildings) {
        if (isFortificationBuilding(b.type)) toggleWallGateLock(city, b.id);
      }
      this.cb.onToast?.('Toggled city wall gates');
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-def="repair-all"]')?.addEventListener('click', () => {
      let repaired = 0;
      for (const b of city.buildings) {
        if (isFortificationBuilding(b.type) && repairFortification(city, b.id).success) repaired++;
      }
      this.cb.onToast?.(repaired > 0 ? `Repaired ${repaired} fortifications` : 'No damaged fortifications or insufficient stone');
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-def="garrison-archers"]')?.addEventListener('click', () => {
      const archers = w.units.filter(u => u.faction === 'player' && u.role === 'archer');
      const forts = city.buildings.filter(b => isFortificationBuilding(b.type));
      if (!forts.length) {
        this.cb.onSelectBuildTool?.(BuildingType.CITY_WALL);
        this.cb.onToast?.('Place a City Wall or Watchtower first — selected in toolbar');
        return;
      }
      if (!archers.length) {
        const hasRange = city.buildings.some(b => b.type === BuildingType.MIL_ARCHERY_RANGE);
        if (!hasRange) {
          this.cb.onSelectBuildTool?.(BuildingType.MIL_ARCHERY_RANGE);
          this.cb.onToast?.('Build an Archery Range first — selected in toolbar');
        } else {
          this.activeTab = 'train';
          this.lastRenderKey = '';
          this.update();
          this.cb.onToast?.('Train Bowmen or Longbowmen first');
        }
        return;
      }
      archers.forEach((a, i) => {
        const f = forts[i % forts.length];
        issueUnitsOrder(city, [a.id], { kind: 'garrison', buildingId: f.id });
      });
      this.cb.onToast?.(`Assigned ${archers.length} archers to man the walls!`);
    });

    this.drawer.querySelector('[data-battle="deploy-base"]')?.addEventListener('click', () => {
      this.cb.onDeployStarterBase?.();
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-battle="scout-rival"]')?.addEventListener('click', () => {
      const rival = w.rivalCity ?? ensureRivalCity(city);
      this.cb.onFocusPoint?.(rival.centerX, rival.centerZ);
      this.cb.onToast?.(`Scouting ${rival.name} — select soldiers and click its towers, barracks, or Keep to attack!`);
    });

    this.drawer.querySelector('[data-battle="focus-home"]')?.addEventListener('click', () => {
      const b = city.buildings.find(x => x.type === BuildingType.GOV_CITY_HALL)
        ?? city.buildings.find(x => x.type === BuildingType.MIL_BARRACKS)
        ?? city.buildings[0];
      const x = b ? b.position.x + 1 : (city.grid[0]?.length || 64) * 0.5;
      const z = b ? b.position.z + 1 : (city.grid.length || 64) * 0.5;
      this.cb.onFocusPoint?.(x, z);
    });

    this.drawer.querySelector('[data-battle="provoke-wave"]')?.addEventListener('click', () => {
      const raid = launchRivalAttackWave(city);
      if (raid) {
        const rival = w.rivalCity;
        if (rival) this.cb.onFocusPoint?.(rival.centerX - 8, rival.centerZ);
        this.cb.onToast?.(`⚔️ ${raid.title} (${raid.totalSpawned} soldiers) is marching on your city!`);
      }
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-battle="claim-rival"]')?.addEventListener('click', () => {
      this.cb.onClaimRivalCity?.();
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelectorAll('[data-battle="select-all"], [data-sq="select-all"]').forEach(el => {
      el.addEventListener('click', () => {
        this.cb.onEnsurePointerTool?.();
        cmd.setActive(true);
        cmd.selectAllCombatUnits();
        this.lastRenderKey = '';
        this.update();
      });
    });

    this.drawer.querySelector('[data-sq="clear"]')?.addEventListener('click', () => {
      cmd.clearSelection();
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-sq="rally-flag"]')?.addEventListener('click', () => {
      this.cb.onEnsurePointerTool?.();
      cmd.beginSetRallyPoint('__all__');
      this.cb.onToast?.('🚩 Click anywhere on the map to plant your Rally Flag');
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-sq="focus-enemy"]')?.addEventListener('click', () => {
      const gW = city.grid[0]?.length || 64;
      const attacker = w.units.find(u => u.faction === 'enemy' && u.x < gW);
      if (attacker) {
        this.cb.onFocusPoint?.(attacker.x, attacker.z);
        return;
      }
      if (w.rivalCity?.status === 'active') {
        this.cb.onFocusPoint?.(w.rivalCity.centerX, w.rivalCity.centerZ);
        return;
      }
      const target = w.units.find(u => u.faction === 'enemy') ?? w.enemyCamps.find(c => c.active);
      if (target) this.cb.onFocusPoint?.(target.x, target.z);
    });

    this.drawer.querySelector('[data-sq="attack-move"]')?.addEventListener('click', () => {
      this.cb.onEnsurePointerTool?.();
      cmd.setActive(true);
      cmd.setAttackMovePending();
      this.cb.onToast?.('Click a destination on the map to Attack-Move');
    });

    this.drawer.querySelector('[data-sq="hold"]')?.addEventListener('click', () => {
      issueUnitsOrder(city, cmd.getSelectedUnitIds(), { kind: 'hold' });
      this.cb.onToast?.('Selected squad holding position');
    });
  }
}

function btnStyle(bg: string): string {
  return `padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:${bg};color:#fff;cursor:pointer;font-size:11px;font-weight:600;`;
}

function linkStyle(color: string): string {
  return `display:inline-block;margin-top:3px;padding:0;border:none;background:none;color:${color};cursor:pointer;font-size:10.5px;font-weight:600;text-decoration:underline;text-underline-offset:2px;text-align:left;`;
}

function pillLinkStyle(): string {
  return 'padding:0;border:none;background:none;color:inherit;cursor:pointer;font:inherit;text-decoration:underline dotted rgba(255,255,255,0.35);text-underline-offset:3px;';
}
