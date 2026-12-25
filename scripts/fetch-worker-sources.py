"""Download the pinned MIT Rocketbox worker sources into the ignored asset cache."""
import concurrent.futures
import json
import pathlib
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
    ROOT.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(f'https://api.github.com/repos/microsoft/Microsoft-Rocketbox/git/trees/{REVISION}?recursive=1') as response:
        tree = json.load(response)['tree']
    entries = []
    for entry in tree:
        path = entry['path']
        model = path.startswith('Assets/Avatars/Professions/') and any(f'/{name}/' in path for name in MODELS)
        character = path.endswith('.fbx') and '_facial' not in path
        texture = path.endswith(('_color.tga', '_normal.tga'))
        motion = path in ANIMATIONS
        if (model and (character or texture)) or motion or path == 'LICENSE.md':
            entries.append(entry)
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(download, entries))
