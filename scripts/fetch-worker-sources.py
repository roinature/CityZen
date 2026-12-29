"""Download the pinned MIT Rocketbox sources into the ignored asset cache.

The worker crews by default; `crowd` as an argument fetches the sidewalk crowd's
adults and children instead (see build-crowd-rocketbox.py).
"""
import concurrent.futures
import json
import pathlib
import sys
import urllib.request

REVISION = '0943055db6ec570bcef9f2c8b41c9e5467c808f9'
ROOT = pathlib.Path(__file__).resolve().parent.parent / 'client/assets-src/rocketbox'
MODELS = ('Construction_Male_01', 'Fire_Male_01', 'Police_Male_01', 'Medical_Female_01', 'Gardener_Male_01',
          # Drivers: the cab, the bus and the delivery lorry.
          'Business_Male_02', 'Security_Male_01', 'Delivery_Male_01')
ANIMATIONS = (
    'Assets/Animations/all_animations_max_motextr_static/m_idle_breathe_01.max.fbx',
    'Assets/Animations/all_animations_max_motextr_xy/m_walk_fast_01.max.fbx',
    'Assets/Animations/all_animations_max_motextr_static/m_work_mid.max.fbx',
    'Assets/Animations/all_animations_max_motextr_static/m_cell_phone_talk_01.max.fbx',
    'Assets/Animations/all_animations_max_motextr_static/m_crouch_gestic.max.fbx',
)

# The sidewalk crowd: colour textures only, it is never seen close enough for bumps.
CROWD = (
    'Female_Adult_01', 'Female_Adult_03', 'Female_Adult_06', 'Female_Adult_08', 'Female_Adult_11', 'Female_Adult_14',
    'Male_Adult_03', 'Male_Adult_04', 'Male_Adult_06', 'Male_Adult_12', 'Male_Adult_13', 'Male_Adult_15',
    'Female_Child_01', 'Female_Child_02', 'Male_Child_01', 'Male_Child_02',
)
CROWD_ANIMATIONS = tuple(f'Assets/Animations/all_animations_max_motextr_{folder}/{who}_{clip}.max.fbx' for who in 'fm' for folder, clip in (
    ('xy', 'walk_neutral_01'), ('xy', 'walk_fast_01'),
    ('static', 'idle_neutral_01'), ('static', 'idle_look_around_01'), ('static', 'cell_phone_textmessage'),
    # Reactions to the player; the same clips are the player's own gestures (build-gestures.py).
    ('xy', 'run_neutral_01'), ('static', 'wave_01'), ('xyz' if who == 'm' else 'static', 'gestic_talk_angry_01'),
))


def download(entry):
    path = entry['path']
    target = ROOT / pathlib.PurePosixPath(path).name
    if target.exists() and target.stat().st_size == entry['size']:
        return
    temporary = target.with_suffix(target.suffix + '.download')
    urllib.request.urlretrieve(f'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/{REVISION}/{path}', temporary)
    assert temporary.stat().st_size == entry['size'], f'Incomplete download: {path}'
    temporary.replace(target)
    print(target.name, flush=True)


if __name__ == '__main__':
    crowd = 'crowd' in sys.argv[1:]
    models, animations = (CROWD, CROWD_ANIMATIONS) if crowd else (MODELS, ANIMATIONS)
    folders = ('Assets/Avatars/Adults/', 'Assets/Avatars/Children/') if crowd else ('Assets/Avatars/Professions/',)
    textures = ('_color.tga',) if crowd else ('_color.tga', '_normal.tga')
    ROOT.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(f'https://api.github.com/repos/microsoft/Microsoft-Rocketbox/git/trees/{REVISION}?recursive=1') as response:
        tree = json.load(response)['tree']
    entries = []
    for entry in tree:
        path = entry['path']
        model = path.startswith(folders) and any(f'/{name}/' in path for name in models)
        character = path.endswith('.fbx') and '_facial' not in path
        texture = path.endswith(textures)
        motion = path in animations
        if (model and (character or texture)) or motion or path == 'LICENSE.md':
            entries.append(entry)
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(download, entries))
