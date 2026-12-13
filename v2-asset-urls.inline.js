// Route A (Portable singlefile Frostline.html): self-contained data URIs for offline file:// opening,
// decoded off-main-thread via ImageBitmapLoader (zero KTX2Loader / Basis transcoder bloat, zero external chunks).
import terrainGlbUrl from './assets/v2/models/terrain_hero.glb?url&inline';
import dracoJsUrl from './assets/v2/draco/draco_wasm_wrapper.js?url&inline';
import dracoWasmUrl from './assets/v2/draco/draco_decoder.wasm?url&inline';
import snowFieldUrl from './assets/polar.bin.gz?url&inline';

import snow02DiffUrl from './assets/v2/textures/snow02_diff.jpg?inline';
import snow02NorUrl from './assets/v2/textures/snow02_nor.jpg?inline';
import snow008NorUrl from './assets/v2/textures/snow008a_nor.jpg?inline';
import snow014DiffUrl from './assets/v2/textures/snow014_diff.jpg?inline';
import rockNorUrl from './assets/v2/textures/rock_nor.jpg?inline';
import terrainBakedUrl from './assets/v2/textures/terrain_baked_light.png?inline';

export const ASSET_MODE = 'inline';
export const ASSET_URLS = {
  terrainGlbUrl,
  dracoJsUrl,
  dracoWasmUrl,
  snowFieldUrl,
  snow02DiffUrl,
  snow02NorUrl,
  snow008NorUrl,
  snow014DiffUrl,
  rockNorUrl,
  terrainBakedUrl,
};

export function createKtx2Loader() {
  return null;
}
