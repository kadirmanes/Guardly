import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { decideSentinelAction, EXPIRY_GRACE_MS, STALE_LOCATION_MS } from './sentinel';

const ts = (ms: number) => ({ toMillis: () => ms }) as any;
const NOW = 1_800_000_000_000;

test('ended or triggered journeys are ignored', () => {
  for (const status of ['ended', 'triggered']) {
    assert.equal(decideSentinelAction({ status, expiresAt: ts(0) }, NOW), 'none');
  }
});

test('expired journey past grace period is expired', () => {
  const j = { status: 'active', expiresAt: ts(NOW - EXPIRY_GRACE_MS - 1), location: { updatedAt: ts(NOW) } };
  assert.equal(decideSentinelAction(j, NOW), 'expire');
});

test('expired journey within grace period waits for the phone', () => {
  const j = { status: 'active', expiresAt: ts(NOW - 1000), location: { updatedAt: ts(NOW) } };
  assert.equal(decideSentinelAction(j, NOW), 'none');
});

test('alert state is also expired by the server', () => {
  const j = { status: 'alert', expiresAt: ts(NOW - EXPIRY_GRACE_MS - 1) };
  assert.equal(decideSentinelAction(j, NOW), 'expire');
});

test('stale location triggers a single warning', () => {
  const j = { status: 'active', expiresAt: ts(NOW + 3_600_000), location: { updatedAt: ts(NOW - STALE_LOCATION_MS) } };
  assert.equal(decideSentinelAction(j, NOW), 'stale');
  assert.equal(decideSentinelAction({ ...j, staleNotifiedAt: ts(NOW) }, NOW), 'none');
});

test('journey with no location yet uses its start time', () => {
  const j = { status: 'active', expiresAt: ts(NOW + 3_600_000), startedAt: ts(NOW - STALE_LOCATION_MS - 1), location: null };
  assert.equal(decideSentinelAction(j, NOW), 'stale');
});

test('fresh journey is left alone', () => {
  const j = { status: 'active', expiresAt: ts(NOW + 60_000), location: { updatedAt: ts(NOW - 30_000) } };
  assert.equal(decideSentinelAction(j, NOW), 'none');
});

test('journeys without expiresAt (older app versions) are not expired', () => {
  const j = { status: 'active', location: { updatedAt: ts(NOW) } };
  assert.equal(decideSentinelAction(j, NOW), 'none');
});
