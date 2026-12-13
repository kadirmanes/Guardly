package com.manestudio.guardly;

/**
 * İvmeölçer verisinden düşme algılayan saf mantık (Android bağımlılığı yok, birim testi yazılabilir).
 *
 * Algoritma: önce kısa bir serbest düşüş (toplam ivme yerçekiminin belirgin altına iner),
 * ardından kısa süre içinde sert bir darbe (toplam ivme eşiğin üstüne çıkar) gelirse düşme sayılır.
 * Sadece sert darbe (serbest düşüş olmadan) çok yüksekse yine düşme sayılır.
 * Art arda yanlış alarmları önlemek için iki algılama arasında bekleme süresi vardır.
 */
public class FallDetector {

    /** Serbest düşüş eşiği (m/s²). Dururken toplam ivme ~9.8'dir. */
    public static final double FREE_FALL_THRESHOLD = 3.0;
    /** Serbest düşüşten sonra beklenen darbe eşiği (m/s²). */
    public static final double IMPACT_THRESHOLD = 25.0;
    /** Serbest düşüş olmadan tek başına düşme sayılacak çok sert darbe eşiği (m/s²). */
    public static final double HARD_IMPACT_THRESHOLD = 40.0;
    /** Serbest düşüşten sonra darbenin gelmesi gereken en uzun süre (ms). */
    public static final long IMPACT_WINDOW_MS = 1000;
    /** İki düşme algılaması arasındaki en kısa süre (ms). */
    public static final long COOLDOWN_MS = 10_000;

    private long lastFreeFallAt = -1;
    private long lastFallAt = -COOLDOWN_MS;

    /**
     * Yeni bir ivme örneği işler.
     *
     * @return düşme algılandıysa darbe büyüklüğü (m/s²), aksi halde -1
     */
    public double onSample(double x, double y, double z, long timestampMs) {
        double magnitude = Math.sqrt(x * x + y * y + z * z);

        if (magnitude < FREE_FALL_THRESHOLD) {
            lastFreeFallAt = timestampMs;
            return -1;
        }

        boolean afterFreeFall = lastFreeFallAt >= 0 && timestampMs - lastFreeFallAt <= IMPACT_WINDOW_MS;
        boolean isFall = (afterFreeFall && magnitude >= IMPACT_THRESHOLD) || magnitude >= HARD_IMPACT_THRESHOLD;

        if (isFall && timestampMs - lastFallAt >= COOLDOWN_MS) {
            lastFallAt = timestampMs;
            lastFreeFallAt = -1;
            return magnitude;
        }
        return -1;
    }

    public void reset() {
        lastFreeFallAt = -1;
        lastFallAt = -COOLDOWN_MS;
    }
}
