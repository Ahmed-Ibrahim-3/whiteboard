import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';

const grammars = { javascript, typescript, python, java, cpp, csharp, go, rust, sql, bash, json, html: xml, css };
for (const [name, grammar] of Object.entries(grammars)) hljs.registerLanguage(name, grammar);

export const codeLanguages = {
  plaintext: 'Plain text', javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python',
  java: 'Java', cpp: 'C / C++', csharp: 'C#', go: 'Go', rust: 'Rust', sql: 'SQL', bash: 'Bash',
  json: 'JSON', html: 'HTML / XML', css: 'CSS',
};
export type CodeLanguage = keyof typeof codeLanguages;
export interface CodeBlock { code: string; language: CodeLanguage }
export const MAX_CODE_LENGTH = 8000;
export const MAX_CODE_LINES = 120;

export function readCodeBlock(value: unknown): CodeBlock | null {
  if (typeof value !== 'object' || value === null) return null;
  const { code, language } = value as Partial<CodeBlock>;
  if (typeof code !== 'string' || typeof language !== 'string' || !Object.hasOwn(codeLanguages, language)) return null;
  return { code, language };
}

const ink = '#ecf0f6';
const colors: Record<string, string> = {
  keyword: '#d9a8ff', literal: '#d9a8ff', built_in: '#8edcf3', type: '#8edcf3', title: '#8edcf3',
  string: '#a7e2b7', regexp: '#a7e2b7', number: '#ffc18d', symbol: '#ffc18d',
  comment: '#a2acbe', meta: '#a2acbe', attr: '#ffb4cd', name: '#ffb4cd', 'selector-tag': '#ffb4cd',
};

/** Paint source text as an image that the canvas can move, resize, and export. */
export function renderCodeBlock({ code, language }: CodeBlock) {
  const source = code.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  const runs: Array<{ text: string; color: string }> = [];
  if (language === 'plaintext') {
    runs.push({ text: source, color: ink });
  } else {
    const highlighted = hljs.highlight(source, { language, ignoreIllegals: true }).value;
    // Highlight.js escapes source. Read only the resulting text and token colors.
    const tree = new DOMParser().parseFromString(`<body>${highlighted}</body>`, 'text/html');
    function read(node: Node, color: string) {
      if (node.nodeType === Node.TEXT_NODE) {
        runs.push({ text: node.textContent ?? '', color });
        return;
      }
      const token = node instanceof Element ? Array.from(node.classList).find(name => name.startsWith('hljs-')) : undefined;
      const nextColor = token ? colors[token.slice(5)] ?? color : color;
      node.childNodes.forEach(child => read(child, nextColor));
    }
    read(tree.body, ink);
  }

  const lines: Array<Array<{ text: string; color: string }>> = [[]];
  let column = 0;
  const wrap = 92;
  for (const run of runs) {
    for (let char of run.text) {
      if (char === '\n') { lines.push([]); column = 0; continue; }
      if (char === '\t') char = ' '.repeat(4 - column % 4);
      if (column + char.length > wrap) { lines.push([]); column = 0; }
      lines.at(-1)!.push({ text: char, color: run.color });
      column += char.length;
    }
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas rendering unavailable');
  const font = '15px ui-monospace, Menlo, Consolas, monospace';
  context.font = font;
  const width = Math.ceil(Math.max(280, ...lines.map(line => context.measureText(line.map(part => part.text).join('')).width + 36)));
  const height = 54 + lines.length * 22;
  canvas.width = width * 2;
  canvas.height = height * 2;
  context.scale(2, 2);
  context.beginPath();
  context.roundRect(0, 0, width, height, 10);
  context.fillStyle = '#202530';
  context.fill();
  context.fillStyle = '#b4bfd0';
  context.font = '600 12px system-ui, sans-serif';
  context.fillText(codeLanguages[language], 18, 24);
  context.fillStyle = '#394354';
  context.fillRect(18, 34, width - 36, 1);
  context.font = font;
  lines.forEach((line, row) => {
    let x = 18;
    for (const part of line) {
      context.fillStyle = part.color;
      context.fillText(part.text, x, 55 + row * 22);
      x += context.measureText(part.text).width;
    }
  });
  return { width, height, dataURL: canvas.toDataURL('image/png') };
}
