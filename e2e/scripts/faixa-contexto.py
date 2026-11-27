#!/usr/bin/env python3
"""Acrescenta faixa de contexto (texto) no topo de um print. Uso: python3 -I faixa-contexto.py <png> "<texto>" """
import sys, textwrap
from PIL import Image, ImageDraw, ImageFont
png, texto = sys.argv[1], sys.argv[2]
im = Image.open(png).convert("RGB")
try:
    fonte = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
except OSError:
    fonte = ImageFont.load_default()
cols = max(40, im.width // 9)
linhas = textwrap.wrap(texto, cols)
alt = 12 + 22 * len(linhas)
out = Image.new("RGB", (im.width, im.height + alt), "#e8edf3")
d = ImageDraw.Draw(out)
for i, l in enumerate(linhas):
    d.text((8, 8 + 22 * i), l, fill="#111", font=fonte)
out.paste(im, (0, alt))
out.save(png)
