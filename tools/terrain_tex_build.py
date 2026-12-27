"""Terrain texture sets for the ground shader: albedo + OpenGL normal map per set, 1024 px JPEG, tileable.
Sources: Poly Haven (CC0) rocky_terrain_02, rocks_ground_02, park_sand, forest_floor, mud_forest. Snow is made from
park_sand (its fine-grain normal, a cold near-white albedo); no other source is needed.
    python3 tools/terrain_tex_build.py <dir with the unzipped Poly Haven folders>  ->  public/kits/terrain/<set>_c.jpg, _n.jpg
"""
import sys, os, glob
from PIL import Image, ImageOps, ImageEnhance
SRC = sys.argv[1]
OUT = 'public/kits/terrain'
os.makedirs(OUT, exist_ok=True)
SETS = {'rock': 'rocky_terrain_02', 'stones': 'rocks_ground_02', 'sand': 'park_sand', 'forest': 'forest_floor', 'mud': 'mud_forest'}
def find(name, kind):
    pats = {'c': ['*_diff_*', '*_col_*'], 'n': ['*_nor_gl_*']}[kind]
    for p in pats:
        g = glob.glob(os.path.join(SRC, name + '*', 'textures', p))
        if g: return g[0]
    raise SystemExit(f'missing {name} {kind}')
for k, name in SETS.items():
    for kind in 'cn':
        im = Image.open(find(name, kind)).convert('RGB').resize((1024, 1024), Image.LANCZOS)
        im.save(f'{OUT}/{k}_{kind}.jpg', quality=82, optimize=True)
        print(k, kind, os.path.getsize(f'{OUT}/{k}_{kind}.jpg'))
# snow: sand's grain, cold white
s = Image.open(f'{OUT}/sand_c.jpg').convert('L')
s = ImageEnhance.Contrast(s).enhance(0.45)
s = ImageOps.colorize(s, black=(176, 190, 206), white=(250, 252, 255))
s.save(f'{OUT}/snow_c.jpg', quality=82, optimize=True)
Image.open(f'{OUT}/sand_n.jpg').save(f'{OUT}/snow_n.jpg', quality=82, optimize=True)
open(f'{OUT}/CREDITS.txt', 'w').write('Poly Haven (CC0): rocky_terrain_02, rocks_ground_02, park_sand, forest_floor, mud_forest. snow_* derived from park_sand.\n')
print('ok')
