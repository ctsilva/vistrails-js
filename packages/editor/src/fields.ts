/**
 * @module Fields
 * Makes a form field from the description of a parameter. The name of the field connects it to the pipeline.
 */
import type { ParameterInfo } from '@vistrails/dataflow';
import { create } from './elements.ts';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const FILE_ROWS = 4;

/**
 * @param name - Module and parameter, such as `smooth.reach`.
 * @param options - What to choose from, if that is known.
 */
export function createField(
  name: string,
  { label, kind = 'text', ...info }: ParameterInfo,
  value: unknown,
  options?: readonly string[],
): HTMLElement {
  const text = label ?? name.slice(name.lastIndexOf('.') + 1);
  if (kind === 'data') {
    const size = Array.isArray(value) ? `${value.length} values` : JSON.stringify(value);
    return create('p', {}, `${text}: ${size}`);
  }
  let field: Field;
  if (options) field = createChoice(options, value);
  else if (kind === 'file') field = create('textarea', { rows: FILE_ROWS, spellcheck: false });
  else field = createInput(kind, info);
  field.name = name;
  if (field instanceof HTMLInputElement && kind === 'flag') field.checked = !!value;
  else field.value = String(value ?? '');
  if (info.default === undefined) field.dataset.optional = '';
  const row = create('label', { className: `vt-${kind}` }, create('span', {}, text), field);
  if (field.type === 'range') row.append(createReadout(field));
  return kind === 'file' ? create('div', {}, row, createFileButton(field)) : row;
}

function createInput(
  kind: ParameterInfo['kind'],
  { min, max, step, default: standard }: ParameterInfo,
): HTMLInputElement {
  if (kind === 'flag') return create('input', { type: 'checkbox' });
  if (kind === 'color') return create('input', { type: 'color' });
  if (kind !== 'number') return create('input', { type: 'text' });
  // A slider always has a value, but without a default, it must be possible to have none.
  const hasBoth = min !== undefined && max !== undefined && standard !== undefined;
  const input = create('input', { type: hasBoth ? 'range' : 'number', step: String(step ?? 'any') });
  if (min !== undefined) input.min = String(min);
  if (max !== undefined) input.max = String(max);
  // A slider without steps would make long numbers.
  if (hasBoth && step === undefined) input.step = Number.isInteger(min) && Number.isInteger(max) ? '1' : 'any';
  return input;
}

function createChoice(options: readonly string[], value: unknown): HTMLSelectElement {
  const isKnown = options.includes(String(value));
  const choices = options.map((option) => create('option', { value: option }, option));
  // The columns of a table can change, and then the old choice should still be visible.
  if (!isKnown)
    choices.unshift(create('option', { value: String(value ?? '') }, value ? `${value} (missing)` : 'Choose…'));
  return create('select', {}, ...choices);
}

/** The number beside a slider. The editor refreshes it with `refreshReadouts`. */
function createReadout(field: Field): HTMLOutputElement {
  return create('output', {}, field.value);
}

/** Write the numbers beside the sliders again. */
export function refreshReadouts(form: HTMLElement): void {
  for (const output of form.querySelectorAll('output'))
    output.textContent = (output.previousElementSibling as HTMLInputElement).value;
}

function createFileButton(field: Field): HTMLElement {
  const input = create('input', { type: 'file', hidden: true });
  input.onchange = async () => {
    const [file] = input.files ?? [];
    if (!file) return;
    field.value = await file.text();
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
  };
  // Its own events are not about a parameter.
  input.oninput = (event) => event.stopPropagation();
  return create('div', {}, create('button', { type: 'button', onclick: () => input.click() }, 'Open a file…'), input);
}
