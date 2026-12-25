"""v464: wszystkie pliki logo z jednego rysunku wektorowego icons/logo.svg.
Uruchomienie: python3 scripts/build-logo.py (potrzebne: cairosvg, pillow).
Wysokość znaku = ułamek pola. Android pokazuje ikonę maskable na starcie w polu 288 dp i przycina do koła 192 dp,
więc 0.62 daje znak 179 dp, tyle samo co ekran ładowania (#boot-cover w index.html) i ekrany startowe iPhone'a."""
import io, os, re
import cairosvg
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ICONS = os.path.join(ROOT, 'icons')
BG = '#0f1419'
CX, CY, H = 380, 496, 1000  # środek najmniejszego okręgu obejmującego znak
SRC = open(os.path.join(ICONS, 'logo.svg'), encoding='utf-8').read()
INNER = re.search(r'<svg[^>]*>(.*)</svg>', SRC, re.S)[1]
BOOT = 288

def field(k, w, h, bg=None):
    rect = f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">{rect}'
            f'<g transform="translate({w / 2 - CX * k:.2f} {h / 2 - CY * k:.2f}) scale({k:.5f})">{INNER}</g></svg>')

def image(svg, width):
    return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode(), output_width=width))).convert('RGBA')

def save(name, part, size, bg=None):
    img = image(field(part * 1000 / H, 1000, 1000, bg), size)
    (img.convert('RGB') if bg else img).save(os.path.join(ICONS, name))
    return img

for n in (192, 512):
    save(f'icon-{n}.png', .82, n, BG)
    save(f'icon-maskable-{n}.png', .62, n, BG)
save('icon-180.png', .76, 180, BG)       # iPhone: pełne tło, rogi zaokrągla system
save('logo-mark.png', .96, 176)          # górny pasek
save('logo-hero.png', .96, 512)          # powitanie, logowanie, zaproszenia
image(SRC, 813).save(os.path.join(ICONS, 'logo-shuttle.png'))  # podpis na zrzutach
small = [save(f'icon-{n}.png', .98, n) for n in (16, 32)]
big = image(field(.98, 1000, 1000), 48)
big.save(os.path.join(ROOT, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)], append_images=small)

# ekrany startowe iPhone'a i iPada: szerokość, wysokość, gęstość
PHONES = [(320, 568, 2), (375, 667, 2), (414, 736, 3), (375, 812, 3), (414, 896, 2), (414, 896, 3), (390, 844, 3), (393, 852, 3),
          (402, 874, 3), (420, 912, 3), (428, 926, 3), (430, 932, 3), (440, 956, 3)]
PADS = [(744, 1133, 2), (768, 1024, 2), (810, 1080, 2), (820, 1180, 2), (834, 1112, 2), (834, 1194, 2), (834, 1210, 2), (1024, 1366, 2), (1032, 1376, 2)]
os.makedirs(os.path.join(ICONS, 'ios'), exist_ok=True)
links = []
for w, h, d in PHONES + PADS:
    for o in ('portrait', 'landscape') if (w, h, d) in PADS else ('portrait',):
        W, HH = (w, h) if o == 'portrait' else (h, w)
        name = f'start-{W * d}x{HH * d}.png'
        image(field(.62 * BOOT / H, W, HH, BG), W * d).convert('RGB').quantize(128, dither=Image.Dither.NONE).save(os.path.join(ICONS, 'ios', name))
        links.append(f'  <link rel="apple-touch-startup-image" href="icons/ios/{name}?v=464" media="(device-width: {w}px) and (device-height: {h}px) and (-webkit-device-pixel-ratio: {d}) and (orientation: {o})">')
print('\n'.join(links))
k = .62 * BOOT / H
open(os.path.join('/tmp', 'boot.svg'), 'w').write(field(k, BOOT, BOOT))
