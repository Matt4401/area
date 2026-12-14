import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Encryption keys of the stored tokens, by version; `current` encrypts (ADR-0023). */
export interface Keyring {
  readonly current: number;
  readonly keys: ReadonlyMap<number, Buffer>;
}

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
/** 96-bit random nonce, GCM's standard size. */
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Parses `<version>:<base64 of 32 bytes>` entries separated by commas. The error never quotes a
 * key, so it can reach the startup error.
 */
export function parseKeyring(value: string): Keyring {
  const keys = new Map<number, Buffer>();
  for (const [index, entry] of value.split(',').entries()) {
    const match = /^\s*(\d{1,9}):([A-Za-z0-9+/]+={0,2})\s*$/.exec(entry);
    if (!match) throw new Error(`entry ${index + 1} is not <version>:<base64 key>`);
    const version = Number(match[1]);
    const key = Buffer.from(match[2]!, 'base64');
    if (version < 1) throw new Error(`entry ${index + 1}: versions start at 1`);
    if (key.length !== KEY_BYTES) {
      throw new Error(`key version ${version} is ${key.length} bytes, not ${KEY_BYTES}`);
    }
    if (keys.has(version)) throw new Error(`key version ${version} is set twice`);
    keys.set(version, key);
  }
  return { current: Math.max(...keys.keys()), keys };
}

/** A token could not be decrypted: altered, moved to another row, or its key was removed. */
export class TokenDecryptionError extends Error {
  override readonly name = 'TokenDecryptionError';
}

/**
 * AES-256-GCM for the tokens `credentials` stores (ADR-0023, SEC-CRYPTO). A sealed value is
 * `nonce ‖ ciphertext ‖ tag`. The `context` (which user, service and field the token belongs
 * to) is authenticated but not stored: a value copied to another row or field fails to decrypt.
 */
export class TokenCipher {
  constructor(private readonly keyring: Keyring) {}

  /** Version of the key `encrypt` uses; stored next to the ciphertext. */
  get currentKeyVersion(): number {
    return this.keyring.current;
  }

  encrypt(plaintext: string, context: string): Buffer {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key(this.keyring.current), nonce, {
      authTagLength: TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]);
  }

  decrypt(sealed: Buffer, keyVersion: number, context: string): string {
    if (sealed.length < NONCE_BYTES + TAG_BYTES) throw new TokenDecryptionError('value too short');
    const decipher = createDecipheriv(
      ALGORITHM,
      this.key(keyVersion),
      sealed.subarray(0, NONCE_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    try {
      return Buffer.concat([
        decipher.update(sealed.subarray(NONCE_BYTES, sealed.length - TAG_BYTES)),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new TokenDecryptionError('authentication failed: value, context or key mismatch');
    }
  }

  private key(version: number): Buffer {
    const key = this.keyring.keys.get(version);
    if (!key) throw new TokenDecryptionError(`key version ${version} is not configured`);
    return key;
  }
}
