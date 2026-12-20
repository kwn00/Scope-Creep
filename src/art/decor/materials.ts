/**
 * Decor material slots: ONE shared material per slot, colour-varied through vertex colours, so a
 * whole level's decor merges into a handful of draw calls. World textures (wood / metal / cardboard)
 * come from getMaterial() so furniture matches the architecture. Animated slots (LED blinking) read
 * the shared `decorTime` uniform.
 */
import * as THREE from 'three';
import { getMaterial } from '../materials';
import type { MaterialName } from '../../types';
import type { Slot } from './kit';
import { labelTexture, printTexture, screenTexture } from './atlas';
import { blobTex, fabricTex, grainTex, leafTex, louverTex, peelTex, perfTex, rugTex, soilTex, stoneTex, type TexSet } from './textures';

/** Shared animation clock for decor shaders (seconds). Update once per frame. */
export const decorTime = { value: 0 };

const mats = new Map<Slot, THREE.Material>();

function worldTex(name: MaterialName): TexSet {
  try {
    const m = getMaterial(name) as THREE.MeshStandardMaterial;
    return { map: m.map ?? undefined, normalMap: m.normalMap ?? undefined, roughnessMap: m.roughnessMap ?? undefined };
  } catch {
    return {}; // Node (no canvas): untextured
  }
}

function std(p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, ...p });
}

function make(slot: Slot): THREE.Material {
  switch (slot) {
    case 'paint': {
      const t = peelTex();
      return std({ ...t, roughness: 0.5, metalness: 0.05, normalScale: new THREE.Vector2(0.12, 0.12) });
    }
    case 'plastic': {
      const t = grainTex();
      return std({ ...t, roughness: 0.62, metalness: 0, normalScale: new THREE.Vector2(0.25, 0.25) });
    }
    case 'gloss':
      return std({ roughness: 0.2, metalness: 0 });
    case 'fabric': {
      const t = fabricTex();
      return std({ ...t, roughness: 0.92, metalness: 0, normalScale: new THREE.Vector2(0.9, 0.9) });
    }
    case 'wood': {
      const t = worldTex('wood');
      return std({ map: t.map, normalMap: t.normalMap, roughness: 0.48, metalness: 0, normalScale: new THREE.Vector2(0.35, 0.35) });
    }
    case 'metal': {
      const t = worldTex('metal');
      return std({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 0.9, metalness: 0.75, normalScale: new THREE.Vector2(0.25, 0.25) });
    }
    case 'chrome':
      return std({ roughness: 0.14, metalness: 1 });
    case 'clear': {
      // Opacity follows the tint's luminance: dark tints = clear glass (mostly reflection, fresnel at
      // grazing angles), bright tints = milky / coloured plastic (water bottle).
      const m = std({ roughness: 0.05, metalness: 0, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float scF = pow(1.0 - saturate(abs(dot(normalize(vViewPosition), normal))), 4.0);
           float scL = dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722));
           diffuseColor.a = clamp(0.05 + scL * 0.5 + scF * 0.45, 0.0, 0.92);
           #include <opaque_fragment>`,
        );
      };
      m.customProgramCacheKey = () => 'decor-clear';
      return m;
    }
    case 'glow': {
      const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        s.uniforms.uDecorTime = decorTime;
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uDecorTime;\nvarying float vDecorBlink;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vDecorBlink = 1.0;
             if (uv.x > 0.0) {
               float t = uDecorTime * uv.x + uv.y * 17.0;
               float cell = floor(t);
               float h = fract(sin(cell * 12.9898 + uv.y * 78.233) * 43758.5453);
               vDecorBlink = h > 0.35 ? 1.0 : 0.12;
             }`,
          );
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vDecorBlink;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vDecorBlink;');
      };
      m.customProgramCacheKey = () => 'decor-glow';
      return m;
    }
    case 'screen':
      return new THREE.MeshBasicMaterial({ vertexColors: true, map: screenTexture() });
    case 'print':
      return std({ map: printTexture(), roughness: 0.72, metalness: 0 });
    case 'leaf': {
      const t = leafTex();
      return std({ ...t, roughness: 0.55, metalness: 0, side: THREE.DoubleSide, normalScale: new THREE.Vector2(0.6, 0.6) });
    }
    case 'stone': {
      const t = stoneTex();
      return std({ ...t, roughness: 0.22, metalness: 0 });
    }
    case 'perf': {
      const t = perfTex();
      return std({ ...t, roughness: 0.45, metalness: 0.35, normalScale: new THREE.Vector2(0.5, 0.5) });
    }
    case 'cardboard': {
      const t = worldTex('cardboard');
      return std({ map: t.map, normalMap: t.normalMap, roughness: 0.9, metalness: 0, normalScale: new THREE.Vector2(0.4, 0.4) });
    }
    case 'rug': {
      const t = rugTex();
      const m = std({ ...t, roughness: 0.96, metalness: 0, normalScale: new THREE.Vector2(0.45, 0.45) });
      // fine pile detail: the weave normal map tiled ~2 cm on top of the (atlas-scaled) design normals
      const det = fabricTex().normalMap;
      if (det && t.normalMap) {
        m.onBeforeCompile = (sh) => {
          sh.uniforms.uRugDetail = { value: det };
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform sampler2D uRugDetail;')
            .replace(
              'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
              `vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
               vec3 scRug = texture2D( uRugDetail, vNormalMapUv * 420.0 ).xyz * 2.0 - 1.0;
               mapN.xy += scRug.xy * 1.8;`,
            );
        };
        m.customProgramCacheKey = () => 'decor-rug';
      }
      return m;
    }
    case 'louver': {
      const t = louverTex();
      for (const tx of [t.map, t.normalMap]) {
        if (!tx) continue;
        tx.wrapS = THREE.RepeatWrapping;
        tx.wrapT = THREE.RepeatWrapping;
        tx.needsUpdate = true;
      }
      return std({ ...t, roughness: 0.42, metalness: 0.08, normalScale: new THREE.Vector2(0.9, 0.9) });
    }
    case 'soil': {
      const t = soilTex();
      return std({ ...t, roughness: 0.98, metalness: 0 });
    }
    case 'blob': {
      const t = blobTex();
      return new THREE.MeshBasicMaterial({
        color: 0x000000,
        alphaMap: t.map ?? null,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    }
  }
}

/** The shared material of a slot (created lazily, flagged userData.shared). */
export function slotMaterial(slot: Slot): THREE.Material {
  let m = mats.get(slot);
  if (!m) {
    m = make(slot);
    m.name = `decor:${slot}`;
    m.userData.shared = true;
    mats.set(slot, m);
  }
  return m;
}

const labelMats = new Map<string, THREE.Material>();

/** Unlit label material (custom screen / exit text) or lit caption material. Cached per text. */
export function labelMaterial(style: 'screen' | 'exit' | 'caption', text: string, variant = 0): THREE.Material {
  const key = `${style}|${variant}|${text}`;
  let m = labelMats.get(key);
  if (!m) {
    const map = labelTexture(style, text, variant);
    m = style === 'caption'
      ? new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.75 })
      : new THREE.MeshBasicMaterial({ map, vertexColors: true });
    m.name = `decor:label:${style}`;
    m.userData.shared = true;
    labelMats.set(key, m);
  }
  return m;
}

/**
 * Contact-shadow decal strength per detail tier: on 'low' (no screen-space AO) the decals are the only
 * ambient occlusion under furniture, so they are stronger; with GTAO they only add a soft contact.
 */
export function setDecorBlobStrength(detail: number): void {
  const m = slotMaterial('blob') as THREE.MeshBasicMaterial;
  m.opacity = detail <= 0 ? 0.5 : 0.32;
}

/** Build every slot material + atlas now (e.g. behind a loading bar). */
export function preloadDecorMaterials(): void {
  const all: Slot[] = ['paint', 'plastic', 'gloss', 'fabric', 'wood', 'metal', 'chrome', 'clear', 'glow', 'screen', 'print', 'leaf', 'stone', 'perf', 'cardboard', 'rug', 'louver', 'soil', 'blob'];
  for (const s of all) slotMaterial(s);
}
