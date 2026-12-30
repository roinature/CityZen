import {
  BuildingType,
  TRAINABLE_UNIT_TYPES,
  UNIT_DEFS,
  WAR_TECH_DEFS,
  declareWar,
  enqueueUnitTraining,
  ensureWarfareState,
  isFortificationBuilding,
  isWarfareEnabled,
  issueUnitsOrder,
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
  getCityState: () => CityState | null;
  getCommandMode: () => CommandMode;
  isExploreMode: () => boolean;
  getExplorePosition: () => { x: number; z: number } | null;
  onToast?: (msg: string) => void;
}

/**
 * C&C-inspired Warfare HUD:
 * - War Resources bar (Food, Iron, Stone, Manpower, Army)
 * - Command Mode toggle & collapsible Production / Blacksmith / Defenses sidebar
 * - Explore-mode close-up Squad Command bar (Follow, Hold, Charge, Man Wall)
 */
export class WarfarePanel {
  private readonly strip: HTMLDivElement;
  private readonly drawer: HTMLDivElement;
  private readonly exploreBar: HTMLDivElement;
  private readonly warBanner: HTMLDivElement;
  private readonly outcomeModal: HTMLDivElement;
  private drawerOpen = false;
  private activeTab: 'train' | 'forge' | 'defenses' | 'skirmish' = 'train';
  private lastRenderKey = '';

  constructor(private readonly cb: WarfarePanelCallbacks) {
    // 1. Compact war resources strip (top-left below ResourceBar)
    this.strip = document.createElement('div');
    this.strip.id = 'warfare-resource-strip';
    this.strip.style.cssText = [
      'position:fixed;top:54px;left:12px;z-index:85;display:none;align-items:center;gap:8px;',
      'padding:6px 10px;border-radius:10px;background:rgba(20,18,16,0.86);color:#f3ede0;',
      'border:1px solid rgba(212,175,95,0.45);backdrop-filter:blur(8px);',
      'font:600 12px/1.2 system-ui,-apple-system,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,0.35);',
    ].join('');
    document.body.appendChild(this.strip);

    // 2. C&C-style command & production drawer (right side)
    this.drawer = document.createElement('div');
    this.drawer.id = 'warfare-command-drawer';
    this.drawer.style.cssText = [
      'position:fixed;top:98px;right:14px;width:300px;max-height:calc(100vh - 180px);overflow-y:auto;',
      'z-index:90;display:none;flex-direction:column;gap:8px;padding:12px;border-radius:12px;',
      'background:rgba(22,19,17,0.92);color:#f3ede0;border:1px solid rgba(212,175,95,0.5);',
      'backdrop-filter:blur(10px);font:500 12px/1.35 system-ui,-apple-system,sans-serif;',
      'box-shadow:0 10px 28px rgba(0,0,0,0.45);',
    ].join('');
    document.body.appendChild(this.drawer);

    // 3. Explore-mode close-up squad bar (bottom-center)
    this.exploreBar = document.createElement('div');
    this.exploreBar.id = 'warfare-explore-squad-bar';
    this.exploreBar.style.cssText = [
      'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:95;display:none;',
      'align-items:center;gap:6px;padding:6px 10px;border-radius:999px;',
      'background:rgba(22,19,17,0.88);color:#f3ede0;border:1px solid rgba(212,175,95,0.55);',
      'backdrop-filter:blur(8px);font:600 12px/1 system-ui,-apple-system,sans-serif;',
    ].join('');
    document.body.appendChild(this.exploreBar);

    // 4. Live Active War Banner (top-center)
    this.warBanner = document.createElement('div');
    this.warBanner.id = 'warfare-active-war-banner';
    this.warBanner.style.cssText = [
      'position:fixed;top:54px;left:50%;transform:translateX(-50%);z-index:88;display:none;',
      'align-items:center;gap:12px;padding:7px 14px;border-radius:10px;',
      'background:linear-gradient(135deg,rgba(90,22,22,0.92),rgba(28,20,18,0.92));color:#fef3c7;',
      'border:1px solid rgba(239,68,68,0.65);backdrop-filter:blur(8px);',
      'font:600 12px/1.2 system-ui,-apple-system,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,0.45);',
    ].join('');
    document.body.appendChild(this.warBanner);

    // 5. Victory / Defeat After-Action Modal (centered overlay)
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
      this.strip.style.display = 'none';
      this.drawer.style.display = 'none';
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
      w.trainingQueue[0]?.progress.toFixed(1) ?? '',
      w.researchingTech?.progress.toFixed(1) ?? '',
      w.researchedTechs.length,
      this.drawerOpen ? 1 : 0,
      this.activeTab,
      cmd.isActive() ? 1 : 0,
      selectedCount,
      explore ? 1 : 0,
      city.buildings.length,
      w.activeWar?.status ?? 'peace',
      Math.round(w.activeWar?.strongholdHp ?? 0),
    ].join('|');

    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    // 1. Render top strip
    this.strip.style.display = 'flex';
    this.strip.innerHTML = `
      <span title="Food (Fields & Granaries)">🌾 ${Math.floor(w.resources.food)}/${w.resources.foodCap}</span>
      <span title="Iron Ore (Mines)">⛏️ ${Math.floor(w.resources.iron)}/${w.resources.ironCap}</span>
      <span title="Stone (Mines)">🪨 ${Math.floor(w.resources.stone)}/${w.resources.stoneCap}</span>
      <span title="Manpower from City Population">🛡️ ${w.resources.manpowerAvailable}/${w.resources.manpowerCap}</span>
      <span title="Active Soldiers">⚔️ ${playerArmyCount}${enemyCount > 0 ? ` <b style="color:#f87171">vs ${enemyCount}</b>` : ''}</span>
      <button data-act="toggle-cmd" style="margin-left:4px;padding:4px 9px;border-radius:6px;border:1px solid ${cmd.isActive() ? '#4ade80' : '#d4af5f'};background:${cmd.isActive() ? '#166534' : '#3a2d21'};color:#fff;cursor:pointer;font-weight:700;">
        ${cmd.isActive() ? '✓ RTS Command' : '⚔ Command'}
      </button>
      <button data-act="toggle-drawer" style="padding:4px 9px;border-radius:6px;border:1px solid #d4af5f;background:${this.drawerOpen ? '#5c4328' : '#2b241d'};color:#f8ecd1;cursor:pointer;font-weight:700;">
        ${this.drawerOpen ? 'Close Army' : '🏰 Army & Forge'}
      </button>
    `;
    this.strip.querySelector('[data-act="toggle-cmd"]')?.addEventListener('click', () => {
      cmd.setActive(!cmd.isActive());
      if (cmd.isActive()) this.drawerOpen = true;
      this.lastRenderKey = '';
      this.update();
    });
    this.strip.querySelector('[data-act="toggle-drawer"]')?.addEventListener('click', () => {
      this.drawerOpen = !this.drawerOpen;
      this.lastRenderKey = '';
      this.update();
    });

    // 2. Render Explore Mode Squad Bar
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

    // 3. Live Active War Banner & Victory/Defeat Outcome Modal
    this.renderWarOverlay(city);

    // 4. Render Command Drawer
    if (!this.drawerOpen || explore) {
      this.drawer.style.display = 'none';
      return;
    }
    this.drawer.style.display = 'flex';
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
    const enemiesLeft = w.units.filter(u => u.faction === 'enemy').length;
    const keepPct = Math.max(0, Math.round((war.strongholdHp / Math.max(1, war.strongholdMaxHp)) * 100));

    if (war.status === 'active') {
      this.outcomeModal.style.display = 'none';
      this.warBanner.style.display = 'flex';
      this.warBanner.innerHTML = `
        <span style="color:#f87171;font-weight:800;">⚔️ AT WAR</span>
        <span>🏰 Keep: <b style="color:${keepPct > 40 ? '#4ade80' : '#f87171'}">${keepPct}%</b></span>
        <span>⛺ Enemy Camps: <b>${campsLeft}/${war.targetCampIds.length}</b></span>
        <span>☠ Raiders: <b>${enemiesLeft}</b></span>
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
        <div style="display:flex;gap:8px;justify-content:center;">
          ${isVictory
            ? `<button data-war-end="continue" style="${btnStyle('#166534')}padding:8px 16px;font-size:13px;">Continue Building in Peace</button>`
            : `<button data-war-end="pay_tribute" style="${btnStyle('#6b4c22')}padding:8px 14px;font-size:12px;">Pay Tribute for Peace</button>
               <button data-war-end="retry" style="${btnStyle('#991b1b')}padding:8px 14px;font-size:12px;">Rally & Retry Battle</button>`}
        </div>
      </div>
    `;

    this.outcomeModal.querySelectorAll<HTMLButtonElement>('[data-war-end]').forEach(btn => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.warEnd as 'continue' | 'pay_tribute' | 'retry';
        const res = resolveWarAftermath(city, act);
        this.cb.onToast?.(res.message);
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
            ${!b ? `<div style="font-size:10px;color:#f87171;margin-top:2px;">Requires ${def.trainedAt.replace('mil_', '').replace('_', ' ')}</div>` : ''}
            ${techLocked ? `<div style="font-size:10px;color:#fbbf24;margin-top:2px;">Forge tech needed: ${WAR_TECH_DEFS[def.requiresTech!].label}</div>` : ''}
            ${queued.length > 0 ? `<div style="height:4px;background:#222;border-radius:2px;margin-top:4px;overflow:hidden;"><div style="height:100%;width:${Math.round(activeProg * 100)}%;background:#4ade80;"></div></div>` : ''}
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
          </div>
        `;
      }
      if (!smith) {
        bodyHtml += `<div style="font-size:11px;color:#f87171;">Build a Blacksmith first to forge upgrades.</div>`;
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
        </div>
        <div style="font-size:11px;color:#c9bda6;">Tip: In Command Mode, right-click any City Wall or Watchtower with archers selected to perch them on the ramparts for +range & cover!</div>
      `;
    } else {
      const camps = w.enemyCamps.filter(c => c.active);
      const warsWon = w.stats.warsWon ?? 0;
      const warsLost = w.stats.warsLost ?? 0;
      bodyHtml += `
        <div style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.05);margin-bottom:6px;">
          <div><b>Wars Won:</b> ${warsWon} · <b>Lost:</b> ${warsLost}</div>
          <div><b>Enemy Camps:</b> ${camps.length} · <b>Enemies Defeated:</b> ${w.stats.enemiesDefeated}</div>
          <div><b>Raids Repelled:</b> ${w.stats.raidsRepelled} · <b>Casualties:</b> ${w.stats.casualties}</div>
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
            <button data-battle="declare-war" style="${btnStyle('#991b1b')}">⚔ Declare War!</button>
            <button data-battle="declare-siege" style="${btnStyle('#7f1d1d')}">🏰 Major Siege (2 Camps)</button>
            <button data-battle="spawn-camp" style="${btnStyle('#6b2a2a')}">⛺ Spawn Camp</button>
            <button data-battle="spawn-raid" style="${btnStyle('#8c2626')}">📯 Quick Raid</button>
            <button data-battle="select-all" style="${btnStyle('#2b4a2f')}">⚔ Select All Troops</button>
          </div>
        </div>
        <div style="font-size:11px;color:#c9bda6;"><b>Victory:</b> Destroy all enemy camps & raiders. <b>Defeat:</b> Enemy destroys your City Keep.</div>
      `;
    }

    const squadFooter = `
      <div style="border-top:1px solid rgba(255,255,255,0.12);padding-top:8px;margin-top:4px;display:flex;justify-content:space-between;align-items:center;gap:4px;">
        <span style="font-size:11px;">Selected: <b>${selectedIds.length}</b></span>
        <div style="display:flex;gap:4px;">
          <button data-sq="select-all" style="${btnStyle('#2b4a2f')}">All</button>
          <button data-sq="attack-move" style="${btnStyle('#7a2323')}">Attack-Move</button>
          <button data-sq="hold" style="${btnStyle('#3b352c')}">Hold</button>
        </div>
      </div>
    `;

    this.drawer.innerHTML = `
      <div style="display:flex;gap:4px;margin-bottom:4px;">
        ${tabs.map(t => `<button data-tab="${t.id}" style="flex:1;padding:5px 4px;border-radius:6px;border:1px solid ${this.activeTab === t.id ? '#e7c873' : 'rgba(255,255,255,0.15)'};background:${this.activeTab === t.id ? '#523c24' : 'transparent'};color:#f3ede0;cursor:pointer;font-size:11px;font-weight:700;">${t.label}</button>`).join('')}
      </div>
      <div>${bodyHtml}</div>
      ${squadFooter}
    `;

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
        const b = city.buildings.find(x => x.type === UNIT_DEFS[ut].trainedAt);
        if (!b) return;
        const res = enqueueUnitTraining(city, b.id, ut);
        if (!res.success && res.error) this.cb.onToast?.(res.error);
        else this.cb.onToast?.(`Training ${UNIT_DEFS[ut].label}...`);
        this.lastRenderKey = '';
        this.update();
      });
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('[data-tech]').forEach(btn => {
      btn.addEventListener('click', () => {
        const techId = btn.dataset.tech as WarTechId;
        const smith = city.buildings.find(b => b.type === BuildingType.MIL_BLACKSMITH);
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
      if (!archers.length || !forts.length) {
        this.cb.onToast?.('Need trained archers and at least one Wall or Watchtower');
        return;
      }
      archers.forEach((a, i) => {
        const f = forts[i % forts.length];
        issueUnitsOrder(city, [a.id], { kind: 'garrison', buildingId: f.id });
      });
      this.cb.onToast?.(`Assigned ${archers.length} archers to man the walls!`);
    });

    this.drawer.querySelector('[data-battle="declare-war"]')?.addEventListener('click', () => {
      const war = declareWar(city, { campCount: 1, difficulty: 1 });
      this.cb.onToast?.(`⚔️ ${war.title} has begun! Destroy the enemy camp to win!`);
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-battle="declare-siege"]')?.addEventListener('click', () => {
      const war = declareWar(city, { title: 'Grand Siege of the Shire', campCount: 2, difficulty: 2 });
      this.cb.onToast?.(`⚔️ ${war.title} has begun! Watch for Battering Rams!`);
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-battle="spawn-camp"]')?.addEventListener('click', () => {
      const camp = spawnEnemyCamp(city);
      this.cb.onToast?.(`${camp.name} established on the outskirts!`);
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelector('[data-battle="spawn-raid"]')?.addEventListener('click', () => {
      const raid = spawnRaidWave(city, { title: "Iron Baron's Raiders", strength: 4 });
      this.cb.onToast?.(`Raid incoming: ${raid.totalSpawned} enemies marching on your city!`);
      this.lastRenderKey = '';
      this.update();
    });

    this.drawer.querySelectorAll('[data-battle="select-all"], [data-sq="select-all"]').forEach(el => {
      el.addEventListener('click', () => {
        cmd.setActive(true);
        cmd.selectAllCombatUnits();
        this.lastRenderKey = '';
        this.update();
      });
    });

    this.drawer.querySelector('[data-sq="attack-move"]')?.addEventListener('click', () => {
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
