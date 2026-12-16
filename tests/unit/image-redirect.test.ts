import { describe, expect, it } from 'vitest';
import { sniffImage } from '@/lib/image';
import { safeNext } from '@/lib/safe-redirect';

describe('sniffImage', () => {
  it('recognises JPEG, PNG and WebP by magic bytes', () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffImage(new Uint8Array([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')]))).toBe('webp');
  });
  it('rejects HTML, SVG, empty and truncated input', () => {
    for (const s of ['<html>', '<svg xmlns=', '']) expect(sniffImage(Buffer.from(s))).toBeNull();
    expect(sniffImage(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe('safeNext', () => {
  it('keeps same-site paths', () => { expect(safeNext('/payroll')).toBe('/payroll'); expect(safeNext('/campaigns/1?tab=x')).toBe('/campaigns/1?tab=x'); });
  it.each(['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '', null, undefined])('sends %s to /', v => expect(safeNext(v as any)).toBe('/'));
});

