// Минимальный разбор YAML для checks.yml: отступ в 2 пробела, списки, словари,
// скаляры, комментарии. Вложенность ровно та, что нужна списку проверок.
// Табы запрещены. Значение берётся после первого «: » — двоеточие внутри
// URL и русских фраз не ломает ключ.

export function parseYaml(source) {
  const lines = [];
  const rawLines = String(source).split(/\r?\n/);
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (raw.includes('\t')) throw new Error(`строка ${i + 1}: в checks.yml нужны пробелы, не табы`);
    if (/^\s*$/.test(raw) || /^\s*#/.test(raw)) continue;
    const indent = raw.match(/^ */)?.[0].length ?? 0;
    let text = raw.slice(indent).trimEnd();
    text = text.replace(/\s+#.*$/, '');
    if (!text) continue;
    lines.push({ indent, text, line: i + 1 });
  }
  if (lines.length === 0) return null;
  const [value, next] = parseBlock(lines, 0, lines[0].indent);
  if (next < lines.length) {
    throw new Error(`строка ${lines[next].line}: неожиданный блок после конца документа`);
  }
  return value;
}

function parseBlock(lines, index, indent) {
  if (index >= lines.length) return [null, index];
  const current = lines[index];
  if (current.indent < indent) return [null, index];
  if (current.indent > indent) {
    throw new Error(`строка ${current.line}: лишний отступ (ждали ${indent})`);
  }
  if (current.text.startsWith('- ')) return parseSeq(lines, index, indent);
  return parseMap(lines, index, indent);
}

function parseSeq(lines, index, indent) {
  const out = [];
  while (index < lines.length && lines[index].indent === indent && lines[index].text.startsWith('- ')) {
    const content = lines[index].text.slice(2).trim();
    const lineNo = lines[index].line;
    index += 1;
    if (content === '') {
      const [nested, next] = parseBlock(lines, index, indent + 2);
      out.push(nested);
      index = next;
      continue;
    }
    if (looksLikeKey(content)) {
      const map = {};
      index = readMapEntries(lines, index, indent + 2, map, content, lineNo);
      while (index < lines.length && lines[index].indent === indent + 2 && !lines[index].text.startsWith('- ')) {
        const sibLine = lines[index].line;
        const sibText = lines[index].text;
        index += 1;
        index = readMapEntries(lines, index, indent + 4, map, sibText, sibLine);
      }
      out.push(map);
      continue;
    }
    out.push(parseScalar(content));
  }
  return [out, index];
}

function parseMap(lines, index, indent) {
  const map = {};
  while (index < lines.length && lines[index].indent === indent && !lines[index].text.startsWith('- ')) {
    const lineNo = lines[index].line;
    const content = lines[index].text;
    index += 1;
    index = readMapEntries(lines, index, indent + 2, map, content, lineNo);
  }
  return [map, index];
}

// Кладёт одну пару ключ/значение. `index` уже указывает на следующую строку.
function readMapEntries(lines, index, childIndent, map, content, lineNo) {
  const [key, value, nested] = splitKey(content, lineNo);
  if (nested) {
    const [child, next] = parseBlock(lines, index, childIndent);
    map[key] = child;
    return next;
  }
  map[key] = parseScalar(value);
  return index;
}

function looksLikeKey(text) {
  // Ключ — идентификатор. Фраза «дешевле: районы» и URL остаются скалярами.
  return /^[A-Za-z_][A-Za-z0-9_-]*:(?:\s|$)/.test(text);
}

function splitKey(text, lineNo) {
  if (text.endsWith(':') && !text.slice(0, -1).includes(': ')) {
    return [text.slice(0, -1).trim(), null, true];
  }
  const idx = text.indexOf(': ');
  if (idx === -1) throw new Error(`строка ${lineNo}: ожидался ключ «имя: значение»`);
  return [text.slice(0, idx).trim(), text.slice(idx + 2).trim(), false];
}

function parseScalar(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    return value.slice(1, -1);
  }
  return value;
}
