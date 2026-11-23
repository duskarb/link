"""Draws the [lakuna] wordmark as one SVG path, from the site's own typeface.

The letters are Overused Grotesk (public/fonts) at the given weight, each kept centred where the
original weight-400 drawing put it; the brackets are drawn bars as thick as the letters' stems.
Prints the path for the logo's viewBox "-20 -780 4261 870".

    python3 scripts/wordmark.py 600
Needs fontTools and brotli (pip install fonttools brotli).
"""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

FONT = Path(__file__).resolve().parent.parent / "public/fonts/OverusedGrotesk-VF.woff2"
# Where the weight-400 drawing put each letter (its origin, in font units) and how wide it was.
LETTERS = [("l", 321, 203), ("a", 674, 522), ("k", 1346, 496), ("u", 1992, 539), ("n", 2681, 547), ("a", 3378, 522)]
TOP, BOTTOM, ARM, LEFT, RIGHT = -760, 70, 130, 0, 4221


def wordmark(weight):
    font = instancer.instantiateVariableFont(TTFont(FONT), {"wght": weight})
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    bounds = BoundsPen(glyphs)
    glyphs[cmap[ord("l")]].draw(bounds)
    stem = round(bounds.bounds[2] - bounds.bounds[0])

    pen = SVGPathPen(glyphs, ntos=lambda v: ("%.1f" % v).rstrip("0").rstrip("."))
    # Brackets: a bar and two arms, as thick as a stem; the arms reach as far past the bar as before.
    reach = ARM - 91
    for x, side in ((LEFT, 1), (RIGHT, -1)):
        bar = x if side == 1 else x - stem
        arm = x if side == 1 else x - stem - reach
        pen._commands += [
            f"M{bar} {TOP}h{stem}v{BOTTOM - TOP}h{-stem}z",
            f"M{arm} {TOP}h{stem + reach}v{stem}h{-(stem + reach)}z",
            f"M{arm} {BOTTOM - stem}h{stem + reach}v{stem}h{-(stem + reach)}z",
        ]
    for char, origin, width in LETTERS:
        glyph = glyphs[cmap[ord(char)]]
        x = origin + width / 2 - glyph.width / 2
        glyph.draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
    return pen.getCommands()


if __name__ == "__main__":
    print(wordmark(int(sys.argv[1]) if len(sys.argv) > 1 else 400))
