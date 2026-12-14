import { randomBytes } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { type Keyring, parseKeyring, TokenCipher, TokenDecryptionError } from './token-cipher.ts';

const key = () => randomBytes(32);
const ring = (...versions: number[]): Keyring => {
  const keys = new Map(versions.map((v) => [v, key()]));
  return { current: Math.max(...versions), keys };
};
const TOKEN = 'ghu_16C7e42F292c6912E7710c838347Ae178B4a';
const CONTEXT = 'user-1:github:access';

describe('TokenCipher', () => {
  test('decrypts what it encrypted, and the sealed value does not contain the token', () => {
    const cipher = new TokenCipher(ring(1));
    const sealed = cipher.encrypt(TOKEN, CONTEXT);
    expect(cipher.decrypt(sealed, 1, CONTEXT)).toBe(TOKEN);
    expect(sealed.includes(Buffer.from(TOKEN))).toBe(false);
    expect(sealed.length).toBe(12 + TOKEN.length + 16);
  });

  test('a fresh nonce every time: the same token never seals the same way', () => {
    const cipher = new TokenCipher(ring(1));
    expect(cipher.encrypt(TOKEN, CONTEXT).equals(cipher.encrypt(TOKEN, CONTEXT))).toBe(false);
  });

  test.each([
    ['nonce', 0],
    ['ciphertext', 12],
    ['tag', -1],
  ])('one flipped bit in the %s is detected', (_part, offset) => {
    const cipher = new TokenCipher(ring(1));
    const sealed = cipher.encrypt(TOKEN, CONTEXT);
    const at = offset < 0 ? sealed.length + offset : offset;
    sealed[at]! ^= 1;
    expect(() => cipher.decrypt(sealed, 1, CONTEXT)).toThrow(TokenDecryptionError);
  });

  test('another context (row or field) is refused', () => {
    const cipher = new TokenCipher(ring(1));
    const sealed = cipher.encrypt(TOKEN, CONTEXT);
    expect(() => cipher.decrypt(sealed, 1, 'user-2:github:access')).toThrow(TokenDecryptionError);
    expect(() => cipher.decrypt(sealed, 1, 'user-1:github:refresh')).toThrow(TokenDecryptionError);
  });

  test('encrypts with the highest version and still reads the older ones', () => {
    const old = ring(1);
    const sealedV1 = new TokenCipher(old).encrypt(TOKEN, CONTEXT);
    const rotated = new TokenCipher({
      current: 2,
      keys: new Map([...old.keys, [2, key()]]),
    });
    expect(rotated.currentKeyVersion).toBe(2);
    expect(rotated.decrypt(sealedV1, 1, CONTEXT)).toBe(TOKEN);
    expect(rotated.decrypt(rotated.encrypt(TOKEN, CONTEXT), 2, CONTEXT)).toBe(TOKEN);
  });

  test('a removed key or a truncated value is refused', () => {
    const cipher = new TokenCipher(ring(2));
    expect(() => cipher.decrypt(cipher.encrypt(TOKEN, CONTEXT), 1, CONTEXT)).toThrow(
      /key version 1 is not configured/,
    );
    expect(() => cipher.decrypt(Buffer.alloc(27), 2, CONTEXT)).toThrow(TokenDecryptionError);
  });

  test('errors never carry the token', () => {
    const cipher = new TokenCipher(ring(1));
    const sealed = cipher.encrypt(TOKEN, CONTEXT);
    sealed[20]! ^= 1;
    const error = (() => {
      try {
        return cipher.decrypt(sealed, 1, CONTEXT);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(TokenDecryptionError);
    expect(String(error)).not.toContain(TOKEN);
    expect(String(error)).not.toContain(CONTEXT);
  });
});

describe('parseKeyring', () => {
  const b64 = (bytes: Buffer) => bytes.toString('base64');

  test('reads versioned keys; the highest version is current', () => {
    const one = key();
    const two = key();
    const parsed = parseKeyring(` 2:${b64(two)} , 1:${b64(one)}`);
    expect(parsed.current).toBe(2);
    expect(parsed.keys.get(1)?.equals(one)).toBe(true);
    expect(parsed.keys.get(2)?.equals(two)).toBe(true);
  });

  test.each([
    ['no version', b64(randomBytes(32)), /not <version>:<base64 key>/],
    ['a 16-byte key', `1:${b64(randomBytes(16))}`, /16 bytes, not 32/],
    ['version 0', `0:${b64(randomBytes(32))}`, /versions start at 1/],
    ['a duplicated version', `1:${b64(randomBytes(32))},1:${b64(randomBytes(32))}`, /set twice/],
  ])('refuses %s, without quoting the key', (_case, value, reason) => {
    let message = '';
    try {
      parseKeyring(value);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(reason);
    for (const part of value.split(/[,:]/))
      if (part.length > 8) expect(message).not.toContain(part);
  });
});
