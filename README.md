# Frostline · A Polar Field Journal

An interactive WebGL artwork in four movements. Brush the snow shelter to lift individual bricks, open the field notes, drift through the ice rings, then scatter a sculpture and watch it gather again.

![The snow shelter](media/shelter.jpg)

[Explore Frostline online](https://ttttsdaf.github.io/Frostline/) · [Watch the full demo with sound · 94 seconds](https://ttttsdaf.github.io/Frostline/media/demo.mp4) · [Astrolabe](media/astrolabe.jpg) · [Ice passage](media/passage.jpg) · [Snow sculpture](media/sculpture.jpg)

[用 AI 开发交互作品，怎么判断改动有没有用？](DEVELOPMENT.md) — A retrospective in Chinese on how earlier experiments helped AI agents work independently, what reviewers missed, and why hands-on testing brought back an older motion system.

## Run

Use a WebGL 2 browser. The project uses Three.js 0.187.0, Vite 8.3.8 and Web Audio. The recorded build used Node 24.21.0 and npm 11.19.0 on Windows x64. Choose a folder without `#` or `?` in its path.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

Scroll or swipe to travel. Release the wheel inside the rings to drift ahead. Scroll back to resist the pull. Page Up and Page Down move between stops. Home returns to the shelter and End takes you to the sculptures. Use the arrow keys to change forms. Sound is opt-in. Reduced motion disables the pull.

## Build

```sh
npm run build
npm run build:static
```

Open `dist/Frostline.html` directly, or serve `dist-static/` over HTTP. Both include the license notices. All baked assets are included. External reading links need a network connection.

## Known limits

A fast sweep across the shelter can produce abrupt movement on individual bricks. The three continuity tests at 30, 60 and 144 Hz in [passage.test.mjs](tests/passage.test.mjs) expose this issue. The full `npm test` run reports 76 passes and 3 failures and exits with code 1. Tested in desktop Edge with simulated touch.

## Credits and licenses

[Igloo Inc.](https://igloo.inc/) inspired the journey through a spatial website. The shelter, field notes, sculpture designs and synthesized sound were created for Frostline.

- Original code is available under the [MIT License](LICENSE).
- Original artwork, field notes, screenshots and the demo are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit *Frostline · A Polar Field Journal* by Frostline contributors (2026), link to the source and license, and indicate any changes.
- Environment and surface inputs include CC0 assets from [Poly Haven](https://polyhaven.com/license) and [ambientCG](https://docs.ambientcg.com/license/). The two rock maps are derived from [Gray Rocks](https://polyhaven.com/a/gray_rocks). Its 2K diffuse and OpenGL normal JPEGs were downsampled to 1024 × 1024 with Lanczos and saved as optimized JPEGs at quality 86 and 90 respectively.
- [Third-party notices](public/THIRD-PARTY.txt) cover Three.js, Vite, Draco, Basis Universal and the texture decoders. The optional development inspector uses lil-gui (MIT). Typography uses system fonts.
