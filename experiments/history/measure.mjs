/**
 * node measure.mjs
 *
 * What a history of a mesh with a million vertices costs: new colors, a move of everything, and 50
 * strokes of a brush. In a shuffled mesh, neighbors are far apart in the arrays.
 */
import { createHash } from 'node:crypto';
import { History } from '@vistrails/history';

const SIDE = 1000;
const COUNT = SIDE * SIDE;
const native = (bytes) => createHash('sha256').update(bytes).digest('hex');
const megabytes = (bytes) => (bytes / 1e6).toFixed(1).padStart(7) + ' MB';

function shuffled() {
  const order = Uint32Array.from({ length: COUNT }, (_, i) => i);
  for (let i = COUNT - 1, seed = 1; i > 0; i--) {
    seed = (seed * 48271) % 2147483647;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function meshIn(order) {
  const positions = new Float32Array(3 * COUNT);
  for (let i = 0; i < COUNT; i++)
    positions.set([i % SIDE, Math.floor(i / SIDE), 10 * Math.sin(i / 5e4)], 3 * (order?.[i] ?? i));
  const faces = new Uint32Array(6 * (SIDE - 1) ** 2);
  let at = 0;
  for (let y = 0; y < SIDE - 1; y++)
    for (let x = 0; x < SIDE - 1; x++) {
      const [a, b, c, d] = [0, 1, SIDE, SIDE + 1].map((d) => y * SIDE + x + d).map((i) => order?.[i] ?? i);
      for (const corner of [a, b, c, b, d, c]) faces[at++] = corner;
    }
  return { positions, faces, colors: new Uint8Array(4 * COUNT) };
}

function measure(title, order, options) {
  const history = History.start(meshIn(order), options);
  const row = [title.padEnd(26), megabytes(history.arrayBytes)];
  const step = (label, state) => {
    const [bytes, start] = [history.arrayBytes, performance.now()];
    history.change(label, state());
    return [history.arrayBytes - bytes, performance.now() - start];
  };
  row.push(megabytes(step('Color', () => ({ ...history.state, colors: new Uint8Array(4 * COUNT).fill(9) }))[0]));
  row.push(
    megabytes(step('Move', () => ({ ...history.state, positions: history.state.positions.map((v) => v + 1) }))[0]),
  );
  let [added, moved] = [0, 0];
  const times = [];
  for (let stroke = 0; stroke < 50; stroke++) {
    const [cx, cy] = [100 + ((stroke * 137) % 800), 100 + ((stroke * 311) % 800)];
    const [bytes, time] = step('Stroke', () => {
      const positions = history.state.positions.slice();
      for (let y = -8; y <= 8; y++)
        for (let x = -8; x <= 8; x++) {
          if (x * x + y * y > 64) continue;
          const i = (cy + y) * SIDE + cx + x;
          positions[3 * (order?.[i] ?? i) + 2] += 0.5;
          moved++;
        }
      return { ...history.state, positions };
    });
    added += bytes;
    times.push(time);
  }
  times.sort((a, b) => a - b);
  row.push(megabytes(added), `${times[25].toFixed(0)} ms`.padStart(8));
  console.log(row.join(' '));
  return [moved, history];
}

console.log('                              start      colors       move  50 strokes   a stroke');
const order = shuffled();
let result;
for (const [name, blockSize] of [
  ['whole arrays', Infinity],
  ['64 KB', 2 ** 16],
  ['16 KB', 2 ** 14],
  ['4 KB', 2 ** 12],
])
  result = measure(`in order, ${name}`, undefined, { blockSize, hash: native });
for (const [name, blockSize] of [
  ['16 KB', 2 ** 14],
  ['4 KB', 2 ** 12],
])
  measure(`shuffled, ${name}`, order, { blockSize, hash: native });
const [moved, history] = result;
// The least that a list of changes could take: an index and a value for each number
console.log(`A list of changes for the strokes: ${megabytes(moved * 8)}`);

const { positions } = history.state;
const bytes = new Uint8Array(positions.buffer);
const { sha256 } = await import('../../packages/history/src/sha256.ts');
for (const [name, hash] of [
  ['JavaScript', sha256],
  ['native', native],
]) {
  const start = performance.now();
  hash(bytes);
  console.log(`SHA-256 of the positions, ${name}: ${(performance.now() - start).toFixed(0)} ms`);
}
let start = performance.now();
const text = history.save();
console.log(`Saved ${megabytes(text.length)} in ${(performance.now() - start).toFixed(0)} ms`);
start = performance.now();
History.open(text, { hash: native });
console.log(`Opened in ${(performance.now() - start).toFixed(0)} ms`);
