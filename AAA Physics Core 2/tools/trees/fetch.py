"""Downloads the tree models the game's tree pictures are made from: Poly Haven scans (CC0), glTF with 2k textures,
into tools/trees/cache/<name>/ (not kept in git; about 700 MB).   python3 fetch.py [name ...]"""
import json, os, sys, urllib.request
TREES = ['island_tree_01', 'island_tree_02', 'island_tree_03', 'tree_small_02', 'jacaranda_tree', 'searsia_lucida', 'fir_sapling_medium']
HERE = os.path.dirname(os.path.abspath(__file__)); CACHE = os.path.join(HERE, 'cache')
def get(url, path=None):
    req = urllib.request.Request(url, headers={'User-Agent': 'tree-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r:
        if path is None: return r.read()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + '.part', 'wb') as f:
            while True:
                b = r.read(1 << 20)
                if not b: break
                f.write(b)
        os.replace(path + '.part', path)
for name in sys.argv[1:] or TREES:
    files = json.loads(get(f'https://api.polyhaven.com/files/{name}'))['gltf']['2k']['gltf']
    todo = [(files['url'], os.path.join(CACHE, name, name + '.gltf'), files['size'])] + [(v['url'], os.path.join(CACHE, name, k), v['size']) for k, v in files.get('include', {}).items()]
    for url, path, size in todo:
        if os.path.exists(path) and os.path.getsize(path) == size: continue
        get(url, path)
    print(name, 'ok,', round(sum(s for _, _, s in todo) / 1e6), 'MB', flush=True)
