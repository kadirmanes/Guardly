import { describe, expect, it } from 'vitest';
import { parsePayload } from '../../api/send-notification';

const base = { title: 'ACİL', body: 'Yardım', journeyId: 'journey-123456' };

describe('send-notification payload validation', () => {
  it('accepts a payload without tokens (recipients resolved on the server)', () => {
    const result = parsePayload(base);
    expect(result.ok).toBe(true);
  });

  it('rejects too many or malformed tokens', () => {
    expect(parsePayload({ ...base, tokens: Array(21).fill('x'.repeat(40)) }).ok).toBe(false);
    expect(parsePayload({ ...base, tokens: ['short'] }).ok).toBe(false);
  });

  it('rejects missing title, body or journeyId', () => {
    expect(parsePayload({ ...base, title: '' }).ok).toBe(false);
    expect(parsePayload({ ...base, body: 'x'.repeat(601) }).ok).toBe(false);
    expect(parsePayload({ ...base, journeyId: 'short' }).ok).toBe(false);
  });

  it('keeps only string data values and truncates them', () => {
    const result = parsePayload({ ...base, data: { a: 'x'.repeat(600), b: 1 as unknown as string } });
    expect(result.ok && result.payload.data).toEqual({ a: 'x'.repeat(500) });
  });
});
