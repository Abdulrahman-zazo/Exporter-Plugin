# Trend Export

<img src="assets/icon-128.png" width="64" height="64" alt="Trend Export logo">

Developed by **Abdulrahman zazo**

<div dir="rtl">

## بالعربي

إضافة لفيغما لتصدير العناصر المحددة بصيغة **GIF** و**WebP** (ثابت ومتحرك) و**PDF**، بجودة عالية وواجهة عربي وإنكليزي.

### التنصيب (مرة وحدة لكل جهاز)

1. افتح **تطبيق فيغما على الكمبيوتر** (الإضافات المحلية ما بتشتغل من المتصفح).
2. افتح أي ملف تصميم.
3. من القائمة: **Plugins ← Development ← Import plugin from manifest…**
4. اختر الملف `release/manifest.json`.
5. بتلاقي الإضافة بعدها بـ **Plugins ← Development ← Trend Export**.

### المشاركة مع الفريق

- انسخ مجلد `release` (فيه 3 ملفات بس) لمكان مشترك، مثلاً Google Drive أو OneDrive مع مزامنة على الأجهزة.
- كل واحد بالفريق بيعمل خطوات التنصيب مرة وحدة، وبيختار `manifest.json` من المجلد المشترك.
- **لا تنقل المجلد ولا تحذفه** بعد التنصيب. فيغما بيقرا الإضافة منه مباشرة.

### التحديث

بدّل الملفات الثلاثة جوا نفس المجلد. أول ما حدا يفتح الإضافة بتشتغل النسخة الجديدة، بدون إعادة تنصيب.

### طريقة الاستخدام

- **GIF:** حدّد عدة إطارات (كل إطار صورة بالـ GIF) أو إطار فيه حركة من فيغما. اختر الحجم والجودة واضغط «تصدير GIF».
- **WebP:** «صور» بتصدّر كل عنصر لحاله (وإذا أكتر من عنصر بينزلوا بملف zip)، و«متحرك» بيعمل WebP متحرك.
- **PDF:** «ملف واحد» بيجمع كل العناصر كصفحات بالترتيب. «فيكتور» للدقة الكاملة، و«مضغوط» لحجم أصغر.
- الترتيب: من قائمة الترتيب أو بالأسهم ▲▼ جنب كل عنصر.

</div>

## English

A Figma plugin that exports the selection as **GIF**, **WebP** (still and animated) and **PDF**, with an English / Arabic UI.

### Install (once per computer)

1. Open the **Figma desktop app** (local plugins do not load in the browser).
2. Open any design file.
3. **Plugins → Development → Import plugin from manifest…**
4. Pick `release/manifest.json`.
5. Run it from **Plugins → Development → Trend Export**.

Share the `release` folder (3 files) through a synced folder. Each teammate imports it once. Keep the folder where it is: Figma loads the plugin from it. To update, replace the three files in place.

### What it does

| Tab | Options |
| --- | --- |
| GIF | Frame sequence (one layer per frame) or a Figma animation. Scale 0.5×–4×, frame delay (per frame too), loop, background, quality presets (Best / Balanced / Small) with colours, palette and dithering under Advanced. Figma animations use “High quality” (Figma renders video, the plugin re-encodes with a per-frame palette and dithering) or “Fast” (Figma’s own GIF export). |
| WebP | Images (one file per layer, zipped when several) or Animated (sequence or Figma animation). Quality slider and Lossless. |
| PDF | One merged PDF or separate files. Vector (sharp, selectable text) or Compressed (pages as JPEG, much smaller). |

Everything runs locally. The plugin makes no network requests.

## For developers

Requires Node.js 20+.

```
npm install
npm run build       # writes release/manifest.json, code.js, ui.html
npm run watch       # rebuild on change
npm run typecheck
npm test
npm run harness     # http://localhost:5173/dev/harness.html (fake sandbox to try the UI in a browser)
```

- **Logo:** `src/ui/assets/logo.png` (96 px, shown at 24 px in the header). The original artwork and the 128 px Community icon are in `assets/`. Run `npm run build` after changing it.
- **Brand colour:** `#0C4B29`. Set by `--accent`, `--accent-hover` and `--accent-text` at the top of `src/ui/styles.css`, with lighter values under `:root.figma-dark` for Figma's dark theme.
- **Publishing to the Community:** the `id` in `src/manifest.json` is a placeholder. Figma assigns the real ID when you publish (or through **Plugins → Development → New plugin…**). Put that ID in `src/manifest.json`, run `npm run build`, and publish from `release/manifest.json`. Use `assets/icon-128.png` as the icon.
- **Name:** `name` in `src/manifest.json` and the title in `src/ui/app.tsx` / `src/code.ts`.
- **Layout:** `src/code.ts` is the Figma sandbox (selection, `exportAsync`). Everything else runs in the UI iframe: `src/ui/exporters.ts` (pipelines), `src/ui/encoders/` (GIF, animated WebP container, PDF, video frame reader), `src/ui/worker/` (GIF worker, with a main-thread fallback).
- **Dependencies:** gifenc, pdf-lib, fflate, preact. All MIT.
