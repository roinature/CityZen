#!/usr/bin/env python3
"""Builds models/pascal-items/basket-hoop/model.glb from basket-hoop.pipe with Bob.

Keeps the Pascal piece's structure: one node, toy_010, with a primitive per slot_* material.
Run from the repository root: python3 scripts/build-basket-hoop.py  (BOB=path to override)
"""
import json
import os
import struct
import subprocess
import tempfile
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent / 'client/public/models/pascal-items/basket-hoop'

# (Bob part, material slot, Pascal preset, linear base colour, roughness, metallic)
SLOTS = [
    ('hoop', 'slot_hoop', 'library:preset-terracotta', (0.6828, 0.1123, 0.0452), 0.4, 0.3),
    ('backboard', 'slot_backboard', 'library:preset-white', (0.8, 0.8, 0.8), 0.3, 0.0),
    ('pole', 'slot_pole', 'library:preset-charcoal', (0.0916, 0.3264, 0.8), 0.38, 0.45),
    ('base', 'slot_base', 'library:preset-nearblack', (0.8, 0.8, 0.8), 0.8, 0.0),
]


def read_glb(path):
    data = path.read_bytes()
    length = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + length]), data[28 + length:]


def write_glb(path, gltf, binary):
    text = json.dumps(gltf, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    binary += b'\0' * (-len(binary) % 4)
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(binary))
                     + struct.pack('<II', len(text), 0x4E4F534A) + text
                     + struct.pack('<II', len(binary), 0x004E4942) + binary)


def main():
    bob = os.environ.get('BOB', 'bob')
    with tempfile.TemporaryDirectory() as temp:
        raw = Path(temp) / 'parts.glb'
        subprocess.run([bob, 'eval', str(FOLDER / 'basket-hoop.pipe'), '-q', '--scene', '--out', str(raw)], check=True)
        gltf, binary = read_glb(raw)

    nodes = {node['name']: node for node in gltf['nodes']}
    assert sorted(nodes) == sorted(slot[0] for slot in SLOTS), f'unexpected nodes: {sorted(nodes)}'
    primitives, materials = [], []
    for part, name, preset, colour, roughness, metallic in SLOTS:
        node = nodes[part]
        assert not {'translation', 'rotation', 'scale', 'matrix'} & node.keys(), f'{part} has a transform'
        parts = gltf['meshes'][node['mesh']]['primitives']
        assert len(parts) == 1, f'{part} has {len(parts)} primitives'
        primitives.append({**parts[0], 'material': len(materials)})
        materials.append({
            'name': name, 'extras': {'pascal_material': preset}, 'doubleSided': True,
            'pbrMetallicRoughness': {'baseColorFactor': [*colour, 1], 'roughnessFactor': roughness, 'metallicFactor': metallic},
        })
    gltf.update(nodes=[{'name': 'toy_010', 'mesh': 0}], meshes=[{'name': 'Mesh.231', 'primitives': primitives}],
                materials=materials, scenes=[{'nodes': [0]}], scene=0)
    write_glb(FOLDER / 'model.glb', gltf, binary)
    triangles = sum(gltf['accessors'][p['indices']]['count'] // 3 for p in primitives)
    print(f'model.glb: {triangles} triangles, {(FOLDER / "model.glb").stat().st_size} bytes')


if __name__ == '__main__':
    main()
