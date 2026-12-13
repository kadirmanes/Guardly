import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/firebase/config', () => ({ auth: { currentUser: null } }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  CapacitorHttp: { post: vi.fn() },
}));

const { buildCommitBody, fieldPaths, toFirestoreValue } = await import('../../src/firebase/rest');

describe('Firestore REST encoding', () => {
  it('encodes primitive and nested values', () => {
    expect(toFirestoreValue(3)).toEqual({ integerValue: '3' });
    expect(toFirestoreValue(3.5)).toEqual({ doubleValue: 3.5 });
    expect(toFirestoreValue('x')).toEqual({ stringValue: 'x' });
    expect(toFirestoreValue(null)).toEqual({ nullValue: null });
    expect(toFirestoreValue(new Date('2026-01-01T00:00:00Z'))).toEqual({ timestampValue: '2026-01-01T00:00:00.000Z' });
    expect(toFirestoreValue({ a: [true] })).toEqual({
      mapValue: { fields: { a: { arrayValue: { values: [{ booleanValue: true }] } } } },
    });
  });

  it('builds update masks for nested fields and skips undefined', () => {
    expect(fieldPaths({ location: { latitude: 1, longitude: 2, batteryLevel: undefined }, status: 'x' })).toEqual([
      'location.latitude',
      'location.longitude',
      'status',
    ]);
  });

  it('builds a commit that only updates an existing document', () => {
    const body = buildCommitBody('proj', {
      collection: 'journeys',
      docId: 'abc',
      data: { location: { latitude: 41.1, longitude: 29.2, accuracy: 5 } },
      serverTimestampPaths: ['location.updatedAt'],
    });
    const write = body.writes[0];
    expect(write.update.name).toBe('projects/proj/databases/(default)/documents/journeys/abc');
    expect(write.currentDocument).toEqual({ exists: true });
    expect(write.updateMask.fieldPaths).toEqual(['location.latitude', 'location.longitude', 'location.accuracy']);
    expect(write.updateTransforms).toEqual([{ fieldPath: 'location.updatedAt', setToServerValue: 'REQUEST_TIME' }]);
  });
});
