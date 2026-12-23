/**
 * The look of the direct path (tier 'low', no post passes): one uniform block with everything the last pass of the
 * pipeline does to colours — white balance, the eye's adaptation to the light around the camera, automatic exposure,
 * contrast, tints, vignette — read by the tone curve inside every material (tonemap.ts, CustomToneMapping). So both paths
 * show the same picture, and it costs one small buffer update per frame instead of a full-screen pass.
 *
 * Automatic exposure meters the finished picture: a 32 × 18 copy of the canvas is fetched without waiting for it, a few
 * times per second, and the tone curve is undone on the CPU. The formula is that of ExposurePass (passes/bloom.ts).
 */
import * as THREE from 'three';
import { adaptation, DEFAULT_GRADE, mul3, whiteBalance, type GradeParams } from './grade';
import { greyLook, VIEW_FLOATS } from './tonemap';

type Rgb = readonly [number, number, number];
const lum = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const W = 32;
const H = 18;
/** Frames between two measurements. */
const EVERY = 6;

/** Exposure correction (stops) for a metered average of log2(luminance after the preset's exposure). */
export function exposureFor(g: GradeParams, metered: number): number {
  return THREE.MathUtils.clamp((Math.log2(Math.max(g.autoKey, 1e-3)) - metered) * g.autoStrength, -g.autoMaxEv, g.autoMaxEv);
}

/** Undoes the look for greys: entry i = log2 of the scene value that is shown as (i / 255)² (linear display light). */
export function inverseLook(g: GradeParams): Float32Array {
  const out = new Float32Array(256);
  let e = -13;
  for (let i = 0; i < 256; i++) {
    const want = (i / 255) ** 2;
    while (e < 4 && greyLook(2 ** e, g) < want) e += 0.02;
    out[i] = e;
  }
  return out;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i < 11 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

/** Centre-weighted average of log2(luminance) of a small display picture (RGBA bytes) that was drawn at `ev`. */
export function meter(px: Uint8Array, w: number, h: number, inverse: Float32Array, ev: number): number {
  let sum = 0;
  let ws = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const cx = ((x + 0.5) / w - 0.5) * 1.5;
      const cy = ((y + 0.5) / h - 0.45) * 1.7;
      const k = Math.exp(-(cx * cx + cy * cy) * 1.6);
      const l = 0.2126 * LINEAR[px[i]] + 0.7152 * LINEAR[px[i + 1]] + 0.0722 * LINEAR[px[i + 2]];
      sum += k * THREE.MathUtils.clamp(inverse[Math.round(Math.sqrt(l) * 255)] - ev, -9, 3);
      ws += k;
    }
  }
  return sum / ws;
}

const tmp = new THREE.Color();
/** Display-space tint, normalised to its luminance, for values that are encoded with a square root. */
function tint(hex: string): number[] {
  tmp.set(hex).convertLinearToSRGB();
  const l = Math.max(1e-3, lum([tmp.r, tmp.g, tmp.b]));
  return [tmp.r / l, tmp.g / l, tmp.b / l].map((v) => v ** 1.1);
}

/** Fill the block (std140, VIEW_BLOCK in tonemap.ts). `white` is row-major. */
export function viewBlock(out: Float32Array, g: GradeParams, white: readonly number[], ev: number, width: number, height: number): void {
  const k = 2 ** ev;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 4 + r] = white[r * 3 + c] * k;
  out.set([g.contrast, g.pivot, g.saturation, g.vignette], 12);
  out.set([...tint(g.shadowTint), 0], 16);
  out.set([...tint(g.highlightTint), 0], 20);
  out.set([g.lift[0], g.lift[1], g.lift[2], 0], 24);
  out.set([1 / Math.max(1, width), 1 / Math.max(1, height), width / Math.max(1, height), 0], 28);
}

export class DirectView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly gl: WebGL2RenderingContext;
  private readonly data = new Float32Array(VIEW_FLOATS);
  private readonly pixels = new Uint8Array(W * H * 4);
  private block: WebGLBuffer | null = null;
  private copy: { frame: WebGLFramebuffer; color: WebGLRenderbuffer; pack: WebGLBuffer } | null = null;
  private pending: { sync: WebGLSync; ev: number } | null = null;
  private grade: GradeParams = { ...DEFAULT_GRADE };
  private balance = whiteBalance(0, 0);
  private inverse = inverseLook(DEFAULT_GRADE);
  private readonly adapted: [number, number, number] = [1, 1, 1];
  private ev = 0;
  private target = 0;
  /** Take the next light and the next measurement at once instead of easing (level load). */
  private snapLight = true;
  private snapEv = true;
  private frame = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.upload();
    renderer.domElement.addEventListener('webglcontextrestored', this.forget);
  }

  /** The context came back empty: everything has to be made again. */
  private readonly forget = (): void => {
    this.pending = this.copy = this.block = null;
    this.upload();
  };

  setGrade(g: GradeParams): void {
    this.grade = { ...DEFAULT_GRADE, ...g };
    this.balance = whiteBalance(this.grade.temperature, this.grade.tint);
    this.inverse = inverseLook(this.grade);
    this.snapLight = this.snapEv = true;
    this.frame = 0;
  }

  /** `still`: measure and draw again until the exposure has settled (test mode: the same picture every time). */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number, light: Rgb | null, still: boolean): void {
    const step = Math.min(dt, 0.1);
    const y = light ? lum(light) : 0;
    const k = this.snapLight || still ? 1 : 1 - Math.exp(-step * 1.4);
    for (let i = 0; i < 3; i++) this.adapted[i] += ((light && y > 1e-5 ? light[i] / y : 1) - this.adapted[i]) * k;
    this.snapLight = false;
    if (still) {
      this.ev = 0;
      for (let i = 0; i < 2; i++) {
        this.draw(scene, camera);
        this.copyCanvas();
        this.gl.readPixels(0, 0, W, H, this.gl.RGBA, this.gl.UNSIGNED_BYTE, this.pixels);
        this.release();
        this.ev = exposureFor(this.grade, meter(this.pixels, W, H, this.inverse, this.ev));
      }
      this.draw(scene, camera);
      return;
    }
    this.collect();
    this.ev += (this.target - this.ev) * (1 - Math.exp(-step * 2.2));
    this.draw(scene, camera);
    if (!this.pending && this.frame++ % EVERY === 0) this.request();
  }

  private draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const g = this.grade;
    const c = this.renderer.domElement;
    viewBlock(this.data, g, mul3(this.balance, adaptation(this.adapted, g.adapt)), this.ev, c.width, c.height);
    this.upload();
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.setRenderTarget(null);
    this.renderer.render(scene, camera);
  }

  /** Every program reads its first uniform block from binding 0, and nothing else in the game uses blocks. */
  private upload(): void {
    const { gl } = this;
    this.block ??= gl.createBuffer();
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.block);
    gl.bufferData(gl.UNIFORM_BUFFER, this.data, gl.DYNAMIC_DRAW);
  }

  /** Shrink the canvas into the small copy, which stays bound for reading (three thinks that the canvas is bound: release()). */
  private copyCanvas(): void {
    const { gl } = this;
    if (!this.copy) {
      const c = (this.copy = { frame: gl.createFramebuffer(), color: gl.createRenderbuffer(), pack: gl.createBuffer() });
      gl.bindRenderbuffer(gl.RENDERBUFFER, c.color);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, c.frame);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c.color);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, c.pack);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, this.pixels.byteLength, gl.STREAM_READ);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    const cv = this.renderer.domElement;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.copy.frame);
    this.renderer.state.setScissorTest(false);
    gl.blitFramebuffer(0, 0, cv.width, cv.height, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.copy.frame);
  }

  private release(): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  private request(): void {
    const { gl } = this;
    this.copyCanvas();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.copy!.pack);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.release();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) this.pending = { sync, ev: this.ev };
    gl.flush();
  }

  private collect(): void {
    const { gl, pending } = this;
    if (!pending || gl.getSyncParameter(pending.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return;
    gl.deleteSync(pending.sync);
    this.pending = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.copy!.pack);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.target = exposureFor(this.grade, meter(this.pixels, W, H, this.inverse, pending.ev));
    if (this.snapEv) this.ev = this.target;
    this.snapEv = false;
  }

  dispose(): void {
    const { gl } = this;
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.forget);
    if (this.pending) gl.deleteSync(this.pending.sync);
    if (this.copy) {
      gl.deleteFramebuffer(this.copy.frame);
      gl.deleteRenderbuffer(this.copy.color);
      gl.deleteBuffer(this.copy.pack);
    }
    if (this.block) gl.deleteBuffer(this.block);
    this.pending = this.copy = this.block = null;
  }
}
