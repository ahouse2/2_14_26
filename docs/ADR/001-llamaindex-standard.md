# ADR 001: Standardization on LlamaIndex for Data Ingestion & RAG

## Status
Accepted

## Context
CoCounsel currently uses a mix of raw vector database clients (Qdrant, Chroma), direct embedding calls, and various disjointed abstractions for document processing. This leads to:
1. Inconsistent data ingestion pipelines.
2. Fragmented retrieval logic.
3. Difficulty in swapping underlying vector stores or LLMs.
4. "Drift" where developers invent new ways to read files instead of using improved standard readers.

We need a unified framework to handle data ingestion, indexing, and retrieval to ensure production-grade reliability and maintainability.

## Decision
We will standardize on **LlamaIndex** as the unified data framework for all RAG (Retrieval-Augmented Generation) operations, document ingestion, and vector store interactions.

### Implications:
1. **Ingestion:** All file reading and processing must go through LlamaIndex readers (e.g., `SimpleDirectoryReader`, `PDFReader`) or LlamaHub loaders.
2. **Indexing:** We will use `VectorStoreIndex` and `StorageContext` abstractions rather than raw upserts to Qdrant/Chroma.
3. **Retrieval:** All retrieval logic will use LlamaIndex retrievers and query engines.
4. **Vector Stores:** Qdrant will remain our primary vector backend, but it will be accessed via the `QdrantVectorStore` class from LlamaIndex.
5. **New Dependencies:** We will explicitly list necessary LlamaIndex plugins in `requirements.txt`.

## Compliance
- All new features involving document search must use LlamaIndex.
- Existing features (e.g., specific raw Qdrant queries) will be refactored incrementally.
- The `drift_guard.py` script will be updated to flag direct imports of `qdrant_client` or `chromadb` in feature modules, encouraging the use of the LlamaIndex abstractions layer.

## Consequences
- **Positive:** Cleaner code, easier model swapping, consistent data handling, access to advanced RAG techniques (re-ranking, sub-question query engines) out of the box.
- **Negative:** Learning curve for developers unfamiliar with LlamaIndex; potential abstraction overhead.
