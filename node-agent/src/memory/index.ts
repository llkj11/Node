export type MemorySearchResult = {
  path: string;
  score: number;
  snippet: string;
};

export function buildSnippet(content: string, query: string, maxLength = 240): string {
  const lower = content.toLowerCase();
  const q = query.toLowerCase();
  const idx = lower.indexOf(q);
  if (idx === -1) return content.slice(0, maxLength);
  const start = Math.max(0, idx - Math.floor(maxLength / 3));
  const end = Math.min(content.length, start + maxLength);
  return content.slice(start, end);
}
