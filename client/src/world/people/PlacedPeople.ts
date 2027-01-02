import * as THREE from 'three';
import { createFigure, disposeFigure, dress, setFrame, type ClipData, type Figure, type Outfit, type People } from './PeopleFigures.js';

/** Someone who is put where they are, instead of walking the streets. */
export interface PlacedPerson {
  /** Their figure, by its place in the pack, and their clothes. */
  figure: number;
  outfit: Outfit;
  clip: ClipData;
  /** Where they are in their clip, 0 to 1. */
  phase: number;
  matrix: THREE.Matrix4;
}

/** Draws whoever it is given each frame: in full detail near the camera, and as light figures beyond. */
export class PlacedPeople {
  private near: Figure[] = [];
  private far: Figure[] = [];

  constructor(private readonly group: THREE.Group, private readonly people: People, private readonly name: string, private readonly nearDistance: number) {}

  /** `eye` is the camera in the group's frame. */
  draw(everyone: readonly PlacedPerson[], eye: THREE.Vector3): void {
    const sorted = [new Map<number, PlacedPerson[]>(), new Map<number, PlacedPerson[]>()];
    for (const person of everyone) {
      const e = person.matrix.elements;
      const list = sorted[(e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2 < this.nearDistance ** 2 ? 0 : 1];
      const same = list.get(person.figure);
      if (same) same.push(person); else list.set(person.figure, [person]);
    }
    for (const [figures, lists] of [[this.near, sorted[0]], [this.far, sorted[1]]] as const) {
      this.people.data.figures.forEach((_, i) => {
        const list = lists.get(i);
        if (!list) {
          if (figures[i]) figures[i].mesh.visible = false;
          return;
        }
        const figure = this.room(figures, i, list.length);
        list.forEach((person, n) => {
          figure.mesh.setMatrixAt(n, person.matrix);
          setFrame(figure.attributes.frame, n, person.clip, person.phase);
          dress(figure, n, person.outfit);
        });
        figure.mesh.count = list.length;
        figure.mesh.visible = true;
        for (const attribute of [figure.mesh.instanceMatrix, ...Object.values(figure.attributes)]) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, list.length * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      });
    }
  }

  /** Figure `i`, made again larger when it is too small for `count` people. */
  private room(figures: Figure[], i: number, count: number): Figure {
    const last = figures[i];
    if (last && last.mesh.instanceMatrix.count >= count) return last;
    if (last) disposeFigure(last);
    const low = figures === this.far, made = createFigure(this.people, i, Math.max(8, Math.ceil(count * 1.5)), undefined, low);
    made.mesh.name = `${this.name}-${low ? 'far' : 'near'}-${this.people.data.figures[i].name}`;
    made.mesh.receiveShadow = true;
    this.group.add(made.mesh);
    return figures[i] = made;
  }

  dispose(): void {
    for (const figure of [...this.near, ...this.far]) if (figure) disposeFigure(figure);
    this.near = [];
    this.far = [];
  }
}
