/** Just enough XML for the files of VisTrails: elements, attributes and text. */

const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) =>
    name ? (NAMED[name] ?? all) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(number)),
  );

/** @returns The elements at the top. A log of VisTrails has several. */
export function parseXml(text) {
  const top = { tag: '', attributes: {}, children: [] };
  const open = [top];
  const tokens =
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+/g;
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    if (match.index !== end) throw Error(`Cannot read the XML at ${end}`);
    end += match[0].length;
    const [all, plain, closes, tag, attributes, isEmpty] = match;
    if (tag === undefined) {
      const words = plain ?? (all.startsWith('<') ? '' : decode(all));
      if (words.trim()) open.at(-1).text = (open.at(-1).text ?? '') + words;
    } else if (closes) {
      if (open.pop().tag !== tag) throw Error(`Wrong end of ${tag}`);
    } else {
      const element = { tag, attributes: {}, children: [] };
      for (const [, name, a, b] of attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        element.attributes[name] = decode(a ?? b);
      open.at(-1).children.push(element);
      if (!isEmpty) open.push(element);
    }
  }
  if (end !== text.length || open.length !== 1) throw Error('The XML is not complete');
  return top.children;
}
