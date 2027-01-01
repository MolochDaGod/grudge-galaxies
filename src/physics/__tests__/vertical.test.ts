import { describe, it, expect } from 'vitest';
import { newVState, preMove, postMove, requestJump, JUMP_V, TERMINAL_V, COYOTE_S } from '../vertical';

const dt = 1 / 60;
const frame = (s: ReturnType<typeof newVState>, grounded: boolean, blockUp = false) => {
  const tryDy = preMove(s, dt) * dt;
  postMove(s, tryDy, blockUp && tryDy > 0 ? 0 : tryDy, grounded);
};

describe('vertical motion', () => {
  it('jumps from the ground', () => {
    const s = newVState(); frame(s, true);
    requestJump(s); frame(s, false);
    expect(s.vy).toBeGreaterThan(JUMP_V - 1);
  });
  it('coyote time: a jump just after leaving a ledge still works, a late one does not', () => {
    const s = newVState(); frame(s, true);
    for (let i = 0; i < 5; i++) frame(s, false); // ~0.08 s in the air
    requestJump(s); frame(s, false);
    expect(s.vy).toBeGreaterThan(JUMP_V - 1);
    const late = newVState(); frame(late, true);
    for (let i = 0; i < Math.ceil((COYOTE_S + 0.1) / dt); i++) frame(late, false);
    requestJump(late); frame(late, false);
    expect(late.vy).toBeLessThan(0);
  });
  it('jump buffer: pressed just before landing, it fires on touchdown', () => {
    const s = newVState(); s.vy = -5; s.sinceGround = 2; // a long fall, well past coyote time
    requestJump(s); frame(s, false); // still falling
    frame(s, true); // land
    frame(s, true); // the buffered jump fires
    expect(s.vy).toBeGreaterThan(JUMP_V - 1);
  });
  it('a buffered jump expires if you never land', () => {
    const s = newVState(); s.sinceGround = 5; requestJump(s);
    for (let i = 0; i < 30; i++) frame(s, false);
    frame(s, true); frame(s, true);
    expect(s.vy).toBeLessThanOrEqual(0);
  });
  it('falls stop accelerating at terminal velocity', () => {
    const s = newVState(); s.sinceGround = 5;
    for (let i = 0; i < 600; i++) frame(s, false);
    expect(s.vy).toBe(TERMINAL_V);
  });
  it('hitting a ceiling ends the rise', () => {
    const s = newVState(); frame(s, true); requestJump(s); frame(s, false);
    frame(s, false, true);
    expect(s.vy).toBeLessThanOrEqual(0);
  });
});

describe('jump after a wind-up', () => {
  it('a press made within coyote time still jumps when the wind-up ends later', async () => {
    const { canJump, forceJump } = await import('../vertical');
    const s = newVState(); frame(s, true);
    for (let i = 0; i < 4; i++) frame(s, false); // pressed ~0.07 s after the ledge
    const ok = canJump(s);
    for (let i = 0; i < 5; i++) frame(s, false); // the 0.08 s wind-up: now past coyote time
    expect(canJump(s)).toBe(false);
    if (ok) forceJump(s); else requestJump(s);
    frame(s, false);
    expect(s.vy).toBeGreaterThan(JUMP_V - 1);
  });
});

describe('edge cases from review', () => {
  it('a partly allowed rise into a ceiling still ends the jump', () => {
    const s = newVState(); frame(s, true); requestJump(s); frame(s, false);
    const tryDy = preMove(s, dt) * dt; postMove(s, tryDy, tryDy * 0.75, false);
    expect(s.vy).toBe(0);
  });
  it('resetV drops a buffered jump (teleport, flying, un-stick)', async () => {
    const { resetV } = await import('../vertical');
    const s = newVState(); requestJump(s); resetV(s);
    frame(s, true); frame(s, true);
    expect(s.vy).toBeLessThanOrEqual(0);
  });
});
