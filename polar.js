import { CompressedCubeTexture, RGBAFormat, HalfFloatType, LinearSRGBColorSpace, LinearMipmapLinearFilter } from 'three';

// Offline PMREM produced by environment.py using this build's Three.js r187.
// Its RGBA cube loader accepts six explicitly authored mip chains, base included.
export async function polar(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Missing prefiltered sky');
  const data = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const faces = Array.from({length:6}, () => ({width:256, height:256, mipmaps:[]}));
  let offset = 0;
  for (let size=256; size>=8; size/=2) {
    for (const face of faces) {
      const pixels = new Uint16Array(data, offset, size*size*4);
      face.mipmaps.push({width:size, height:size, data:pixels});
      offset += pixels.byteLength;
    }
  }
  if (offset !== data.byteLength) throw new Error('Invalid sky cube');
  const tex = new CompressedCubeTexture(faces, RGBAFormat, HalfFloatType);
  tex.colorSpace = LinearSRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.isPMREMTexture = true;
  tex.needsUpdate = true;
  return tex;
}

