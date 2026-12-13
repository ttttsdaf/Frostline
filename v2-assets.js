import slabUrl from './scan7/slab.jpg?url&inline';
import crustUrl from './assets/crust.jpg?url&inline';
import {makeRig} from './rig.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { polar } from './polar.js';
import { ASSET_MODE, ASSET_URLS, createKtx2Loader } from './v2-asset-urls.js';

function yieldToMainThread() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function isKtx2Source(url) {
  return typeof url === 'string' && (/\.ktx2($|\?)/i.test(url) || url.startsWith('data:image/ktx2'));
}

export async function loadSingleBrickKtx2Pack(renderer, basePath = './assets/v2/baked-brick-test/') {
  if (ASSET_MODE !== 'static') return null;
  const ktx2Loader = createKtx2Loader(renderer);
  if (!ktx2Loader) return null;
  const aniso = Math.min(Number(new URLSearchParams(globalThis.location?.search).get('af'))||2, renderer.capabilities.getMaxAnisotropy());
  const loaded = [];
  try {
    const loadOne = async (filename, srgb) => {
      const url = `${basePath}${filename}`;
      const tex = await ktx2Loader.loadAsync(url);
      loaded.push(tex);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = aniso;
      renderer.initTexture(tex);
      return tex;
    };
    const [albedo, normal, arm] = await Promise.all([
      loadOne('brick_albedo.ktx2', true),
      loadOne('brick_normal.ktx2', false),
      loadOne('brick_rough_ao_thick.ktx2', false),
    ]);
    return { albedo, normal, arm };
  } catch (err) {
    for (const t of loaded) t.dispose();
    throw err;
  } finally {
    ktx2Loader.dispose();
  }
}

export async function loadV2Assets(renderer, options = {}) {
  const modes = new URLSearchParams(globalThis.location?.search);
  const fullLand = ASSET_MODE==='static' && (modes.get('ground') ?? 'lean') !== 'lean';
  const fullIce = ASSET_MODE==='static' && (options.studySource || modes.has('rime') || options.bakedBrickKtx2);
  const texLoader = new THREE.TextureLoader();
  const canImageBitmap = typeof createImageBitmap === 'function' && typeof THREE.ImageBitmapLoader === 'function';
  const bitmapFlipLoader = canImageBitmap ? new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' }) : null;
  const bitmapNoFlipLoader = canImageBitmap ? new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none' }) : null;
  const aniso = Math.min(Number(new URLSearchParams(globalThis.location?.search).get('af'))||2, renderer.capabilities.getMaxAnisotropy());
  let ktx2Loader = null;

  const loadedTextures = [];
  const pendingUploads = [];

  async function loadTex(url, srgb = false, clamp = false) {
    let tex;
    if (isKtx2Source(url)) {
      if (!ktx2Loader) ktx2Loader = createKtx2Loader(renderer);
      if (!ktx2Loader) throw new Error('KTX2Loader is only enabled in static HTTP build mode');
      tex = await ktx2Loader.loadAsync(url);
    } else if (canImageBitmap) {
      // Off-main-thread image decoding via ImageBitmapLoader (avoids main-thread JPEG/PNG decode spikes)
      try {
        const loader = clamp ? bitmapNoFlipLoader : bitmapFlipLoader;
        const bitmap = await loader.loadAsync(url);
        tex = new THREE.CanvasTexture(bitmap);
        // ImageBitmap orientation already matches target flipY; disable redundant WebGL unpack flip
        tex.flipY = false;
        tex.needsUpdate = true;
      } catch {
        tex = await texLoader.loadAsync(url);
        if (clamp) tex.flipY = false;
      }
    } else {
      tex = await texLoader.loadAsync(url);
      if (clamp) tex.flipY = false;
    }

    loadedTextures.push(tex);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.anisotropy = aniso;

    if (tex.isCompressedTexture) {
      renderer.initTexture(tex);
    } else {
      pendingUploads.push(tex);
    }
    return tex;
  }

  async function flushPendingTextureUploads(batchSize = 2) {
    for (let i = 0; i < pendingUploads.length; i += batchSize) {
      const slice = pendingUploads.slice(i, i + batchSize);
      for (const tex of slice) {
        renderer.initTexture(tex);
      }
      if (i + batchSize < pendingUploads.length) {
        await yieldToMainThread();
      }
    }
  }

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath({ js: ASSET_URLS.dracoJsUrl, wasm: ASSET_URLS.dracoWasmUrl });
  dracoLoader.setWorkerLimit(2);
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  try {
    const [
      iglooGltf,
      terrainGltf,
      environment,
      snow02Diff,
      snow02Nor, driftNormals, slab,
      snow02Trans,
      snow008Diff,
      snow008Nor,
      snow008Ao,
      snow014Diff,
      snow014Rough,
      rockDiff,
      rockNor,
      terrainBaked,
      terrainErosion,
      brickSnowAlbedo,
      brickSnowNormal,
      brickSnowArm,
      bakedBrickPack,
    ] = await Promise.all([
      options.studySource ? gltfLoader.loadAsync(options.studySource) : makeRig(),
      gltfLoader.loadAsync(ASSET_URLS.terrainGlbUrl),
      polar(ASSET_URLS.snowFieldUrl).catch(error=>{ console.warn('Using fallback sky',error);return null; }),
      loadTex(ASSET_URLS.snow02DiffUrl, true),
      loadTex(ASSET_URLS.snow02NorUrl, false), loadTex(crustUrl), loadTex(slabUrl),
      fullIce ? loadTex(ASSET_URLS.snow02TransUrl, false) : null,
      fullLand ? loadTex(ASSET_URLS.snow008DiffUrl, true) : null,
      loadTex(ASSET_URLS.snow008NorUrl, false),
      fullLand ? loadTex(ASSET_URLS.snow008AoUrl, false) : null,
      loadTex(ASSET_URLS.snow014DiffUrl, true),
      fullLand ? loadTex(ASSET_URLS.snow014RoughUrl, false) : null,
      fullLand ? loadTex(ASSET_URLS.rockDiffUrl, true) : null,
      loadTex(ASSET_URLS.rockNorUrl, false),
      loadTex(ASSET_URLS.terrainBakedUrl, false, true),
      fullLand ? loadTex(ASSET_URLS.terrainErosionUrl, false, true) : null,
      fullIce ? loadTex(ASSET_URLS.brickSnowAlbedoUrl, true, false) : null,
      fullIce ? loadTex(ASSET_URLS.brickSnowNormalUrl, false, false) : null,
      fullIce ? loadTex(ASSET_URLS.brickSnowArmUrl, false, false) : null,
      options.bakedBrickKtx2 ? loadSingleBrickKtx2Pack(renderer, options.bakedBrickBasePath).catch((err) => {
        console.warn('[Frostline] Optional single-brick KTX2 pack failed to load:', err);
        return null;
      }) : Promise.resolve(null),
    ]);

    if (typeof performance !== 'undefined' && performance.mark) performance.mark('frostline:tex_upload_start');
    await flushPendingTextureUploads(3);
    if (typeof performance !== 'undefined' && performance.mark) {
      performance.mark('frostline:tex_upload_end');
      performance.measure('frostline:tex_upload', 'frostline:tex_upload_start', 'frostline:tex_upload_end');
    }

    return {
      assetMode: ASSET_MODE,
      iglooGltf,
      terrainGltf,
      environment,
      bakedBrickPack,
      textures: {
        snow02Diff,
        snow02Nor, driftNormals, slab,
        snow02Trans,
        snow008Diff,
        snow008Nor,
        snow008Ao,
        snow014Diff,
        snow014Rough,
        rockDiff,
        rockNor,
        terrainBaked,
        terrainErosion,
        brickSnowAlbedo,
        brickSnowNormal,
        brickSnowArm,
      },
    };
  } catch (error) {
    for (const tex of loadedTextures) tex.dispose();
    throw error;
  } finally {
    dracoLoader.dispose();
    if (ktx2Loader) ktx2Loader.dispose();
  }
}
