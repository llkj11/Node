export type VectorProvider = {
  dimensions: number;
  embed: (input: string) => Promise<number[]>;
};

export function createHashVectorProvider(dimensions = 64): VectorProvider {
  return {
    dimensions,
    async embed(input: string) {
      const vector = new Array(dimensions).fill(0);
      const tokens = tokenize(input);
      for (const token of tokens) {
        const hash = fnv1a(token);
        const index = Math.abs(hash) % dimensions;
        vector[index] += 1;
      }
      return normalizeVector(vector);
    }
  };
}

export const noopVectorProvider: VectorProvider = {
  dimensions: 0,
  async embed() {
    return [];
  }
};

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/\\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function fnv1a(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeVector(vector: number[]): number[] {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum) || 1;
  return vector.map((value) => value / norm);
}
