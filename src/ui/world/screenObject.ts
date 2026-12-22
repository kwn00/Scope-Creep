/**
 * A pass that rides along in the scene: a rectangle on the screen that is drawn last among the transparent objects.
 * Right before that, `run` may read the finished HDR colour and the depth of the target that is bound (`rt`, null when
 * the picture goes straight to the canvas), render into targets of its own, and say whether the rectangle is drawn.
 * The renderer does not know about it, and it costs nothing while it is not in the scene.
 */
import * as THREE from 'three';

export type Run = (renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget | null) => boolean;

export function screenObject(name: string, material: THREE.ShaderMaterial, order: number, run: Run): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  material.uniforms.uOn = { value: 0 };
  let busy = false;
  mesh.onBeforeRender = (r, _scene, camera) => {
    if (busy) return;
    busy = true;
    const renderer = r as THREE.WebGLRenderer;
    const rt = renderer.getRenderTarget() as THREE.WebGLRenderTarget | null;
    let on = false;
    try {
      on = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true && run(renderer, camera as THREE.PerspectiveCamera, rt);
    } finally {
      if (renderer.getRenderTarget() !== rt) renderer.setRenderTarget(rt);
      material.uniforms.uOn.value = on ? 1 : 0;
      busy = false;
    }
  };
  return mesh;
}

/** First lines of the fragment shader of a screen object. */
export const ON_GLSL = 'uniform float uOn;\n';
