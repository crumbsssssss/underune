/**
 * Encrypted storage for secrets (the community sign-in token).
 *
 * In the app the encrypt/decrypt functions come from Electron's asynchronous
 * safeStorage API, which uses the operating system's protection (DPAPI on
 * Windows, Keychain on macOS, libsecret on Linux). Secrets are never written
 * to logs. A decrypted value is kept in memory so every request does not have
 * to decrypt it again.
 */
import type { Database } from '../db/database';
import type { Logger } from '../core/logger';

export interface Cipher {
  available: () => Promise<boolean>;
  encrypt: (plain: string) => Promise<Buffer>;
  /** `reEncrypt` is true when the OS rotated its key and the value should be stored again. */
  decrypt: (data: Buffer) => Promise<{ value: string; reEncrypt: boolean }>;
}

export class SecretStore {
  private readonly cache = new Map<string, string>();

  constructor(private readonly db: Database, private readonly cipher: Cipher, private readonly log: Logger) {}

  async isEncrypted(): Promise<boolean> {
    return this.cipher.available().catch(() => false);
  }

  async set(key: string, value: string): Promise<void> {
    const encrypted = await this.isEncrypted();
    const stored = encrypted ? `enc:${(await this.cipher.encrypt(value)).toString('base64')}` : `plain:${value}`;
    if (!encrypted) this.log.warn('OS encryption is unavailable; the secret is stored without encryption', { key });
    this.db.run('INSERT INTO secrets (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, stored);
    this.cache.set(key, value);
  }

  async get(key: string): Promise<string | null> {
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    const row = this.db.get<{ value: string }>('SELECT value FROM secrets WHERE key = ?', key);
    if (!row) return null;
    try {
      if (row.value.startsWith('enc:')) {
        const { value, reEncrypt } = await this.cipher.decrypt(Buffer.from(row.value.slice(4), 'base64'));
        if (reEncrypt) await this.set(key, value);
        this.cache.set(key, value);
        return value;
      }
      if (row.value.startsWith('plain:')) {
        const value = row.value.slice(6);
        this.cache.set(key, value);
        return value;
      }
    } catch {
      this.log.warn('A stored secret could not be decrypted and was discarded', { key });
      this.delete(key);
    }
    return null;
  }

  delete(key: string): void {
    this.cache.delete(key);
    this.db.run('DELETE FROM secrets WHERE key = ?', key);
  }
}

/** Used by tests: no real encryption. */
export const plainCipher: Cipher = {
  available: async () => false,
  encrypt: async (s) => Buffer.from(s, 'utf8'),
  decrypt: async (b) => ({ value: b.toString('utf8'), reEncrypt: false })
};
/* Made by Crumbs + 21kid */
