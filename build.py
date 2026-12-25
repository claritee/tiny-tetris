"""Builds docs/ (the installable site, served by GitHub Pages) and tiny-tetris.html (one file to double-click) from src/."""
import base64, hashlib, json, pathlib
root = pathlib.Path(__file__).parent; src = root/'src'; pub = root/'docs'; pub.mkdir(exist_ok=True)
page = (src/'index.html').read_text().replace('/*GAME*/', '\n' + (src/'game.js').read_text())
for n in ('title',):
    uri = 'data:image/webp;base64,' + base64.b64encode((src/f'{n}.webp').read_bytes()).decode()
    page = page.replace(f'src="{n}.webp"', f'src="{uri}"')
(root/'tiny-tetris.html').write_text(page.replace('<!--PWA-->\n', ''))
site = page.replace('<!--PWA-->', '<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icon-180.png">\n<link rel="icon" href="icon-192.png">')
(pub/'index.html').write_text(site)
for n in (180, 192, 512): (pub/f'icon-{n}.png').write_bytes((src/f'icon-{n}.png').read_bytes())
(pub/'manifest.webmanifest').write_text(json.dumps(dict(name='Tiny Tetris', short_name='Tiny Tetris', start_url='./', scope='./', display='standalone', background_color='#fdf3e3', theme_color='#fdf3e3',
    icons=[dict(src=f'icon-{n}.png', sizes=f'{n}x{n}', type='image/png', purpose='any') for n in (192, 512)]), indent=1))
(pub/'sw.js').write_text((src/'sw.js').read_text().replace('VERSION', hashlib.sha1(site.encode()).hexdigest()[:8]))
(pub/'.nojekyll').write_text('')
