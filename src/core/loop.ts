/** requestAnimationFrame loop with clamped dt. Returns a stop function. */
export function startLoop(step: (dt: number) => void): () => void {
  let last = performance.now();
  let raf = 0;
  const tick = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    step(dt);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
