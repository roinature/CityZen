"""Download pinned USD layers and licenses only, without multi-GB RTX textures.
Usage: python3 scripts/download-nvidia-assets.py /tmp/cityzen-simready
"""
import concurrent.futures
import json
import pathlib
import sys
import urllib.request

REVISION = '99bb6c7c1247ff3a1f63e484996336e9e35b9cf8'
ASSETS = ['bin_waste_a01', 'crate_black_a02', 'pallet_wood_recycled_a05']
root = pathlib.Path(sys.argv[1]); root.mkdir(parents=True, exist_ok=True)
(root / 'revision').write_text(REVISION)

def download(name):
    url = f'https://huggingface.co/api/datasets/nvidia/simready-assets/tree/{REVISION}/{name}?recursive=true'
    with urllib.request.urlopen(url, timeout=60) as response: files = json.load(response)
    for entry in files:
        path = entry['path']
        if entry['type'] != 'file' or not path.endswith(('.usd', '.usda', '.txt')) or '/source_assets/' in path: continue
        target = root / path; target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists() and target.stat().st_size == entry['size']: continue
        urllib.request.urlretrieve(f'https://huggingface.co/datasets/nvidia/simready-assets/resolve/{REVISION}/{path}', target)
    print(f'Downloaded {name}')

with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool: list(pool.map(download, ASSETS))
