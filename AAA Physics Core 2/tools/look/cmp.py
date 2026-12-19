# Two folders of pictures from tools/look/stills.mjs, compared picture by picture: are they the same pixels?
#   /opt/homebrew/bin/python3.13 tools/look/cmp.py <folder a> <folder b>
import sys, os
from PIL import Image, ImageChops, ImageStat
a, b = sys.argv[1], sys.argv[2]
for f in sorted(os.listdir(a)):
    if not os.path.exists(b + '/' + f): continue
    d = ImageChops.difference(Image.open(a + '/' + f).convert('RGB'), Image.open(b + '/' + f).convert('RGB')); h = d.convert('L').histogram()
    print(f, 'mean difference', round(sum(ImageStat.Stat(d).mean) / 3, 3), '| pixels differing by more than 8 of 255:', sum(h[9:]), '| worst', max(i for i, v in enumerate(h) if v))
