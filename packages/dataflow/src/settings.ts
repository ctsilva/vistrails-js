/**
 * @module Settings
 * Lets views share parameters, such as the area that several maps show.
 *
 * A settings module has no inputs, and its only output is its own parameters. A view that is connected to it takes
 * them over. Nothing is computed, so an engine never runs it, and changing it changes only how a version looks.
 */
import type { DataType } from './data.ts';
import type { ModuleType } from './module-type.ts';

/** The one output of every settings module. */
export const SETTINGS = 'settings';

/** Describes a kind of settings. Views take `type.outputs.settings` as the type of an input.
 * @param name - Also the name of the data type, so a view cannot be connected to settings of another kind. */
export function createSettings<Parameters extends object>(
  name: string,
): ModuleType<object, { settings: Parameters }, Parameters> {
  const settings: DataType<Parameters> = { name, parts: (value) => ({ value }), elements: () => ({}) };
  return {
    name,
    version: 1,
    isSettings: true,
    inputs: {},
    outputs: { settings },
    resolve: (parameters) => ({ ...parameters }) as Parameters,
    run: (_, parameters) => ({ outputs: { settings: parameters } }),
  };
}
