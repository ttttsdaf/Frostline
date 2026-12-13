// Route A (HTTP high-fidelity static build & Vite dev): zero Base64 inline bloat, external async assets + KTX2 support.
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import terrainGlbUrl from './assets/v2/models/terrain_hero.glb?url';
import dracoJsUrl from './assets/v2/draco/draco_wasm_wrapper.js?url';
import dracoWasmUrl from './assets/v2/draco/draco_decoder.wasm?url';
import snowFieldUrl from './assets/polar.bin.gz?url';

import snow02DiffUrl from './assets/v2/textures/snow02_diff.jpg?url';
import snow02NorUrl from './assets/v2/textures/snow02_nor.jpg?url';
import snow02TransUrl from './assets/v2/textures/snow02_trans.jpg?url';
import snow008DiffUrl from './assets/v2/textures/snow008a_diff.jpg?url';
import snow008NorUrl from './assets/v2/textures/snow008a_nor.jpg?url';
import snow008AoUrl from './assets/v2/textures/snow008a_ao.jpg?url';
import snow014DiffUrl from './assets/v2/textures/snow014_diff.jpg?url';
import snow014RoughUrl from './assets/v2/textures/snow014_rough.jpg?url';
import rockDiffUrl from './assets/v2/textures/rock_diff.jpg?url';
import rockNorUrl from './assets/v2/textures/rock_nor.jpg?url';
import terrainBakedUrl from './assets/v2/textures/terrain_baked_light.png?url';
import terrainErosionUrl from './assets/v2/textures/terrain_erosion.png?url';
import brickSnowAlbedoUrl from './assets/v2/textures/brick_snow_albedo.ktx2?url';
import brickSnowNormalUrl from './assets/v2/textures/brick_snow_normal.ktx2?url';
import brickSnowArmUrl from './assets/v2/textures/brick_snow_rough_ao_thick.ktx2?url';

export const ASSET_MODE = 'static';
export const ASSET_URLS = {
  terrainGlbUrl,
  dracoJsUrl,
  dracoWasmUrl,
  snowFieldUrl,
  snow02DiffUrl,
  snow02NorUrl,
  snow02TransUrl,
  snow008DiffUrl,
  snow008NorUrl,
  snow008AoUrl,
  snow014DiffUrl,
  snow014RoughUrl,
  rockDiffUrl,
  rockNorUrl,
  terrainBakedUrl,
  terrainErosionUrl,
  brickSnowAlbedoUrl,
  brickSnowNormalUrl,
  brickSnowArmUrl,
};

export function createKtx2Loader(renderer) {
  const ktx2Loader = new KTX2Loader();
  ktx2Loader.setWorkerLimit(2);
  ktx2Loader.detectSupport(renderer);
  return ktx2Loader;
}
