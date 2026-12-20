/**
 * Detail material palette. Wherever an art material fits we reuse the shared getMaterial() instance
 * (frames = trim, brushed steel = metal, sills = wood …) so detail matches the level surfaces. A few
 * fixture finishes have no art equivalent (painted white fittings, chrome, dark voids, LEDs); those
 * are created once, cached for the session and flagged `userData.shared` like the art materials.
 */
import * as THREE from 'three';
import { getMaterial } from '../../art';

export type DetailMat =
  | 'frame'        // dark anodised frames: door/window casings, glazing profiles, shadow gaps
  | 'steel'        // brushed steel (art 'metal'): corner guards, door guide channels, pipes, trays
  | 'wood'         // light wood (art 'wood'): window boards
  | 'concrete'     // art 'concrete': basement sills
  | 'white'        // painted white fittings on walls: outlets, switches, thermostats, emergency lights
  | 'ceilWhite'    // the same paint on ceilings, with the ceiling's bounce-light lift
  | 'chrome'       // polished metal: sprinkler heads, handrail caps
  | 'dark'         // near-black voids: outlet slots, cable jackets
  | 'throat'       // shadowed duct throat behind diffusers / grilles (dark, not black)
  | 'ledGreen'     // tiny status LEDs
  | 'ledRed'
  | 'lens'         // emergency light lenses (faint warm glow)
  | 'pipeTeal'     // painted service pipes (basement)
  | 'pipeRed'      // sprinkler main
  | 'screen';      // thermostat display (dark glass with a faint cyan glow)

const cache = new Map<DetailMat, THREE.Material>();

function shared<T extends THREE.Material>(m: T, name: string): T {
  m.name = `detail:${name}`;
  m.userData.shared = true;
  return m;
}

export function detailMaterial(name: DetailMat): THREE.Material {
  const hit = cache.get(name);
  if (hit) return hit;
  let m: THREE.Material;
  switch (name) {
    case 'frame':
      m = getMaterial('trim');
      break;
    case 'steel':
      m = getMaterial('metal');
      break;
    case 'wood':
      m = getMaterial('wood');
      break;
    case 'concrete':
      m = getMaterial('concrete');
      break;
    case 'white':
      m = shared(new THREE.MeshStandardMaterial({ color: '#efede7', roughness: 0.42, metalness: 0 }), name);
      break;
    case 'ceilWhite':
      // Downward faces only get the hemisphere's ground fill: lift them like the art ceiling does.
      m = shared(
        new THREE.MeshStandardMaterial({
          color: '#f1efe9', roughness: 0.5, metalness: 0, emissive: new THREE.Color('#fffaf2'), emissiveIntensity: 0.22,
        }),
        name,
      );
      break;
    case 'chrome':
      m = shared(new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.18, metalness: 1 }), name);
      break;
    case 'dark':
      m = shared(new THREE.MeshStandardMaterial({ color: '#1d2126', roughness: 0.85, metalness: 0.1 }), name);
      break;
    case 'throat':
      m = shared(new THREE.MeshStandardMaterial({ color: '#6a7078', roughness: 0.9, metalness: 0.1 }), name);
      break;
    case 'ledGreen':
      m = shared(new THREE.MeshStandardMaterial({ color: '#0d2a14', emissive: new THREE.Color('#3dff7a'), emissiveIntensity: 2.2 }), name);
      break;
    case 'ledRed':
      m = shared(new THREE.MeshStandardMaterial({ color: '#2a0d0d', emissive: new THREE.Color('#ff4a3a'), emissiveIntensity: 1.6 }), name);
      break;
    case 'lens':
      m = shared(
        new THREE.MeshStandardMaterial({ color: '#fbf6ea', roughness: 0.25, emissive: new THREE.Color('#fff1d6'), emissiveIntensity: 0.55 }),
        name,
      );
      break;
    case 'pipeTeal':
      m = shared(new THREE.MeshStandardMaterial({ color: '#5d8c88', roughness: 0.45, metalness: 0.35 }), name);
      break;
    case 'pipeRed':
      m = shared(new THREE.MeshStandardMaterial({ color: '#a8493d', roughness: 0.5, metalness: 0.3 }), name);
      break;
    case 'screen':
      m = shared(
        new THREE.MeshStandardMaterial({ color: '#10161a', roughness: 0.15, metalness: 0.2, emissive: new THREE.Color('#7fe3d6'), emissiveIntensity: 0.35 }),
        name,
      );
      break;
  }
  cache.set(name, m);
  return m;
}
