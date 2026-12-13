import { Vector2 } from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const horizontal = new Vector2(1,0), vertical = new Vector2(0,1);

// Use the r187 filter weights and pyramid. The consumer adds the result in
// linear space instead of writing to the multisampled scene a second time.
export class LinearBloom extends UnrealBloomPass {
  quad = new FullScreenQuad(null);

  render(renderer, _write, scene) {
    const draw = (target, material) => {
      renderer.setRenderTarget(target);
      this.quad.material = material;
      this.quad.render(renderer);
    };
    this.highPassUniforms.tDiffuse.value = scene.texture;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    draw(this.renderTargetBright, this.materialHighPassFilter);
    let source = this.renderTargetBright;
    for (let i = 0; i < this.nMips; ++i) {
      const filter = this.separableBlurMaterials[i];
      for (const axis of [horizontal, vertical]) {
        filter.uniforms.direction.value = axis;
        filter.uniforms.colorTexture.value = source.texture;
        source = (axis === horizontal ? this.renderTargetsHorizontal : this.renderTargetsVertical)[i];
        draw(source, filter);
      }
    }
    this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
    this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
    draw(this.renderTargetsHorizontal[0], this.compositeMaterial);
  }

  dispose() {
    this.quad.dispose();
    super.dispose();
  }
}

