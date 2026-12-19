/** Tunables shared by engine modules. */
export const CONFIG = {
  FIXED_DT: 1 / 60,
  MAX_STEPS_PER_FRAME: 5,
  GRAVITY: -16,              // a bit snappier than 9.81 for a game feel
  // player
  PLAYER_RADIUS: 0.3,
  PLAYER_HALF_HEIGHT: 0.55,  // capsule segment half height → total height 1.7
  EYE_HEIGHT: 1.6,           // from feet
  WALK_SPEED: 4.2,
  AIR_CONTROL: 0.35,
  JUMP_SPEED: 6.2,           // apex ≈ 1.2 m with GRAVITY -16
  PLAYER_MASS: 75,
  STEP_HEIGHT: 0.3,
  MAX_SLOPE_DEG: 46,
  // grabbing / forced perspective
  REACH: 3.2,                // max distance (m) from eye to a prop surface to grab it
  MAX_HOLD_DIST: 90,         // ray length while holding
  MIN_SCALE: 0.08,
  MAX_SCALE: 60,
  MIN_HOLD_DIST: 0.35,       // held object centre never closer than this to the eye
  HOLD_SEARCH_STEPS: 48,
  HOLD_REFINE_STEPS: 10,
  HOLD_SKIN: 0.985,          // final placement pulled slightly toward the camera
  ROTATE_STEP_DEG: 15,
  // collision groups (membership bits)
  GROUP_WORLD: 0x0001,
  GROUP_PROP: 0x0002,
  GROUP_PLAYER: 0x0004,
  GROUP_SENSOR: 0x0008,
  GROUP_FIELD: 0x0010,       // scope barriers: block props, not player
  GROUP_PROPS_ONLY: 0x0020,  // solids with layer 'propsOnly'
} as const;
