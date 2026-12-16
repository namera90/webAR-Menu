# Dine-WAR · WebAR Restaurant Menu Prototype

A markerless WebAR restaurant menu for **Teduh Café** (a fictional café used for the study).
Guests scan a QR code at their table, browse the menu, turn each dish around in 3D, and place it on
their table in its real size using augmented reality. No app to install.

This is the artefact that puts the **Dine-WAR** framework into practice. Its features follow three
design areas: **Visualisation, Transparency and Personalisation**.

| Design area | What the guest can do |
|---|---|
| **Visualisation** | See every dish as a 3D model, drag to rotate and pinch to zoom, and tap **View on your table** to place it on the table in AR at true size (WebXR on Android, Scene Viewer as a fallback, Quick Look on iPhone). The real size of the dish is shown in centimetres. |
| **Transparency** | Ingredients, where they come from, portion size, preparation time, nutrition per serving, and which of six main allergens it contains or is free from. All values update live as options change. Halal and allergy notes are shown on the menu. |
| **Personalisation** | Set diet (vegetarian, vegan) and allergens to avoid. Dishes are marked *Suits you*, *Can be adjusted for you* or *Contains…*, and the dish screen picks suitable options automatically. Guests can customise options, add kitchen notes, save favourite dishes, switch between English and Bahasa Melayu, and build a shared **table list** to show staff or share with the people at the table. |

## Open the menu

- Menu: `https://namera90.github.io/webAR-Menu/`
- Menu for a given table (shows the table number on the list for staff): `https://namera90.github.io/webAR-Menu/?table=12`
- Open in Bahasa Melayu: add `&lang=bm`
- Link straight to a dish: `https://namera90.github.io/webAR-Menu/#/dish/flat-white`

Make one QR code per table with the `?table=` link.

## Replace a placeholder model with a real scan

The 3D models in `assets/models/` are simple placeholders, built at real-world size.

1. Export the cleaned photogrammetry scan as `.glb` (Y-up, metres, ideally under 5 MB).
2. Save it with the **same file name** in `assets/models/`, for example `assets/models/flat-white.glb`.
3. Optional: add a `.usdz` for iPhone and set `"iosModel": "assets/models/flat-white.usdz"` in `assets/data/menu.json`. If you leave it as `null`, the app makes one on the fly.
4. Update the still image used on the menu card (`assets/posters/<dish>.webp`). Run `python tools/render_posters.py` while serving the folder at `http://localhost:8765` (needs `pip install playwright` and `playwright install chromium`), or replace the image yourself with a square picture.

## Edit dishes, prices and text

Everything about the dishes lives in `assets/data/menu.json`: names and descriptions in both languages, price, ingredients, allergens, diet, nutrition, options and pairings.
Interface text lives in `assets/js/i18n.js`.

Option choices can change the dish:

```json
{ "id": "oat", "label": { "en": "Oat milk", "bm": "Susu oat" }, "price": 1.5,
  "removeAllergens": ["dairy"], "addAllergens": ["gluten"], "addDiet": ["vegan"],
  "nutrition": { "kcal": 10, "protein": -5 } }
```

## Run it on your computer

Any static web server works, for example:

```bash
python -m http.server 8765
```

Then open `http://localhost:8765`. AR needs HTTPS on a phone, so test AR on the GitHub Pages link.

## Project structure

```
index.html                 page structure
assets/css/app.css         design and layout
assets/js/app.js           menu, dish screen, AR, preferences, table list
assets/js/i18n.js          English and Bahasa Melayu interface text
assets/data/menu.json      dishes, options, nutrition and allergens
assets/models/*.glb        3D models (placeholders for now)
assets/posters/*.webp      still images for the menu cards
assets/vendor/             <model-viewer> 4.4.0 and a QR code library, bundled so the menu does not depend on outside servers
tools/                     scripts that made the placeholder models and card images
```

## Technology

Plain HTML, CSS and JavaScript with Google's [`<model-viewer>`](https://modelviewer.dev/) web component. No build step, no framework. It works on iOS Safari, Android Chrome and desktop browsers; on desktop the AR button shows a QR code to continue on a phone.

---
Research prototype for the PhD study *Dine-WAR: A User-Centred Framework for Explaining Behavioural Intention to Use Web-Based Augmented Reality Restaurant Menus* (Universiti Sultan Zainal Abidin).
