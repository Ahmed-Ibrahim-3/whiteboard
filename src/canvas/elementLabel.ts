export function elementLabel(type: string, text: string): string {
  if (text.trim()) return text;
  const name = type === 'freedraw' ? 'stroke' : type === 'arrow' ? 'connector' : type;
  return `Untitled ${name}`;
}
