# Moltbot Memory System

## Overview

Hybrid vector + semantic search system with local/cloud embedding providers. Located in `/src/memory/` (33 files).

## Architecture

```
┌─────────────────────────────────────────────────┐
│              Memory Index Manager               │
│         (SQLite + Vector Extension)             │
├─────────────────────────────────────────────────┤
│  chunks_vec    │  chunks_fts    │ embedding_cache│
│  (vectors)     │  (full-text)   │  (batch cache) │
└─────────────────────────────────────────────────┘
         ↓                ↓                ↓
┌─────────────────────────────────────────────────┐
│              Embedding Providers                │
│   OpenAI  │  Google Gemini  │  Local ONNX      │
└─────────────────────────────────────────────────┘
```

## Key Files

- `/src/memory/manager.ts` - Core index manager (400+ lines)
- `/src/memory/embeddings.ts` - Provider abstraction
- `/src/memory/batch-openai.ts` - OpenAI batch API
- `/src/memory/batch-gemini.ts` - Gemini batch support
- `/src/memory/sqlite-vec.ts` - Vector extension loading
- `/src/memory/internal.ts` - Chunking + file tracking
- `/src/memory/sync-session-files.ts` - Transcript auto-indexing
- `/src/memory/search-manager.ts` - Search orchestration
- `/src/memory/hybrid.ts` - Hybrid search (BM25 + vector)

## Memory Sources

### Sessions
- Conversation transcripts
- Auto-indexed from `~/.clawdbot/agents/{agentId}/sessions/`
- JSONL format

### Memory Files
- User-provided markdown
- Location: `~/.clawdbot/agents/{agentId}/memory/`
- Manual knowledge base

## Embedding Providers

### OpenAI (Default Remote)
```typescript
model: "text-embedding-3-small"
// Async batching with retry logic
```

### Google Gemini (Fallback)
```typescript
model: "text-embedding-004"
// Alternative cloud provider
```

### Local ONNX (Offline)
```typescript
// Node.js ONNX embeddings
// No API calls required
// Fallback when offline
```

## Memory Index Manager

```typescript
class MemoryIndexManager {
  // SQLite tables
  chunks_vec    // Vector embeddings with sqlite-vec
  chunks_fts    // Full-text search index
  embedding_cache // Token-based cache for batches

  // Core methods
  index(content: string, metadata: ChunkMetadata): Promise<void>
  search(query: string, options: SearchOptions): Promise<SearchResult[]>
  delete(path: string): Promise<void>
  sync(): Promise<void>
}
```

## Search Capabilities

### Keyword Search (BM25)
```typescript
// Full-text ranking via chunks_fts
// Fast exact matching
// Good for specific terms
```

### Vector Search
```typescript
// Semantic similarity via embeddings
// Understands meaning/context
// Good for conceptual queries
```

### Hybrid Search
```typescript
// Merged results: BM25 + vector scoring
// Best of both worlds
// Configurable weighting
```

## Search Result Format

```typescript
export type MemorySearchResult = {
  path: string;           // File/session path
  startLine: number;      // Line range in source
  endLine: number;
  score: number;          // Relevance score
  snippet: string;        // Context excerpt (≤700 chars)
  source: "memory" | "sessions";
};
```

## Chunking Strategy

Located in `/src/memory/internal.ts`:

- **Token-aware splitting**: Respects token boundaries
- **Overlap**: Configurable chunk overlap
- **File tracking**: Tracks source file for each chunk

## Configuration

```typescript
// /src/agents/memory-search.ts
{
  provider: "openai" | "local" | "gemini" | "auto",
  chunkSize: 512,      // Tokens per chunk
  chunkOverlap: 50,    // Overlap tokens
  caching: true        // Result caching
}
```

## Session Sync

Automatic transcript indexing via `/src/memory/sync-session-files.ts`:

```
Session file updated
  ↓
Detect changes (file hash)
  ↓
Parse JSONL messages
  ↓
Chunk content
  ↓
Generate embeddings
  ↓
Store in vector index
```

## Batch Processing

### OpenAI Batch API (`/src/memory/batch-openai.ts`)
- Async batch submission
- Cost-effective for large indexes
- Retry logic for failures

### Gemini Batch (`/src/memory/batch-gemini.ts`)
- Similar batch support
- Alternative provider

## Using Memory in Agents

```typescript
// Memory search is exposed as a tool
const memoryTool = {
  name: "memory_search",
  description: "Search agent memory and past conversations",
  parameters: {
    query: { type: "string" }
  }
};

// Results injected into context
const results = await memoryManager.search(query);
```

## Storage Locations

```
~/.clawdbot/
├── agents/
│   └── {agentId}/
│       ├── memory/           # User memory files
│       │   └── *.md
│       ├── sessions/         # Conversation transcripts
│       │   └── *.jsonl
│       └── memory.db         # SQLite vector index
```
