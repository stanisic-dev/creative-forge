import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { safeKey, type Storage, type StoredObject } from './types.ts';

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** Files under one directory, served by the API at `publicBase/<key>`. */
export class LocalStorage implements Storage {
  readonly kind = 'local';
  constructor(
    private readonly root: string,
    private readonly publicBase: string,
  ) {}

  async put(key: string, bytes: Uint8Array, _mime: string): Promise<StoredObject> {
    const file = join(this.root, safeKey(key));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    return { key, url: `${this.publicBase.replace(/\/$/, '')}/${key}` };
  }

  async get(key: string): Promise<{ bytes: Uint8Array; mime: string } | undefined> {
    try {
      const bytes = await readFile(join(this.root, safeKey(key)));
      return {
        bytes: new Uint8Array(bytes),
        mime: MIME[key.split('.').pop() ?? ''] ?? 'application/octet-stream',
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }
}
