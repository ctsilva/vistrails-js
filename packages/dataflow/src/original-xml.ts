/**
 * @module OriginalXml
 * Reads the XML in files of the original VisTrails: elements, attributes and text. Workers have no parser for it.
 */

export interface Element {
  tag: string;
  attributes: Record<string, string>;
  children: Element[];
}

const NAMED: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
const TOKENS =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/g;
const ATTRIBUTES = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Put characters in the place of their names, such as `&lt;`. */
export function unescape(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(number);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** @returns The elements at the top, because a log has several.
 * @throws If it is not complete. */
export function parseXml(text: string): Element[] {
  const top: Element = { tag: '', attributes: {}, children: [] };
  const open = [top];
  let end = 0;
  for (const match of text.matchAll(TOKENS)) {
    if (match.index !== end) break;
    end += match[0].length;
    const [, closes, tag, attributes, isEmpty] = match;
    if (tag === undefined) continue;
    if (closes) {
      if (open.pop()!.tag !== tag || !open.length) throw Error(`Wrong end of ${tag}`);
      continue;
    }
    const element: Element = { tag, attributes: {}, children: [] };
    for (const [, name, a, b] of attributes.matchAll(ATTRIBUTES)) element.attributes[name] = unescape(a ?? b);
    open.at(-1)!.children.push(element);
    if (!isEmpty) open.push(element);
  }
  if (end !== text.length || open.length !== 1) throw Error('The XML is not complete');
  return top.children;
}
