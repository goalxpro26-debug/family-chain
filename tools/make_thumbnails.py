#!/usr/bin/env python3
"""Family Chain - GD thumbnails from real gameplay screenshots.
Rules enforced: JPG only; exact sizes 512x384 / 512x512 / 200x120 /
1280x720 / 1280x550; no squeezing (crops match target aspect exactly);
200x120 and 1280x550 have NO text, logo, or buttons; main sizes carry
the large bold FAMILY CHAIN title (stacked words, as in-game); no IP
(all original art).
Usage: python3 tools/make_thumbnails.py [source.png]
Default source: verify/03-play.png (mid-play, level 1: the parent
chain, shelves, groceries and the rival family on the board).
Layout (page coords, PNG y down = 640 - GUI y): top bar y 0-48
(dark), board x 60-924, y 60-540 (18x10 cells, 48px each); right
panel x 924-1136 (HUD text + D-pad, avoided in every crop).
The 512 sizes crop the board only and end above the bottom edge;
their titles sit over the dark shelf row at the top of the crop.
The wide sizes: 1280x720 is the title screen (FAMILY CHAIN title
already rendered in-game); 1280x550 is a horizontal band through
the middle of the board (shelves, chain and groceries inside, no
buttons anywhere).
"""
import sys
import os
from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)


def crop_exact(im, box, tw, th):
    """Crop `box` (x0,y0,x1,y1) adjusted to exactly tw:th aspect, centred."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    want = tw / th
    if w / h > want:
        nw = int(h * want)
        cx = (x0 + x1) // 2
        x0, x1 = cx - nw // 2, cx + nw // 2
    else:
        nh = int(w / want)
        cy = (y0 + y1) // 2
        y0, y1 = cy - nh // 2, cy + nh // 2
    return im.crop((x0, y0, x1, y1)).resize((tw, th), Image.LANCZOS)


def add_title(im, lines, y_frac, scale=1.0):
    """Large bold title, stacked words: terracotta + ochre letters
    with a dark outline and two thin horizontal cuts across the
    letter band, centred (the game's woodcut title treatment)."""
    d = ImageDraw.Draw(im)
    W, H = im.size
    fs = int(W * 0.115 * scale)
    font = ImageFont.truetype(FONT, fs)
    fills = [(196, 82, 41), (217, 153, 38)]
    while True:
        widths = [d.textbbox((0, 0), ln, font=font,
                             stroke_width=max(2, fs // 12))[2] for ln in lines]
        if max(widths) <= int(W * 0.92) or fs <= 10:
            break
        fs = int(fs * 0.92)
        font = ImageFont.truetype(FONT, fs)
    lh = int(fs * 1.25)
    total = lh * len(lines)
    y = int(H * y_frac - total / 2)
    for i, line in enumerate(lines):
        bb = d.textbbox((0, 0), line, font=font, stroke_width=max(2, fs // 12))
        tw = bb[2] - bb[0]
        x = (W - tw) / 2
        d.text((x, y), line, font=font, fill=fills[i % len(fills)],
               stroke_width=max(2, fs // 12), stroke_fill=(24, 16, 10))
        # Stencil cuts across the letter band (sample the backdrop
        # colour from just above the text so the cuts blend in).
        for gy in (y + int(fs * 0.38), y + int(fs * 0.62)):
            cut = im.crop((0, max(0, y - 6), W, max(1, y - 2))).resize((W, 3))
            im.paste(cut, (0, gy))
        y += lh
    return im


def save(im, path):
    im.convert('RGB').save(path, 'JPEG', quality=90)
    print('wrote', path, im.size)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        PROJ, 'verify', '03-play.png')
    im = Image.open(src).convert('RGB')
    out = os.path.join(PROJ, 'dist', 'gd-upload')
    os.makedirs(out, exist_ok=True)
    jobs = [
        # Board centre (shelves, chain, groceries, rival). Title sits
        # over the dark shelf row at the top of the crop. Box is
        # adjusted to exactly 4:3 by crop_exact.
        ('thumbnail_512x384.jpg', (60, 60, 924, 540), 512, 384,
         ['FAMILY', 'CHAIN'], 0.16, 0.7, None),
        # Board + margin above and below, exact 1:1. Title lower
        # (y_frac 0.22): at 0.13 the FAMILY line clipped the top edge.
        ('thumbnail_512x512.jpg', (60, 40, 924, 540), 512, 512,
         ['FAMILY', 'CHAIN'], 0.22, 0.55, None),
        # Board band, no text: the middle shelf rows + the chain and
        # groceries (the full-board band is mostly empty floor).
        ('thumbnail_200x120.jpg', (60, 250, 924, 540), 200, 120,
         None, 0, 1.0, None),
        # Title screen: the big FAMILY CHAIN title is already rendered
        # in-game over the cream wall, so no added title is needed.
        ('thumbnail_1280x720.jpg', (0, 0, 1136, 640), 1280, 720,
         None, 0, 1.0, 'verify/01-title.png'),
        # Horizontal band through the middle of the board, no title:
        # shelves, chain and groceries inside, no buttons anywhere.
        ('thumbnail_1280x550.jpg', (60, 140, 924, 511), 1280, 550,
         None, 0, 1.0, None),
    ]
    for name, box, tw, th, title, y_frac, scale, srcname in jobs:
        sim = Image.open(os.path.join(PROJ, srcname)).convert('RGB') \
            if srcname else im
        img = crop_exact(sim, box, tw, th)
        if title:
            img = add_title(img, title, y_frac, scale=scale)
        save(img, os.path.join(out, name))


if __name__ == '__main__':
    main()
