import { Router, type Request, type Response } from 'express';
import { v4 as uuid } from 'uuid';
import {
  S2C,
  DEFAULT_GRID_SIZE,
  ZoneDensity,
  isRailTrack,
  isRoad,
  isUtilityConduit,
  isZone,
  findGridBuildingToDemolish,
  calculateEdgeConnections, operatingCity,
  normalizeTownSettings,
  type ClaimPlotPayload,
  type JoinCityPayload,
  type PlaceBuildingPayload,
  type PlaceBuildingsPayload,
  type BuildingsPlacedPayload,
  type DemolishPayload,
  type SetTaxRatePayload,
  type SetUnlimitedMoneyPayload,
  type SetGameSpeedPayload,
  type PlacedBuilding,
  type CityState,
  type Player,
  type UtilityExportKind,
} from '@cityzen/shared';
import { IS_SERVERLESS } from '../config.js';
import { GameRoom } from '../game/GameRoom.js';
import { clearCitySession, readCitySession, writeCitySession } from '../game/citySession.js';
import { loadCityState, mutateCityState } from '../persistence/jsonStore.js';
import { RoomManager } from '../game/RoomManager.js';
import { WorldManager } from '../game/WorldManager.js';
import { savePlayerProfile, loadPlayerProfile } from '../persistence/playerStore.js';
import { broadcastToChannel } from '../realtime/supabaseBroadcast.js';

interface CityActionResult {
  success: boolean;
  error?: string;
  code?: string;
  /** Roads or rail track may have changed, so the edges it shares with neighbours may too. */
  roadsChanged?: boolean;
  placement?: BuildingsPlacedPayload;
  building?: PlacedBuilding;
  resources?: CityState['resources'];
  city?: CityState;
  players?: Player[];
}

export function createGameRoutes(roomManager: RoomManager, worldManager: WorldManager): Router {
  const router = Router();

  // Local presence is separate from the signed city session used across workers.
  const playerSessions = new Map<string, string>();

  function joinRoom(res: Response, room: GameRoom, playerId: string, playerName: string): void {
    playerSessions.set(playerId, room.id);
    room.addPlayer(playerId, playerName);
    writeCitySession(res, { playerId, cityId: room.id });
  }

  function cityAction(
    action: (room: GameRoom, body: Request['body']) => CityActionResult,
  ): (req: Request, res: Response) => Promise<void> {
    return async (req, res) => {
      try {
        const playerId = req.body?.playerId;
        if (typeof playerId !== 'string' || !playerId) {
          res.json({ success: false, error: 'Missing playerId' });
          return;
        }
        const session = IS_SERVERLESS ? readCitySession(req, playerId) : null;
        const cityId = IS_SERVERLESS ? session?.cityId : playerSessions.get(playerId);
        let state: CityState | undefined;
        let result: CityActionResult | undefined;
        if (cityId && IS_SERVERLESS) {
          const events: Array<{ event: string; data: unknown }> = [];
          const mutation = await mutateCityState(cityId, (city) => {
            const room = new GameRoom(city.id, city.name, city.ownerId, '', city,
              (event, data) => events.push({ event, data }),
            );
            room.unlimitedMoney = session?.unlimitedMoney === true;
            const result = action(room, req.body);
            return { result, state: room.state };
          });
          if (mutation) {
            ({ result, state } = mutation);
            if (result.success) {
              roomManager.getRoom(cityId)?.syncPersistedState(state);
              const broadcasts = events.map(({ event, data }) => broadcastToChannel(`city:${cityId}`, event, data));
              for (const worldId of mutation.updatedWorldIds) {
                broadcasts.push(worldManager.publishCityEdges(worldId, cityId).catch(err => {
                  console.error('Could not publish world road connections:', err);
                }));
              }
              await Promise.all(broadcasts);
            }
          }
        } else if (cityId) {
          const room = roomManager.getRoom(cityId);
          if (room) {
            result = action(room, req.body);
            state = room.state;
          }
        }

        if (!result || !state) {
          res.json({ success: false, error: 'Not in a city', code: 'NO_ROOM' });
          return;
        }
        if (!IS_SERVERLESS && result.success && result.roadsChanged) {
          worldManager.updateCityEdgeConnections(state.id, calculateEdgeConnections(operatingCity(state).buildings));
        }
        const { roadsChanged, ...response } = result;
        res.json(response);
      } catch (err) {
        console.error('City action failed:', err);
        res.status(500).json({ success: false, error: 'Could not save city changes' });
      }
    };
  }

  function leaveCurrentRoom(playerId: string): void {
    const roomId = playerSessions.get(playerId);
    if (!roomId) return;

    const room = roomManager.getRoom(roomId);
    if (room) {
      room.removePlayer(playerId);

      // Clean up empty rooms after a delay
      if (room.players.size === 0) {
        setTimeout(() => {
          if (room.players.size === 0) {
            roomManager.removeRoom(roomId);
            console.log(`Room ${roomId} removed (empty)`);
          }
        }, 60000);
      }
    }
    playerSessions.delete(playerId);
  }

  // GET /api/world/state — get current world state (replaces the on-connect emit)
  router.get('/world/state', async (req: Request, res: Response) => {
    const worldId = (req.query.worldId as string) || 'default';
    try {
      const world = await worldManager.loadWorld(worldId);
      if (!world) {
        res.status(404).json({ error: 'World not found' });
        return;
      }
      res.json({ world });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load world' });
    }
  });

  // POST /api/world/claim
  router.post('/world/claim', async (req: Request, res: Response) => {
    try {
      const payload = req.body as ClaimPlotPayload;
      const playerId = payload.playerId || uuid();

      // Leave current room if any
      leaveCurrentRoom(playerId);

      const profile = await loadPlayerProfile(playerId);
      if (!profile) {
        await savePlayerProfile({
          id: playerId,
          name: payload.playerName,
          ownedCityId: null,
          createdAt: Date.now(),
        });
      }

      const worldId = payload.worldId || 'default';
      if (!(await worldManager.loadWorld(worldId))) {
        res.json({ success: false, error: 'World not found' });
        return;
      }

      const result = await worldManager.claimSite(payload.siteId, payload.cityName, playerId, payload.playerName);

      if (!result.success) {
        res.json({ success: false, error: result.error });
        return;
      }

      // Update player profile with owned city
      await savePlayerProfile({
        id: playerId,
        name: payload.playerName,
        ownedCityId: result.cityId!,
        createdAt: profile?.createdAt ?? Date.now(),
      });

      // Auto-join the newly created city
      const room = roomManager.getRoom(result.cityId!);
      if (room) {
        joinRoom(res, room, playerId, payload.playerName);
      }

      res.json({ success: true, cityId: result.cityId });
    } catch (err) {
      console.error('Claim failed:', err);
      res.json({ success: false, error: 'Failed to claim plot' });
    }
  });

  // POST /api/city/join
  router.post('/city/join', async (req: Request, res: Response) => {
    try {
      const payload = req.body as JoinCityPayload;
      const playerId = payload.playerId || uuid();

      // Leave current room if any
      leaveCurrentRoom(playerId);

      // Ensure player profile exists
      if (playerId) {
        const profile = await loadPlayerProfile(playerId);
        if (!profile) {
          await savePlayerProfile({
            id: playerId,
            name: payload.playerName,
            ownedCityId: null,
            createdAt: Date.now(),
          });
        }
      }

      const cachedRoom = IS_SERVERLESS ? roomManager.getRoom(payload.cityId) : undefined;
      const room = cachedRoom ?? await roomManager.getOrLoadRoom(payload.cityId);
      const savedCity = cachedRoom ? await loadCityState(payload.cityId) : null;
      if (!room || (cachedRoom && !savedCity)) {
        res.json({ success: false, error: 'City not found', code: 'NOT_FOUND' });
        return;
      }

      if (savedCity) room.syncPersistedState(savedCity);
      joinRoom(res, room, playerId, payload.playerName);

      console.log(`${payload.playerName} joined city ${room.state.name}`);
      res.json({ success: true, cityId: room.id, city: room.state, players: room.getPlayerList() });
    } catch (err) {
      console.error('Join failed:', err);
      res.json({ success: false, error: 'Failed to join city' });
    }
  });

  router.post('/building/place', cityAction((room, body: PlaceBuildingPayload & { playerId: string }) => {
    const { playerId, position, type, density, orientation } = body;
    const result = room.placeBuilding(playerId, position, type, density, orientation);
    return result.success ? { success: true, roadsChanged: isRoad(type) || isRailTrack(type) } :
      { ...result, code: 'PLACEMENT_FAILED' };
  }));

  router.post('/building/place-batch', cityAction((room, body: PlaceBuildingsPayload & { playerId: string }) => {
    const { positions, type, density, orientation, playerId } = body;
    if (
      (!isRoad(type) && !isRailTrack(type) && !isZone(type) && !isUtilityConduit(type)) ||
      (density !== undefined && !Object.values(ZoneDensity).includes(density)) ||
      (orientation !== undefined && orientation !== 'NS' && orientation !== 'EW') ||
      !Array.isArray(positions) || positions.length === 0 || positions.length > DEFAULT_GRID_SIZE ** 2 ||
      positions.some(pos => !Number.isInteger(pos?.x) || !Number.isInteger(pos?.z) ||
        pos.x < 0 || pos.z < 0 || pos.x >= DEFAULT_GRID_SIZE || pos.z >= DEFAULT_GRID_SIZE)
    ) {
      return { success: false, error: 'Invalid build stroke', code: 'PLACEMENT_FAILED' };
    }

    const { success, buildings, error } = room.placeBuildings(playerId, body);
    return {
      success, error,
      roadsChanged: success && (isRoad(type) || isRailTrack(type)),
      placement: success ? { buildings, resources: room.state.resources } : undefined,
    };
  }));

  router.post('/building/demolish', cityAction((room, body: DemolishPayload) => {
    const { position, layer } = body;
    const building = findGridBuildingToDemolish(room.state.grid, room.state.buildings, position, layer);
    const result = room.demolishBuilding(position, layer);
    return result.success ? { success: true, roadsChanged: !!building && (isRoad(building.type) || isRailTrack(building.type)) } :
      { ...result, code: 'DEMOLISH_FAILED' };
  }));

  router.post('/building/fleet', cityAction((room, body: { buildingId?: string; fleetSize?: number }) => {
    return room.setBuildingFleetSize(String(body.buildingId || ''), Number(body.fleetSize));
  }));

  router.post('/building/pump-level', cityAction((room, body: { buildingId?: string; pumpLevel?: number }) => {
    return room.setBuildingPumpLevel(String(body.buildingId || ''), Number(body.pumpLevel));
  }));

  router.post('/building/upgrade', cityAction((room, body: { buildingId?: string }) => {
    return room.upgradeBuilding(String(body.buildingId || ''));
  }));

  router.post('/building/move', cityAction((room, body: { buildingId?: string; position?: { x: number; z: number }; orientation?: 'EW' | 'NS' }) => {
    const res = room.moveBuilding(String(body.buildingId || ''), body.position as { x: number; z: number }, body.orientation);
    return res.success ? { ...res, resources: room.state.resources } : res;
  }));

  router.post('/city/street-names', cityAction((room, body) => room.setStreetNames(body.naming)));

  router.post('/city/bus-line', cityAction((room, body) => room.saveBusLine(body.line)));

  router.post('/city/bus-line/delete', cityAction((room, body: { lineId?: string }) => room.deleteBusLine(String(body.lineId || ''))));

  router.post('/city/tax-rate', cityAction((room, body: SetTaxRatePayload) =>
    body.taxRates ? room.setTaxRates(body.taxRates) : room.setTaxRate(Number(body.taxRate)),
  ));

  router.post('/city/loan/take', cityAction((room, body: { amount: number; termDays: number }) =>
    room.takeLoan(Number(body.amount), Number(body.termDays)),
  ));

  router.post('/city/car-service', cityAction((room, body: { service?: string; buildingId?: string; amount?: number }) =>
    room.payCarService(body.service === 'fuel' ? 'fuel' : 'repair', String(body.buildingId || ''), Number(body.amount)),
  ));

  router.post('/city/contract/sign', cityAction((room, body: {
    kind?: string; cityId?: string; cityName?: string; amount?: number; price?: number;
  }) => room.signUtilityContract(
    String(body.kind || '') as UtilityExportKind,
    String(body.cityId || ''),
    String(body.cityName || ''),
    Number(body.amount),
    Number(body.price),
  )));

  router.post('/city/contract/cancel', cityAction((room, body: { contractId?: string }) =>
    room.cancelUtilityContract(String(body.contractId || '')),
  ));

  router.post('/city/loan/repay', cityAction((room, body: { loanId: string }) => room.repayLoan(body.loanId)));

  router.post('/city/emergency/respond', cityAction((room, body: { emergencyId: string }) =>
    room.markEmergencyResponding(String(body.emergencyId || '')),
  ));

  router.post('/city/emergency/resolve', cityAction((room, body: { emergencyId: string }) =>
    room.resolveEmergency(String(body.emergencyId || '')),
  ));

  router.post('/city/unlimited-money', (req: Request, res: Response) => {
    const { playerId, enabled } = req.body as SetUnlimitedMoneyPayload & { playerId: string };
    const session = readCitySession(req, playerId);
    const cityId = playerSessions.get(playerId);
    const room = cityId ? roomManager.getRoom(cityId) : undefined;
    if (IS_SERVERLESS ? !session : !room) {
      res.json({ success: false, error: 'Not in a city', code: 'NO_ROOM' });
      return;
    }
    if (IS_SERVERLESS && session) writeCitySession(res, { ...session, unlimitedMoney: enabled === true });
    room?.setUnlimitedMoney(enabled === true);
    res.json({ success: true });
  });

  // POST /api/city/game-speed — game speed is now world-level
  router.post('/city/game-speed', (req: Request, res: Response) => {
    const { speed, worldId = 'default' } = req.body as SetGameSpeedPayload & { worldId?: string };
    const result = worldManager.setGameSpeed(speed, worldId);
    res.json(result.success ? { success: true } : { success: false, error: result.error });
  });

  router.post('/city/save', async (req: Request, res: Response) => {
    const { playerId } = req.body as { playerId: string };
    const cityId = IS_SERVERLESS ? readCitySession(req, playerId)?.cityId : playerSessions.get(playerId);
    try {
      const room = cityId ? roomManager.getRoom(cityId) : undefined;
      if (room) {
        await room.forceSave();
      } else if (!IS_SERVERLESS || !cityId || !await loadCityState(cityId)) {
        res.json({ success: false, error: 'Not in a city', code: 'NO_ROOM' });
        return;
      }
      res.json({ success: true });
    } catch (err) {
      console.error('City save failed:', err);
      res.status(500).json({ success: false, error: 'Could not save city changes' });
    }
  });

  router.post('/city/restart', cityAction((room) => {
    room.restart();
    return { success: true, roadsChanged: true };
  }));

  // Replaces the whole city, like restart. The settings are planned again here:
  // the client's preview is only a picture. The response carries the city since
  // a full town can be too large for a realtime message.
  router.post('/city/generate', cityAction((room, body: { settings?: unknown }) => {
    room.generateTown(normalizeTownSettings(body.settings));
    return { success: true, roadsChanged: true, city: room.state, players: room.getPlayerList() };
  }));

  // POST /api/city/leave
  router.post('/city/leave', (req: Request, res: Response) => {
    const { playerId } = req.body as { playerId: string };
    if (playerId) {
      leaveCurrentRoom(playerId);
    }
    clearCitySession(res);
    res.json({ success: true });
  });

  return router;
}
