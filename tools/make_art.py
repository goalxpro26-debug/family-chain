#!/usr/bin/env python3
"""Family Chain - all art drawn in code with PIL. No AI images, no
downloads. Woodcut flat art, ONLY earth colors: terracotta, ochre,
deep green, cream, brown, with dark brown woodcut outlines. Toko
Senja, a supermarket in Java at closing time: dusk light pools,
shelves of goods, a family chain of shoppers in varied earth-tone
clothes, a rival family in deep green. PIL y is down; the game uses
GUI coords (y up).
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.join(os.path.dirname(HERE), "art")
os.makedirs(ART, exist_ok=True)

rng = random.Random(20261208)

CREAM = (242, 230, 203, 255)
CREAM_D = (226, 210, 178, 255)
TERRA = (198, 96, 48, 255)
TERRA_D = (158, 68, 30, 255)
OCHRE = (217, 153, 46, 255)
OCHRE_D = (180, 120, 30, 255)
GREEN = (64, 112, 52, 255)
GREEN_D = (44, 80, 36, 255)
GREEN_L = (110, 150, 80, 255)
BROWN = (88, 60, 38, 255)
BROWN_D = (58, 38, 22, 255)
TAN = (214, 190, 150, 255)
TAN_D = (192, 164, 122, 255)
SKIN = (222, 178, 134, 255)
SKIN_D = (198, 152, 108, 255)
HAIR = (52, 36, 22, 255)
OUT = (40, 28, 18, 255)
WHITE = (250, 246, 236, 255)
GOLD = (232, 178, 60, 255)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def save(img, name):
    p = os.path.join(ART, name)
    img.save(p, "PNG")
    print("wrote", p, img.size)


def circle(d, cx, cy, r, fill, outline=None, width=1):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill,
              outline=outline, width=width)


def rrect(d, box, rad, fill, outline=None, width=1):
    d.rounded_rectangle(box, radius=rad, fill=fill, outline=outline, width=width)


def hatch(d, x0, y0, x1, y1, step=7, fill=BROWN_D):
    """Woodcut hatch lines across a region."""
    for x in range(x0, x1, step):
        d.line([(x, y0), (x + (y1 - y0) // 2, y1)], fill=fill, width=1)


def background():
    # Toko Senja interior at dusk: warm cream plaster wall, dusk
    # ochre glow through high windows at the edges, a painted sign
    # nowhere (the right wall stays clear for the HUD), dark skirting
    # at the bottom.
    W, H = 1136, 640
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, 'RGBA')
    # Wall: cream with a gentle vertical gradient to warm ochre up top.
    for y in range(H):
        t = y / H
        c = tuple(int(CREAM[i] + (OCHRE[i] - CREAM[i]) * (1 - t) * 0.22)
                  for i in range(3))
        d.line([(0, y), (W, y)], fill=c + (255,))
    # High windows: dusk ochre rectangles with dark frames, top strip.
    # Only at the far edges: the centre top stays clear cream for the
    # FAMILY CHAIN title, and the right wall stays clear for the HUD.
    for x0 in (30, 950):
        rrect(d, [x0, 18, x0 + 150, 74], 4, OCHRE, OUT, 3)
        d.line([(x0 + 75, 18), (x0 + 75, 74)], fill=OUT, width=3)
        d.line([(x0, 46), (x0 + 150, 46)], fill=OUT, width=3)
        # Sun low in the first window.
        if x0 == 30:
            circle(d, x0 + 110, 56, 12, TERRA, OUT, 2)
    # Warm light pools on the wall at the edges only (soft glow, no
    # hard shapes behind the title or the HUD text).
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for x in (105, 1030):
        for r in range(90, 0, -1):
            a = int(26 * (1 - r / 90))
            gd.ellipse([x - r, 150 - r, x + r, 150 + r],
                       fill=(232, 178, 60, a))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)
    # No sign or shelf decor on the right wall: the play HUD (chain,
    # score, rival, hints) lives there and any art behind it collides
    # with the text. The shop name stays in the title subtitle.
    # Woodcut hatch band across the middle of the wall.
    for x in range(0, W, 26):
        d.line([(x, 430), (x + 12, 442)], fill=BROWN_D, width=2)
    # Skirting + floor line at the bottom.
    d.rectangle([0, 596, W, 640], fill=BROWN, outline=OUT, width=2)
    d.line([(0, 596), (W, 596)], fill=OUT, width=3)
    for x in range(20, W, 64):
        d.line([(x, 606), (x + 10, 630)], fill=BROWN_D, width=2)
    save(img, "background.png")


def floor():
    # Shop floor: 18x10 checker of tan tiles with grout lines and a
    # faint woodcut hatch on alternating tiles.
    W, H = 864, 480
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for gy in range(10):
        for gx in range(18):
            c = TAN if (gx + gy) % 2 == 0 else TAN_D
            d.rectangle([gx * 48, gy * 48, gx * 48 + 48, gy * 48 + 48],
                        fill=c)
            if (gx + gy) % 2 == 0:
                d.line([(gx * 48 + 8, gy * 48 + 40),
                        (gx * 48 + 40, gy * 48 + 8)],
                       fill=(176, 148, 106, 255), width=1)
    # Grout lines.
    for gx in range(19):
        d.line([(gx * 48, 0), (gx * 48, H)], fill=(150, 122, 84, 255), width=2)
    for gy in range(11):
        d.line([(0, gy * 48), (W, gy * 48)], fill=(150, 122, 84, 255), width=2)
    # Warm dusk light pools, like sun through the windows.
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for cx, cy in [(180, 120), (560, 300), (760, 90)]:
        for r in range(130, 0, -1):
            a = int(22 * (1 - r / 130))
            gd.ellipse([cx - r, cy - r, cx + r, cy + r],
                       fill=(232, 178, 60, a))
    img = Image.alpha_composite(img, glow)
    save(img, "floor.png")


def title():
    # Stacked words: FAMILY over CHAIN, terracotta with a dark
    # outline and woodcut cuts across the letter band.
    W, H = 560, 130
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, 58)
    for i, (line, fill) in enumerate([("FAMILY", TERRA), ("CHAIN", OCHRE)]):
        y = 4 + i * 62
        bb = d.textbbox((0, 0), line, font=font, stroke_width=5)
        tw = bb[2] - bb[0]
        x = (W - tw) / 2
        d.text((x, y), line, font=font, fill=fill,
               stroke_width=5, stroke_fill=OUT)
        for gy in (y + 22, y + 38):
            cut = img.crop((0, max(0, y - 4), W, max(1, y))).resize((W, 3))
            img.paste(cut, (0, gy))
    save(img, "title.png")


def _person(img, d, cx, cy, s, shirt, hair_style, facing_right=True):
    """A woodcut shopper, s = overall size, facing right."""
    # Body: shirt with an apron front.
    rrect(d, [cx - s * 0.30, cy - s * 0.05, cx + s * 0.30, cy + s * 0.42],
          8, shirt, OUT, 3)
    rrect(d, [cx - s * 0.18, cy + s * 0.02, cx + s * 0.18, cy + s * 0.42],
          5, CREAM, OUT, 2)
    # Head.
    circle(d, cx, cy - s * 0.24, s * 0.26, SKIN, OUT, 3)
    # Hair by style.
    if hair_style == "bun":
        circle(d, cx, cy - s * 0.44, s * 0.12, HAIR, OUT, 2)
        d.pieslice([cx - s * 0.26, cy - s * 0.50, cx + s * 0.26, cy - s * 0.10],
                   180, 360, fill=HAIR)
    elif hair_style == "cap":
        d.pieslice([cx - s * 0.26, cy - s * 0.50, cx + s * 0.26, cy - s * 0.10],
                   180, 360, fill=GREEN)
        d.rectangle([cx - s * 0.26, cy - s * 0.28, cx + s * 0.26, cy - s * 0.20],
                    fill=GREEN_D, outline=OUT, width=2)
    elif hair_style == "scarf":
        d.pieslice([cx - s * 0.28, cy - s * 0.52, cx + s * 0.28, cy - s * 0.08],
                   180, 360, fill=OCHRE)
        d.polygon([(cx - s * 0.28, cy - s * 0.20), (cx + s * 0.28, cy - s * 0.20),
                   (cx + s * 0.20, cy + s * 0.02), (cx - s * 0.20, cy + s * 0.02)],
                  fill=OCHRE_D, outline=OUT)
    elif hair_style == "hat":
        d.ellipse([cx - s * 0.34, cy - s * 0.38, cx + s * 0.34, cy - s * 0.24],
                  fill=GREEN_D, outline=OUT, width=2)
        d.pieslice([cx - s * 0.22, cy - s * 0.52, cx + s * 0.22, cy - s * 0.22],
                   180, 360, fill=GREEN_D, outline=OUT, width=2)
    else:  # short hair
        d.pieslice([cx - s * 0.26, cy - s * 0.50, cx + s * 0.26, cy - s * 0.12],
                   180, 360, fill=HAIR)
    # Face: two dot eyes and a smile, turned right.
    ex = cx + s * 0.08 if facing_right else cx - s * 0.08
    circle(d, ex, cy - s * 0.26, s * 0.035, OUT)
    circle(d, ex + s * 0.12, cy - s * 0.26, s * 0.035, OUT)
    d.arc([cx + s * 0.02, cy - s * 0.18, cx + s * 0.20, cy - s * 0.06],
          20, 160, fill=OUT, width=2)
    # One arm pointing forward (right).
    d.line([(cx + s * 0.28, cy + s * 0.05), (cx + s * 0.46, cy - s * 0.02)],
           fill=shirt, width=int(s * 0.09))
    circle(d, cx + s * 0.46, cy - s * 0.02, s * 0.07, SKIN, OUT, 2)


def parent():
    S = 128
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    _person(img, d, 64, 64, 96, TERRA, "bun")
    save(img, "parent.png")


def member(name, shirt, hair):
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    _person(img, d, 48, 48, 72, shirt, hair)
    save(img, name + ".png")


def rival():
    S = 128
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    _person(img, d, 64, 64, 96, GREEN, "hat")
    save(img, "rival.png")


def rival_member():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    _person(img, d, 48, 48, 72, GREEN_L, "cap")
    save(img, "rival_member.png")


def item_apple():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    circle(d, 48, 56, 30, TERRA, OUT, 3)
    d.line([(48, 28), (48, 18)], fill=BROWN, width=5)
    d.ellipse([50, 14, 74, 30], fill=GREEN, outline=OUT, width=2)
    d.arc([28, 40, 46, 62], 200, 320, fill=(232, 150, 110, 255), width=5)
    save(img, "item_apple.png")


def item_bread():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([12, 34, 84, 70], fill=OCHRE, outline=OUT, width=3)
    d.ellipse([20, 30, 76, 52], fill=(232, 178, 90, 255), outline=OUT, width=2)
    for x in (34, 48, 62):
        d.line([(x, 34), (x + 6, 46)], fill=OCHRE_D, width=3)
    save(img, "item_bread.png")


def item_milk():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(30, 34), (66, 34), (60, 14), (36, 14)], fill=GREEN,
              outline=OUT)
    rrect(d, [28, 34, 68, 82], 4, CREAM, OUT, 3)
    d.rectangle([40, 52, 56, 68], fill=GREEN, outline=OUT, width=2)
    d.line([(32, 40), (64, 40)], fill=OUT, width=2)
    save(img, "item_milk.png")


def item_rice():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(30, 80), (28, 44), (36, 30), (60, 30), (68, 44),
               (66, 80)], fill=TAN, outline=OUT)
    d.ellipse([36, 18, 60, 34], fill=BROWN, outline=OUT, width=2)
    d.line([(48, 30), (48, 20)], fill=BROWN, width=4)
    d.text((38, 52), "R", font=ImageFont.truetype(FONT, 22),
           fill=TERRA_D, stroke_width=1, stroke_fill=OUT)
    save(img, "item_rice.png")


def item_egg():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # A small basket with three eggs.
    d.polygon([(18, 56), (78, 56), (70, 82), (26, 82)], fill=BROWN,
              outline=OUT)
    for x in (28, 42, 56):
        d.line([(x, 58), (x, 80)], fill=BROWN_D, width=2)
    for cx in (34, 50, 64):
        d.ellipse([cx - 9, 36, cx + 9, 58], fill=CREAM, outline=OUT, width=2)
    save(img, "item_egg.png")


def item_fish():
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(14, 48), (34, 28), (66, 28), (82, 48), (66, 68),
               (34, 68)], fill=OCHRE, outline=OUT)
    d.polygon([(14, 48), (26, 36), (26, 60)], fill=OCHRE_D, outline=OUT)
    circle(d, 62, 44, 4, OUT)
    d.line([(40, 48), (58, 48)], fill=OUT, width=2)
    d.line([(34, 36), (46, 44)], fill=OUT, width=2)
    d.line([(34, 60), (46, 52)], fill=OUT, width=2)
    save(img, "item_fish.png")


def shelf():
    # A shelf unit with goods: brown frame, two shelves of jars and
    # boxes in earth tones.
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rrect(d, [8, 6, 88, 90], 4, BROWN, OUT, 3)
    rrect(d, [12, 10, 84, 42], 2, TAN_D, OUT, 2)
    rrect(d, [12, 50, 84, 86], 2, TAN_D, OUT, 2)
    # Goods, top shelf.
    for jx, jc in [(16, TERRA), (34, OCHRE), (52, GREEN), (68, TERRA_D)]:
        rrect(d, [jx, 22, jx + 13, 40], 2, jc, OUT, 2)
    # Goods, bottom shelf.
    for jx, jc in [(16, OCHRE), (34, GREEN), (52, TERRA), (68, OCHRE_D)]:
        rrect(d, [jx, 60, jx + 13, 82], 2, jc, OUT, 2)
    # Woodcut hatch on the frame.
    hatch(d, 8, 88, 88, 90, step=9)
    save(img, "shelf.png")


def trolley():
    W, H = 128, 96
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # Basket: wireframe in brown with goods inside.
    d.polygon([(16, 20), (108, 20), (96, 62), (28, 62)], fill=(0, 0, 0, 0),
              outline=BROWN)
    for x in range(24, 104, 12):
        d.line([(x, 22), (x - 4, 60)], fill=BROWN, width=2)
    d.line([(16, 38), (104, 38)], fill=BROWN, width=2)
    circle(d, 40, 34, 10, TERRA, OUT, 2)
    circle(d, 62, 34, 10, OCHRE, OUT, 2)
    circle(d, 84, 34, 10, GREEN, OUT, 2)
    # Handle + legs + wheels.
    d.line([(108, 20), (122, 10)], fill=BROWN, width=5)
    d.line([(28, 62), (24, 84)], fill=BROWN, width=4)
    d.line([(96, 62), (100, 84)], fill=BROWN, width=4)
    circle(d, 24, 88, 7, OUT)
    circle(d, 100, 88, 7, OUT)
    save(img, "trolley.png")


def star():
    img = Image.new("RGBA", (72, 72), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy, r1, r2 = 36, 36, 32, 13
    pts = []
    for i in range(10):
        r = r1 if i % 2 == 0 else r2
        a = -math.pi / 2 + i * math.pi / 5
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon(pts, fill=GOLD, outline=OUT)
    save(img, "star.png")


def lock():
    img = Image.new("RGBA", (40, 52), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.arc([10, 4, 30, 26], 180, 360, fill=CREAM, width=5)
    rrect(d, [6, 22, 34, 48], 5, CREAM, OUT, 2)
    circle(d, 20, 33, 4, OUT)
    d.rectangle([18, 33, 22, 42], fill=OUT)
    save(img, "lock.png")


def particle():
    img = Image.new("RGBA", (20, 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    circle(d, 10, 10, 8, CREAM)
    circle(d, 10, 10, 4, GOLD)
    save(img, "particle.png")


if __name__ == "__main__":
    background()
    floor()
    title()
    parent()
    member("member_a", OCHRE, "cap")
    member("member_b", GREEN, "scarf")
    member("member_c", CREAM_D, "short")
    rival()
    rival_member()
    item_apple()
    item_bread()
    item_milk()
    item_rice()
    item_egg()
    item_fish()
    shelf()
    trolley()
    star()
    lock()
    particle()
    print("art done")
