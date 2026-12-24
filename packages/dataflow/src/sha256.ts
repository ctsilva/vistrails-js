/**
 * @module Sha256
 * SHA-256 of short texts, without waiting.
 *
 * The browser has a faster one, but only as a promise. Signatures are needed while the page is
 * drawn, so this one answers at once. Use `digest` for bulk data.
 */

const WORD_BITS = 32;
const BLOCK_WORDS = 16;
const ROUNDS = 64;
/** The last block ends with the length of the text, in two words. */
const LENGTH_WORDS = 2;

// The standard takes its constants from the fractional parts of roots of the first primes.
const primes: number[] = [];
for (let n = 2; primes.length < ROUNDS; n++) if (primes.every((prime) => n % prime)) primes.push(n);
const fraction = (root: number) => ((root - Math.floor(root)) * 2 ** WORD_BITS) | 0;
const ROUND_CONSTANTS = primes.map((prime) => fraction(Math.cbrt(prime)));
const START = primes.slice(0, 8).map((prime) => fraction(Math.sqrt(prime)));

const rotate = (x: number, bits: number) => (x >>> bits) | (x << (WORD_BITS - bits));

/** Hash bytes to 64 hexadecimal digits. */
export function sha256(bytes: Uint8Array): string {
  const blockCount = Math.ceil((bytes.length + 1 + 4 * LENGTH_WORDS) / (4 * BLOCK_WORDS));
  const words = new Int32Array(blockCount * BLOCK_WORDS);
  bytes.forEach((byte, i) => (words[i >> 2] |= byte << (24 - 8 * (i % 4))));
  words[bytes.length >> 2] |= 0x80 << (24 - 8 * (bytes.length % 4));
  words[words.length - 2] = Math.floor(bytes.length / 2 ** (WORD_BITS - 3));
  words[words.length - 1] = bytes.length << 3;
  const state = Int32Array.from(START);
  for (let start = 0; start < words.length; start += BLOCK_WORDS)
    addBlock(state, words.subarray(start, start + BLOCK_WORDS));
  return Array.from(state, (word) => (word >>> 0).toString(16).padStart(8, '0')).join('');
}

function addBlock(state: Int32Array, block: Int32Array): void {
  const w = new Int32Array(ROUNDS);
  w.set(block);
  for (let i = BLOCK_WORDS; i < ROUNDS; i++) {
    const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = w[i - 16] + s0 + w[i - 7] + s1;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < ROUNDS; i++) {
    const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + ROUND_CONSTANTS[i] + w[i]) | 0;
    const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) | 0, c, b, a, (t1 + t2) | 0];
  }
  [a, b, c, d, e, f, g, h].forEach((value, i) => (state[i] += value));
}
