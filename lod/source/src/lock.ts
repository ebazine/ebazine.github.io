// A password on one assessment. What the browser stores is then encrypted (AES-256-GCM, key from PBKDF2).
// The password itself is never stored, and the key lives only in the memory of the open page.
import type { Case } from './engine/types';

/** What is stored in place of an assessment with a password. The label is chosen by the user and can be read without it. */
export interface Sealed { id: string; locked: 1; label: string; updatedAt: string; rounds: number; salt: Uint8Array; iv: Uint8Array; data: Uint8Array }
export interface Key { key: CryptoKey; salt: Uint8Array; rounds: number; label: string }
export const MIN_PASSWORD = 12;
const ROUNDS = 600000;
export const isSealed = (x: unknown): x is Sealed => !!x && typeof x === 'object' && (x as Sealed).locked === 1;
const fresh = (n: number) => crypto.getRandomValues(new Uint8Array(n)), text = new TextEncoder();

async function derive(password: string, salt: Uint8Array, rounds: number) {
  // The same letters can be written in two ways on a Mac and on Windows, such as é. NFC makes them one.
  const base = await crypto.subtle.importKey('raw', text.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: rounds, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function newKey(password: string, label: string): Promise<Key> { const salt = fresh(16); return { key: await derive(password, salt, ROUNDS), salt, rounds: ROUNDS, label }; }
export const keyFor = async (s: Sealed, password: string): Promise<Key> => ({ key: await derive(password, s.salt, s.rounds), salt: s.salt, rounds: s.rounds, label: s.label });
/** The id is bound to the content, so that one sealed assessment cannot be put in the place of another. */
export async function seal(c: Case, k: Key): Promise<Sealed> {
  const iv = fresh(12), data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: text.encode(c.id) }, k.key, text.encode(JSON.stringify(c))));
  return { id: c.id, locked: 1, label: k.label, updatedAt: c.updatedAt, rounds: k.rounds, salt: k.salt, iv, data };
}
/** Fails when the key is wrong or the content was changed. */
export async function unseal(s: Sealed, k: Key): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource, additionalData: text.encode(s.id) }, k.key, s.data as BufferSource)));
}
