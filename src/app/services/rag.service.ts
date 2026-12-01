
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

interface EmbeddingResponse {
  embeddings: number[][];
}

interface DocumentChunk {
  id: number;
  text: string;
  embedding: number[];
}

export interface RetrievedChunk {
  id: number;
  text: string;
  score: number;
}

@Injectable({
  providedIn: 'root'
})
export class RagService {

  private embeddingUrl = '/ollama/api/embed';
  private embeddingModel = 'nomic-embed-text';

  // Our in-memory knowledge base
  private knowledgeBase: DocumentChunk[] = [];

  // Prevent repeated document initialization
  private initialization?: Promise<void>;

  constructor(private http: HttpClient) {}

  // 1. Load the document
  async initialize(): Promise<void> {

    if (!this.initialization) {
      this.initialization = this.loadDocument()
        .catch(error => {
          this.initialization = undefined;
          throw error;
        });
    }

    return this.initialization;
  }

  private async loadDocument(): Promise<void> {

    const text = await firstValueFrom(
      this.http.get(
        '/assets/knowledge.txt',
        { responseType: 'text' }
      )
    );

    // Split into small chunks
    const chunks = this.splitText(text);

    if (!chunks.length) {
      throw new Error('Knowledge document is empty');
    }

    // Generate embeddings for all chunks
    const embeddings = await this.generateEmbeddings(chunks);

    if (embeddings.length !== chunks.length) {
      throw new Error('Embedding count mismatch');
    }

    // Store embeddings in a JavaScript array
    this.knowledgeBase = chunks.map((chunk, index) => ({
      id: index + 1,
      text: chunk,
      embedding: embeddings[index]
    }));

    console.log(
      'RAG knowledge base initialized:',
      this.knowledgeBase.length,
      'chunks'
    );
  }

  // 2. Split text into overlapping chunks
  private splitText(
    text: string,
    chunkSize = 100,
    overlap = 20
  ): string[] {

    const words = text.trim().split(/\s+/);

    if (!text.trim()) return [];

    const chunks: string[] = [];

    const step = chunkSize - overlap;

    for (let i = 0; i < words.length; i += step) {

      const chunk = words
        .slice(i, i + chunkSize)
        .join(' ');

      if (chunk) chunks.push(chunk);

      if (i + chunkSize >= words.length) break;
    }

    return chunks;
  }

  // 3. Generate embeddings using Ollama
  private async generateEmbeddings(
    texts: string[]
  ): Promise<number[][]> {

    const response = await firstValueFrom(
      this.http.post<EmbeddingResponse>(
        this.embeddingUrl,
        {
          model: this.embeddingModel,
          input: texts
        }
      )
    );

    if (!response.embeddings) {
      throw new Error('No embeddings returned');
    }

    return response.embeddings;
  }

  // 4. Calculate cosine similarity
  private cosineSimilarity(
    a: number[],
    b: number[]
  ): number {

    if (a.length !== b.length || !a.length) {
      throw new Error('Invalid embedding dimensions');
    }

    let dotProduct = 0;
    let magnitudeA = 0;
    let magnitudeB = 0;

    for (let i = 0; i < a.length; i++) {

      dotProduct += a[i] * b[i];

      magnitudeA += a[i] * a[i];
      magnitudeB += b[i] * b[i];
    }

    const denominator =
      Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB);

    if (denominator === 0) return 0;

    return dotProduct / denominator;
  }

  // 5. Retrieve relevant document chunks
  async retrieve(
    question: string,
    topK = 3
  ): Promise<RetrievedChunk[]> {

    await this.initialize();

    // Generate an embedding for the question
    const embeddings = await this.generateEmbeddings([
      question
    ]);

    const questionEmbedding = embeddings[0];

    // Compare question with document chunks
    const results = this.knowledgeBase.map(chunk => ({
      id: chunk.id,
      text: chunk.text,
      score: this.cosineSimilarity(
        questionEmbedding,
        chunk.embedding
      )
    }));

    // Highest similarity first
    results.sort((a, b) => b.score - a.score);

    // Return the top matching chunks
    return results.slice(0, topK);
  }
}
