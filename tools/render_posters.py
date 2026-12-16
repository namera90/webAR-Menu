import asyncio, base64, json, sys
from playwright.async_api import async_playwright
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
async def main():
    menu = json.load(open(f'{ROOT}/assets/data/menu.json'))
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':640,'height':640}, device_scale_factor=1)
        pg.on('console', lambda m: print('console:', m.text) if m.type in ('error','warning') else None)
        await pg.goto('http://localhost:8765/tools/poster.html')
        await pg.evaluate('window.ready')
        for d in menu['dishes']:
            url = await pg.evaluate('(s)=>window.renderPoster(s)', '/' + d['model'])
            data = base64.b64decode(url.split(',',1)[1])
            open(f"{ROOT}/{d['poster']}", 'wb').write(data)
            print(d['id'], len(data))
        await b.close()
asyncio.run(main())
