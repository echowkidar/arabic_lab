import os, pathlib, random, math
ROOT = pathlib.Path(__file__).resolve().parents[3]
PRES = ROOT / 'presentation'
CACHE = PRES / '.cache' / 'demo'
CABINS = PRES / 'public' / 'cabins'
UI = PRES / 'public' / 'ui'
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
for d in (CACHE / 'tmp', CABINS, UI):
    d.mkdir(parents=True, exist_ok=True)
# keep all browser / node temp files off C:
os.environ['TEMP'] = os.environ['TMP'] = str(CACHE / 'tmp')

FONTS = ROOT / 'client' / 'node_modules' / '@fontsource'
def font_css():
    out = []
    for fam, pkg, weights in (('Amiri', 'amiri', (400, 700)), ('Plex', 'ibm-plex-sans-arabic', (400, 500, 600, 700))):
        for w in weights:
            for sub, rng in (('arabic', 'U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFF,U+200C-200F'), ('latin', 'U+0000-05FF,U+2000-2BFF')):
                f = FONTS / pkg / 'files' / f'{pkg}-{sub}-{w}-normal.woff2'
                if f.exists():
                    out.append(f"@font-face{{font-family:'{fam}';font-weight:{w};src:url('{f.as_uri()}') format('woff2');unicode-range:{rng}}}")
    return '\n'.join(out)
