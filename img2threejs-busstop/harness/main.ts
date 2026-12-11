import * as THREE from 'three';
import {
  createBusStopShelterModel, createBusStopShelterLookDevLights, createBusStopShelterEnvironment,
  frameBusStopShelterCamera, configureBusStopShelterRenderer,
} from '../src/createObjectModel';

const q = new URLSearchParams(location.search);
const az = Number(q.get('az') ?? 0), el = Number(q.get('el') ?? 4);
const mode = (q.get('light') ?? 'reference') as 'neutral' | 'grazing' | 'reference';
const W = 1280, H = 882;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
configureBusStopShelterRenderer(renderer);
renderer.shadowMap.enabled = true;
document.body.style.margin = '0';
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aa0a4);
scene.environment = createBusStopShelterEnvironment(renderer);
const model = createBusStopShelterModel();
scene.add(model);
scene.add(createBusStopShelterLookDevLights(mode));
const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 100);
frameBusStopShelterCamera(camera, model, { margin: 1.15, azimuthDeg: az, elevationDeg: el });
renderer.render(scene, camera);
(window as any).__ready = true;
(window as any).__runtime = model.userData.sculptRuntime;
