/// <reference lib="webworker" />
/**
 * Navmesh tile builder (Web Worker): Recast runs here, off the main thread. Messages in: { id, tx, ty, positions,
 * indices } (transferred). Out: { id, tx, ty, data | null, ms, err }.
 */
import { initRecast, buildTile } from './tilegen';

self.onmessage = async (e: MessageEvent) => {
  const { id, tx, ty, positions, indices } = e.data;
  const t0 = performance.now();
  let data: Uint8Array | null = null, err = '';
  try {
    await initRecast();
    data = buildTile(tx, ty, positions, indices);
  } catch (x) { err = String((x as Error)?.message || x); }
  (self as unknown as Worker).postMessage({ id, tx, ty, data, ms: performance.now() - t0, err }, data ? [data.buffer] : []);
};
