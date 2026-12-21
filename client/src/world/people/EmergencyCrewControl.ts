import type * as THREE from 'three';

/** Live stopped vehicle, in town-local cells; mesh transforms may include a region offset. */
export interface EmergencyCrewVehicle {
  id: number;
  incidentId: string;
  kind: 'police' | 'fire' | 'ambulance' | 'construction';
  siteId?: string;
  x: number; z: number; yaw: number;
  halfLength: number; halfWidth: number;
  mesh: THREE.Group;
}

/** Vehicle owns dispatch and work duration; renderer owns the people and boarding animation. */
export interface EmergencyCrewControl {
  deploy(vehicle: EmergencyCrewVehicle): boolean;
  working(incidentId: string): boolean;
  recall(incidentId: string): void;
  aboard(incidentId: string): boolean;
  release(incidentId: string): void;
}
