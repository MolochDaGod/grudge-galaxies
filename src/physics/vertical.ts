/**
 * Vertical motion for the player capsule, kept pure so it can be unit-tested without Rapier.
 *
 * Action-game conventions:
 *  - Coyote time: a jump still works for a short moment after walking off a ledge.
 *  - Jump buffer: a jump pressed just before landing fires on touchdown instead of being lost.
 *  - Terminal velocity: falls stop accelerating, so a long drop can't build a speed that skips through thin ground.
 *  - Ceiling bump: rising into a roof ends the rise at once, instead of sticking to it until gravity wins.
 */
export const GRAVITY = -24; // a little heavier than earth: snappier jumps and falls for a third-person action game
export const JUMP_V = 8.2;
export const TERMINAL_V = -55; // m/s
export const COYOTE_S = 0.12;
export const BUFFER_S = 0.12;

export interface VState { vy: number; grounded: boolean; sinceGround: number; jumpQueued: number }
// starts as if it has been airborne for a while, so a never-grounded state gets no coyote jump
export const newVState = (): VState => ({ vy: 0, grounded: false, sinceGround: COYOTE_S + 1, jumpQueued: -1 });
/** a hard stop (teleport, respawn, un-sticking): no speed, and any buffered jump is dropped */
export function resetV(s: VState) { s.vy = 0; s.jumpQueued = -1; }

/** could a jump start right now (on the ground, or within coyote time)? */
export const canJump = (s: VState) => s.grounded || s.sinceGround <= COYOTE_S;
/** start a jump unconditionally: for a press that was valid when made but reaches physics after a wind-up */
export function forceJump(s: VState) { s.vy = JUMP_V; s.grounded = false; s.sinceGround = COYOTE_S + 1; s.jumpQueued = -1; }

/** ask for a jump; it fires now if allowed, else within the buffer window */
export function requestJump(s: VState) { s.jumpQueued = BUFFER_S; }

/** before the collision query: the vertical speed to try this frame */
export function preMove(s: VState, dt: number, swimDepth = 0): number {
  s.sinceGround = s.grounded ? 0 : s.sinceGround + dt;
  if (s.jumpQueued >= 0) {
    if (s.grounded || s.sinceGround <= COYOTE_S) { s.vy = JUMP_V; s.grounded = false; s.sinceGround = COYOTE_S + 1; s.jumpQueued = -1; }
    else { s.jumpQueued -= dt; if (s.jumpQueued < 0) s.jumpQueued = -1; }
  }
  if (swimDepth > 1.2) s.vy = Math.max(s.vy, -2); // floating in deep water
  s.vy = s.grounded && s.vy <= 0 ? -1 : Math.max(TERMINAL_V, s.vy + GRAVITY * dt);
  return s.vy;
}

/** after the collision query: tryDy is what was asked for, gotDy what the controller allowed */
export function postMove(s: VState, tryDy: number, gotDy: number, grounded: boolean) {
  s.grounded = grounded;
  if (grounded && s.vy < 0) s.vy = 0;
  // rising is only ever cut short by something overhead, so any shortfall means the head hit a ceiling
  if (s.vy > 0 && tryDy > 1e-4 && gotDy < tryDy - 1e-4) s.vy = 0;
}
