import { Injectable } from '@nestjs/common';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

@Injectable()
export class PasswordService {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16).toString('hex');
    const key = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
    // Store algorithm, work factors and salt with the hash for future login verification.
    return `scrypt$131072$8$1$${salt}$${key.toString('hex')}`;
  }


  async verify(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');

    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return false;
    }

    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = parts[4];
    const originalHash = parts[5];

    if (N !== 131072 || r !== 8 || p !== 1) {
      return false;
    }

    // Verifichiamo il formato e la lunghezza di salt e hash.
    if (!/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{128}$/.test(originalHash)) {
      return false;
    }

    const storedKey = Buffer.from(originalHash, 'hex');

    const computedKey = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, { N, r, p, maxmem: 256 * 1024 * 1024 }, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        },
      );
    });

    return timingSafeEqual(storedKey, computedKey);
  }


}
