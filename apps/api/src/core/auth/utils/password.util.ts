import { pbkdf2Sync, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Enterprise-grade PBKDF2 Password Hashing Utility
 * - Algorithm: SHA-512
 * - Iterations: 100,000
 * - Key Length: 64 bytes (512 bits)
 * - Format: `${salt}:${hash}`
 * - Verification uses constant-time comparison (timingSafeEqual)
 */
export class PasswordUtil {
  private static readonly ITERATIONS = 100_000;
  private static readonly KEY_LEN = 64;
  private static readonly DIGEST = 'sha512';

  static hash(password: string): string {
    const salt = randomBytes(16).toString('hex');
    const hash = pbkdf2Sync(
      password,
      salt,
      this.ITERATIONS,
      this.KEY_LEN,
      this.DIGEST,
    ).toString('hex');
    return `${salt}:${hash}`;
  }

  static verify(password: string, combinedHash: string): boolean {
    if (!password || !combinedHash) return false;
    const parts = combinedHash.split(':');
    if (parts.length !== 2) return false;

    const [salt, storedHash] = parts;
    if (!salt || !storedHash) return false;

    try {
      const computedHash = pbkdf2Sync(
        password,
        salt,
        this.ITERATIONS,
        this.KEY_LEN,
        this.DIGEST,
      ).toString('hex');

      const bufStored = Buffer.from(storedHash, 'hex');
      const bufComputed = Buffer.from(computedHash, 'hex');

      if (bufStored.length !== bufComputed.length) return false;
      return timingSafeEqual(bufStored, bufComputed);
    } catch {
      return false;
    }
  }
}
