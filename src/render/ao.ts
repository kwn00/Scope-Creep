/**
 * Ground-truth ambient occlusion (three's GTAO shader, normals reconstructed from depth) followed by
 * a separable depth-aware blur that removes the 5×5 noise pattern without bleeding across depth
 * edges. Reads the pipeline's resolved scene depth; output: AO in .r (1 = unoccluded).
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { GTAOShader, generateMagicSquareNoise } from 'three/examples/jsm/shaders/GTAOShader.js';
import { FULLSCREEN_VERT } from './shaders';

const BLUR_FRAG = /* glsl */ `
  #include <common>
  #include <packing>
  uniform sampler2D tAO;
  uniform highp sampler2D tDepth;
  uniform vec2 uTexel;       // AO texel size
  uniform vec2 uDir;
  uniform float uNear;
  uniform float uFar;
  varying vec2 vUv;

  float viewZ(vec2 uv) { return -perspectiveDepthToViewZ(textureLod(tDepth, uv, 0.0).r, uNear, uFar); }

  void main() {
    float zc = viewZ(vUv);
    float sum = 0.0;
    float wsum = 0.0;
    float tol = zc * 0.012 + 0.015;
    for (int i = -3; i <= 3; i++) {
      float fi = float(i);
      vec2 uv = vUv + uDir * uTexel * fi;
      float g = exp(-fi * fi / 8.0);
      float z = viewZ(uv);
      float w = g * max(0.0, 1.0 - abs(z - zc) / tol);
      sum += textureLod(tAO, uv, 0.0).r * w;
      wsum += w;
    }
    float ao = wsum > 1e-4 ? sum / wsum : textureLod(tAO, vUv, 0.0).r;
    gl_FragColor = vec4(ao, ao, ao, 1.0);
  }`;

export interface AOSettings {
  radius: number;
  thickness: number;
  power: number;
}

export class AOPass {
  private readonly gtao: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly noise: THREE.DataTexture;
  private readonly rtA: THREE.WebGLRenderTarget;
  private readonly rtB: THREE.WebGLRenderTarget;
  private readonly quad = new FullScreenQuad();
  private readonly clear = new THREE.Color();

  constructor(depthTexture: THREE.DepthTexture, samples: number) {
    this.noise = generateMagicSquareNoise();
    this.gtao = new THREE.ShaderMaterial({
      name: 'sc:gtao',
      defines: { ...GTAOShader.defines, PERSPECTIVE_CAMERA: 1, SAMPLES: samples, NORMAL_VECTOR_TYPE: 0, SCREEN_SPACE_RADIUS: 0, SCENE_CLIP_BOX: 0 },
      uniforms: THREE.UniformsUtils.clone(GTAOShader.uniforms),
      vertexShader: GTAOShader.vertexShader,
      fragmentShader: GTAOShader.fragmentShader,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    const u = this.gtao.uniforms;
    u.tDepth.value = depthTexture;
    u.tNoise.value = this.noise;
    u.distanceExponent.value = 2;
    u.distanceFallOff.value = 1;
    const opts = { type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtA.texture.name = 'sc:ao';
    this.rtB.texture.name = 'sc:aoBlur';
    this.blur = new THREE.ShaderMaterial({
      name: 'sc:aoBlur',
      uniforms: {
        tAO: { value: null },
        tDepth: { value: depthTexture },
        uTexel: { value: new THREE.Vector2() },
        uDir: { value: new THREE.Vector2(1, 0) },
        uNear: { value: 0.03 },
        uFar: { value: 400 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
  }

  /** Final AO texture (after the blur). */
  get texture(): THREE.Texture {
    return this.rtA.texture;
  }

  setSize(w: number, h: number): void {
    this.rtA.setSize(w, h);
    this.rtB.setSize(w, h);
    (this.gtao.uniforms.resolution.value as THREE.Vector2).set(w, h);
    (this.blur.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  configure(s: AOSettings): void {
    const u = this.gtao.uniforms;
    u.radius.value = s.radius;
    u.thickness.value = s.thickness;
    u.scale.value = s.power;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const u = this.gtao.uniforms;
    u.cameraNear.value = camera.near;
    u.cameraFar.value = camera.far;
    (u.cameraProjectionMatrix.value as THREE.Matrix4).copy(camera.projectionMatrix);
    (u.cameraProjectionMatrixInverse.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (u.cameraWorldMatrix.value as THREE.Matrix4).copy(camera.matrixWorld);
    const b = this.blur.uniforms;
    b.uNear.value = camera.near;
    b.uFar.value = camera.far;

    const prevClear = renderer.getClearColor(this.clear);
    const prevAlpha = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0xffffff, 1);

    // GTAO (sky pixels are discarded ⇒ cleared to 1)
    renderer.setRenderTarget(this.rtA);
    renderer.clear(true, false, false);
    this.quad.material = this.gtao;
    this.quad.render(renderer);
    // blur H → B, V → A
    this.quad.material = this.blur;
    b.tAO.value = this.rtA.texture;
    (b.uDir.value as THREE.Vector2).set(1, 0);
    renderer.setRenderTarget(this.rtB);
    this.quad.render(renderer);
    b.tAO.value = this.rtB.texture;
    (b.uDir.value as THREE.Vector2).set(0, 1);
    renderer.setRenderTarget(this.rtA);
    this.quad.render(renderer);

    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAuto;
  }

  dispose(): void {
    this.gtao.dispose();
    this.blur.dispose();
    this.noise.dispose();
    this.rtA.dispose();
    this.rtB.dispose();
    this.quad.dispose();
  }
}
