import { describe, expect, it } from 'vitest';
import {
  ALERT_COUNTDOWN_MS,
  CHECK_IN_INTERVAL_MS,
  CHECK_IN_RESPONSE_MS,
  EXTENSION_AFTER_ALERT_MS,
  REASON_CHECK_IN_MISSED,
  REASON_EXPIRED,
  clearCheckIn,
  createTimeline,
  evaluateTimeline,
  resumeAfterAlert,
  secondsUntil,
  startAlert,
  startCheckIn,
} from '../../src/lib/journeyTimeline';

const T0 = 1_000_000;

describe('journeyTimeline', () => {
  it('computes remaining seconds from the deadline, not from tick count', () => {
    const t = createTimeline(T0, 30);
    expect(secondsUntil(t.deadlineAt, T0)).toBe(30 * 60);
    // Arka planda zamanlayıcı 10 dakika hiç çalışmasa bile kalan süre doğru.
    expect(secondsUntil(t.deadlineAt, T0 + 10 * 60 * 1000)).toBe(20 * 60);
    expect(secondsUntil(t.deadlineAt, T0 + 99 * 60 * 1000)).toBe(0);
  });

  it('raises an alert when the journey time is up', () => {
    const t = createTimeline(T0, 10);
    expect(evaluateTimeline('active', t, T0 + 10 * 60 * 1000 - 1)).toEqual({ type: 'none' });
    expect(evaluateTimeline('active', t, T0 + 10 * 60 * 1000)).toEqual({ type: 'alert', reason: REASON_EXPIRED });
  });

  it('asks "are you ok?" every 15 minutes and alerts if unanswered', () => {
    const t = createTimeline(T0, 60);
    const due = T0 + CHECK_IN_INTERVAL_MS;
    expect(evaluateTimeline('active', t, due)).toEqual({ type: 'checkInDue' });

    const prompted = startCheckIn(t, due);
    expect(evaluateTimeline('active', prompted, due + 1000)).toEqual({ type: 'none' });
    expect(evaluateTimeline('active', prompted, due + CHECK_IN_RESPONSE_MS)).toEqual({
      type: 'alert',
      reason: REASON_CHECK_IN_MISSED,
    });

    const answered = clearCheckIn(prompted);
    expect(evaluateTimeline('active', answered, due + CHECK_IN_RESPONSE_MS)).toEqual({ type: 'none' });
    expect(answered.nextCheckInAt).toBe(due + CHECK_IN_INTERVAL_MS);
  });

  it('handles a missed check-in even if the app was asleep for a long time', () => {
    const t = startCheckIn(createTimeline(T0, 60), T0 + CHECK_IN_INTERVAL_MS);
    expect(evaluateTimeline('active', t, T0 + 40 * 60 * 1000).type).toBe('alert');
  });

  it('triggers after the alert countdown', () => {
    const t = startAlert(createTimeline(T0, 10), T0);
    expect(evaluateTimeline('alert', t, T0 + ALERT_COUNTDOWN_MS - 1)).toEqual({ type: 'none' });
    expect(evaluateTimeline('alert', t, T0 + ALERT_COUNTDOWN_MS)).toEqual({ type: 'trigger' });
  });

  it('does nothing in setup or triggered state', () => {
    const t = createTimeline(T0, 1);
    expect(evaluateTimeline('setup', t, T0 + 1e9)).toEqual({ type: 'none' });
    expect(evaluateTimeline('triggered', t, T0 + 1e9)).toEqual({ type: 'none' });
  });

  it('gives 5 extra minutes when resuming after an expired journey', () => {
    const expired = startAlert(createTimeline(T0, 10), T0 + 10 * 60 * 1000);
    const now = T0 + 11 * 60 * 1000;
    const resumed = resumeAfterAlert(expired, now);
    expect(resumed.deadlineAt).toBe(now + EXTENSION_AFTER_ALERT_MS);
    expect(resumed.alertDeadlineAt).toBeNull();
    expect(evaluateTimeline('active', resumed, now + 1000)).toEqual({ type: 'none' });
  });

  it('keeps the original deadline when resuming before it passed', () => {
    const t = startAlert(createTimeline(T0, 30), T0 + 60_000);
    expect(resumeAfterAlert(t, T0 + 70_000).deadlineAt).toBe(t.deadlineAt);
  });
});
