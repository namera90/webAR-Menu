"""Exports a .usdz for every dish (for iPhone AR Quick Look) from its .glb.
Serve the repo at http://localhost:8765 first, e.g. `python -m http.server 8765`."""
import asyncio, base64, json, os
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
async def main():
    menu = json.load(open(f'{ROOT}/assets/data/menu.json'))
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page()
        await pg.goto('http://localhost:8765/tools/poster.html')
        await pg.evaluate('window.ready')
        for d in menu['dishes']:
            data = base64.b64decode(await pg.evaluate('(s)=>window.exportUSDZ(s)', '/' + d['model']))
            out = d['model'].replace('.glb', '.usdz')
            open(f'{ROOT}/{out}', 'wb').write(data)
            print(out, len(data))
        await b.close()
asyncio.run(main())
