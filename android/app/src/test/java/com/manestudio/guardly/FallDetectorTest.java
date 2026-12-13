package com.manestudio.guardly;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FallDetectorTest {

    private static final double G = 9.81;

    @Test
    public void restingPhoneIsNotAFall() {
        FallDetector d = new FallDetector();
        for (long t = 0; t < 5000; t += 20) {
            assertEquals(-1, d.onSample(0, 0, G, t), 0);
        }
    }

    @Test
    public void freeFallFollowedByImpactIsAFall() {
        FallDetector d = new FallDetector();
        d.onSample(0, 0, G, 0);
        d.onSample(0, 0, 1.0, 100);
        d.onSample(0, 0, 1.5, 200);
        assertTrue(d.onSample(5, 5, 26, 500) > 0);
    }

    @Test
    public void impactTooLongAfterFreeFallIsIgnored() {
        FallDetector d = new FallDetector();
        d.onSample(0, 0, 1.0, 0);
        assertEquals(-1, d.onSample(0, 0, 30, 2000), 0);
    }

    @Test
    public void moderateShakeWithoutFreeFallIsIgnored() {
        FallDetector d = new FallDetector();
        assertEquals(-1, d.onSample(0, 0, 30, 0), 0);
    }

    @Test
    public void veryHardImpactAloneIsAFall() {
        FallDetector d = new FallDetector();
        assertTrue(d.onSample(0, 0, 45, 0) > 0);
    }

    @Test
    public void cooldownPreventsDuplicateAlarms() {
        FallDetector d = new FallDetector();
        assertTrue(d.onSample(0, 0, 45, 20_000) > 0);
        assertEquals(-1, d.onSample(0, 0, 45, 25_000), 0);
        assertTrue(d.onSample(0, 0, 45, 31_000) > 0);
    }
}
