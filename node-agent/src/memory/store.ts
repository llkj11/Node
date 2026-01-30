import fs from "node:fs";
import path from "node:path";
import { createHashVectorProvider, type VectorProvider } from "./vector.js";

export type MemoryDocument = {
  id: string;
  content: string;
  metadata?: Record<string, unknown>;
  embedding?: number[];
};

export type MemorySearchResult = MemoryDocument & { score: number };

export type MemoryStore = {
  index: (doc: MemoryDocument) => Promise<void>;
  replaceBySource: (source: string, docs: MemoryDocument[]) => Promise<void>;
  search: (query: string, limit?: number) => Promise<MemorySearchResult[]>;
  list: () => Promise<MemoryDocument[]>;
};

export type MemoryStoreOptions = {
  indexFile: string;
  vectorProvider?: VectorProvider;
};

export function createMemoryStore(options: MemoryStoreOptions): MemoryStore {
  const indexFile = options.indexFile;
  const vectorProvider = options.vectorProvider ?? createHashVectorProvider();

  return {
    async index(doc) {
      await upsertDocs([doc]);
    },
    async replaceBySource(source, docs) {
      const existing = loadIndex().filter((doc) => doc.metadata?.source !== source);
      const embedded = await embedDocs(docs);
      writeIndex([...existing, ...embedded]);
    },
    async search(query, limit = 10) {
      const docs = loadIndex();
      const normalized = normalize(query);
      if (!normalized) return [];
      const queryEmbedding = vectorProvider.dimensions ? await vectorProvider.embed(query) : [];
      return docs
        .map((doc) => ({
          doc,
          score: hybridScore(doc, normalized, queryEmbedding)
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((entry) => ({ ...entry.doc, score: entry.score }));
    },
    async list() {
      return loadIndex();
    }
  };

  async function upsertDocs(items: MemoryDocument[]): Promise<void> {
    const docs = loadIndex();
    const embedded = await embedDocs(items);
    for (const doc of embedded) {
      const existingIndex = docs.findIndex((entry) => entry.id === doc.id);
      if (existingIndex >= 0) docs[existingIndex] = doc;
      else docs.push(doc);
    }
    writeIndex(docs);
  }

  async function embedDocs(items: MemoryDocument[]): Promise<MemoryDocument[]> {
    if (!vectorProvider.dimensions) return items.map((doc) => ({ ...doc, embedding: undefined }));
    const output: MemoryDocument[] = [];
    for (const doc of items) {
      const embedding = await vectorProvider.embed(doc.content);
      output.push({ ...doc, embedding });
    }
    return output;
  }

  function loadIndex(): MemoryDocument[] {
    if (!fs.existsSync(indexFile)) return [];
    const lines = fs.readFileSync(indexFile, "utf8").split("\n").filter(Boolean);
    return lines.map((line) => JSON.parse(line) as MemoryDocument);
  }

  function writeIndex(docs: MemoryDocument[]): void {
    ensureDir();
    const content = docs.map((doc) => JSON.stringify(doc)).join("\n");
    fs.writeFileSync(indexFile, content.length ? `${content}\n` : "", "utf8");
  }

  function ensureDir(): void {
    const dir = path.dirname(indexFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

function normalize(input: string): string {
  return input.trim().toLowerCase();
}

function keywordScore(content: string, query: string): number {
  const haystack = content.toLowerCase();
  let score = 0;
  for (const term of query.split(/\\s+/)) {
    if (!term) continue;
    const matches = haystack.split(term).length - 1;
    score += matches * term.length;
  }
  return score;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return dot / denom;
}

function hybridScore(doc: MemoryDocument, query: string, queryEmbedding: number[]): number {
  const textScore = keywordScore(doc.content, query);
  const vectorScore = doc.embedding && queryEmbedding.length ? cosineSimilarity(doc.embedding, queryEmbedding) : 0;
  const textWeight = 0.5;
  const vectorWeight = 0.5;
  return textScore * textWeight + vectorScore * vectorWeight;
}
