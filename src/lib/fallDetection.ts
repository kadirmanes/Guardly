/**
 * Düşme algılama mantığı (yerel Android sürümüyle aynı: FallDetector.java).
 * Önce kısa bir serbest düşüş, ardından 1 saniye içinde sert bir darbe gelirse düşme sayılır.
 * Serbest düşüş olmadan da çok sert bir darbe düşme sayılır. İki algılama arası en az 10 sn.
 */
export const FREE_FALL_THRESHOLD = 3;
export const IMPACT_THRESHOLD = 25;
export const HARD_IMPACT_THRESHOLD = 40;
export const IMPACT_WINDOW_MS = 1000;
export const COOLDOWN_MS = 10_000;

export const createFallDetector = () => {
  let lastFreeFallAt = -1;
  let lastFallAt = -COOLDOWN_MS;

  return {
    /** Düşme algılandıysa darbe büyüklüğünü, aksi halde -1 döndürür. */
    onSample(x: number, y: number, z: number, timestampMs: number): number {
      const magnitude = Math.sqrt(x * x + y * y + z * z);
      if (magnitude < FREE_FALL_THRESHOLD) {
        lastFreeFallAt = timestampMs;
        return -1;
      }
      const afterFreeFall = lastFreeFallAt >= 0 && timestampMs - lastFreeFallAt <= IMPACT_WINDOW_MS;
      const isFall = (afterFreeFall && magnitude >= IMPACT_THRESHOLD) || magnitude >= HARD_IMPACT_THRESHOLD;
      if (isFall && timestampMs - lastFallAt >= COOLDOWN_MS) {
        lastFallAt = timestampMs;
        lastFreeFallAt = -1;
        return magnitude;
      }
      return -1;
    },
    reset() {
      lastFreeFallAt = -1;
      lastFallAt = -COOLDOWN_MS;
    },
  };
};
