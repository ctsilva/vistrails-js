/** Runs code from the documentation, so that it stays correct. */
import * as dataflow from '@vistrails/dataflow';

const AsyncFunction = (async () => {}).constructor;

/** @param given - Variables that the text around the code has explained.
 * @param results - Names that the code declares, separated by commas. */
export function runGuide(code, given, results = '') {
  const known = { ...dataflow, ...given };
  const body = code.replace(/^import .*$/gm, '');
  // In a block, so that the code can declare names that are known.
  const run = new AsyncFunction(...Object.keys(known), `{ ${body}\nreturn { ${results} }; }`);
  return run(...Object.values(known));
}
