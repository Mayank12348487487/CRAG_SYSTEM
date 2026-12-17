"""
Enhanced CRAG pipeline with:
- Per-user isolated JSON-persisted vector stores (persisted across logout/restart)
- Per-PDF scoping (explicit selection or auto-detected from filename in question)
- Local free hash/n-gram embeddings + hybrid keyword reranking
- DeepSeek / OpenAI-compatible API LLM via httpx
- Short-term & long-term memory injection (stored in SQLite)
"""

import hashlib
import os
import re
import shutil
from typing import List, Optional, TypedDict

from dotenv import load_dotenv
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings

load_dotenv()

# ─── Per-User Vector Store ─────────────────────────────────────────────────────

INDEX_BASE = os.path.join(os.path.dirname(__file__), "faiss_indexes")
os.makedirs(INDEX_BASE, exist_ok=True)

_user_stores: dict = {}

_STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "been", "by", "can", "could",
    "did", "do", "does", "for", "from", "had", "has", "have", "he", "her",
    "his", "how", "i", "if", "in", "into", "is", "it", "its", "me", "my",
    "no", "not", "of", "on", "or", "our", "out", "pdf", "please", "say",
    "she", "should", "so", "some", "tell", "than", "that", "the", "their",
    "them", "then", "there", "these", "they", "this", "those", "to", "us",
    "was", "we", "were", "what", "when", "where", "which", "who", "why",
    "will", "with", "would", "you", "your", "about", "document", "file",
})

# ─── Local Embeddings & DeepSeek LLM (Lazy Loaded) ─────────────────────────────

_embeddings = None
_model = None


def _content_tokens(text: str) -> List[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    filtered = [t for t in tokens if t not in _STOPWORDS and len(t) > 1]
    return filtered or tokens


class LocalHashEmbeddings(Embeddings):
    """Lightweight, deterministic local embeddings using stop-word-filtered n-gram hashing."""

    def __init__(self, dim: int = 512):
        self.dim = dim

    def _embed(self, text: str) -> List[float]:
        import numpy as np

        vec = np.zeros(self.dim, dtype=np.float32)
        tokens = _content_tokens(text)
        if not tokens:
            return vec.tolist()

        features: List[tuple[str, float]] = []
        for tok in tokens:
            features.append((f"w:{tok}", 1.2))
            if len(tok) >= 3:
                for i in range(len(tok) - 2):
                    features.append((f"c:{tok[i:i+3]}", 0.4))

        for i in range(len(tokens) - 1):
            features.append((f"b:{tokens[i]}_{tokens[i+1]}", 1.4))

        for feat, weight in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            val = int.from_bytes(digest, "little", signed=False)
            idx = val % self.dim
            sign = 1.0 if ((val >> 63) & 1) == 0 else -1.0
            vec[idx] += sign * weight

        norm = float(np.linalg.norm(vec))
        if norm > 0.0:
            vec /= norm
        return vec.tolist()

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        return [self._embed(t) for t in texts]

    def embed_query(self, text: str) -> List[float]:
        return self._embed(text)


def get_embeddings() -> Embeddings:
    global _embeddings
    if _embeddings is None:
        print("[RAG] Initializing local free embeddings...")
        _embeddings = LocalHashEmbeddings(dim=512)
        print("[RAG] Local embeddings ready.")
    return _embeddings


def get_model():
    global _model
    if _model is None:
        import httpx
        from langchain_core.messages import AIMessage

        api_key = os.getenv("DEEPSEEK_API_KEY")
        if not api_key:
            raise ValueError("DEEPSEEK_API_KEY is not set. Add it to backend/.env.")

        base_url = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
        model_name = os.getenv("DEEPSEEK_MODEL", "deepseek-chat")
        fallback_model = os.getenv("DEEPSEEK_FALLBACK_MODEL", "nvidia/nemotron-3.5-lightning:free")
        print(f"[RAG] Initializing DeepSeek LLM ({model_name} @ {base_url})...")

        class DeepSeekChatModel:
            def __init__(self, api_key: str, base_url: str, model_name: str, fallback_model: str):
                self.api_key = api_key
                self.endpoint = f"{base_url}/chat/completions"
                self.model_name = model_name
                self.fallback_model = fallback_model
                self._client = httpx.Client(timeout=60.0)

            def _candidate_models(self) -> List[str]:
                candidates = [self.model_name]
                if "openrouter.ai" in self.endpoint and self.fallback_model and self.fallback_model != self.model_name:
                    candidates.append(self.fallback_model)
                return candidates

            def _headers(self) -> dict:
                return {
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                }

            def invoke(self, prompt) -> AIMessage:
                import time

                content = prompt if isinstance(prompt, str) else str(prompt)
                candidates = self._candidate_models()
                last_resp = None

                for idx, candidate in enumerate(candidates):
                    for attempt in range(2):
                        resp = self._client.post(
                            self.endpoint,
                            headers=self._headers(),
                            json={
                                "model": candidate,
                                "messages": [{"role": "user", "content": content}],
                                "temperature": 0.2,
                            },
                        )
                        last_resp = resp
                        if resp.status_code < 400:
                            data = resp.json()
                            text = data["choices"][0]["message"]["content"]
                            return AIMessage(content=text)
                        if resp.status_code == 429:
                            if attempt == 0:
                                time.sleep(1.0)
                                continue
                            break
                        raise RuntimeError(f"DeepSeek API error ({resp.status_code}): {resp.text}")
                    if idx + 1 < len(candidates):
                        print(f"[RAG] {candidate} rate-limited (429), retrying with {candidates[idx + 1]}...")

                raise RuntimeError(f"DeepSeek API error ({last_resp.status_code}): {last_resp.text}")

            def stream(self, prompt):
                import json
                import time

                content = prompt if isinstance(prompt, str) else str(prompt)
                candidates = self._candidate_models()
                last_status = 500
                last_error = ""

                for idx, candidate in enumerate(candidates):
                    for attempt in range(2):
                        emitted_any = False
                        with self._client.stream(
                            "POST",
                            self.endpoint,
                            headers=self._headers(),
                            json={
                                "model": candidate,
                                "messages": [{"role": "user", "content": content}],
                                "temperature": 0.2,
                                "stream": True,
                            },
                        ) as resp:
                            if resp.status_code == 429:
                                last_status = resp.status_code
                                last_error = resp.read().decode("utf-8", errors="replace")
                                if attempt == 0:
                                    time.sleep(1.0)
                                    continue
                                break
                            if resp.status_code >= 400:
                                err_body = resp.read().decode("utf-8", errors="replace")
                                raise RuntimeError(f"DeepSeek API error ({resp.status_code}): {err_body}")

                            for line in resp.iter_lines():
                                if not line or not line.startswith("data: "):
                                    continue
                                payload = line[6:].strip()
                                if payload == "[DONE]":
                                    return
                                try:
                                    chunk = json.loads(payload)
                                except Exception:
                                    continue
                                choices = chunk.get("choices") or []
                                if not choices:
                                    continue
                                delta = choices[0].get("delta") or {}
                                token = delta.get("content")
                                if token:
                                    emitted_any = True
                                    yield token

                            if emitted_any:
                                return
                            return
                    if idx + 1 < len(candidates):
                        print(f"[RAG] {candidate} rate-limited (429), streaming with {candidates[idx + 1]}...")

                raise RuntimeError(f"DeepSeek API error ({last_status}): {last_error}")

        _model = DeepSeekChatModel(
            api_key=api_key,
            base_url=base_url,
            model_name=model_name,
            fallback_model=fallback_model,
        )
        print("[RAG] DeepSeek LLM ready.")
    return _model


# ─── Vector Store Helpers ──────────────────────────────────────────────────────

def _user_index_dir(user_id: str) -> str:
    return os.path.join(INDEX_BASE, user_id)


def _user_store_file(user_id: str) -> str:
    return os.path.join(_user_index_dir(user_id), "store.json")


def _load_store(user_id: str):
    """Load a user's vector store from disk into the cache."""
    from langchain_core.vectorstores import InMemoryVectorStore

    store_file = _user_store_file(user_id)
    if os.path.exists(store_file):
        try:
            store = InMemoryVectorStore.load(store_file, get_embeddings())
            _user_stores[user_id] = store
            print(f"[VectorStore] Loaded index for user {user_id}")
            return store
        except Exception as e:
            print(f"[VectorStore] Failed to load index for {user_id}: {e}")
    return None


def _get_store(user_id: str):
    """Return cached store or load from disk. Returns None if user has no index."""
    if user_id not in _user_stores:
        _load_store(user_id)
    return _user_stores.get(user_id)


def get_indexed_files(user_id: str) -> List[str]:
    """Return list of PDF filenames indexed for this user."""
    store = _get_store(user_id)
    if store and hasattr(store, "store"):
        sources = {
            item.get("metadata", {}).get("source", "Unknown")
            for item in store.store.values()
        }
        return sorted(sources)
    return []


def _load_pdf_with_ocr(path: str) -> List[Document]:
    """Extract selectable text and run OCR on embedded/scanned PDF images."""
    import tempfile
    from pypdf import PdfReader
    from ocr import ocr_images_batch

    reader = PdfReader(path)
    source_name = os.path.basename(path)
    page_texts: List[str] = []
    img_records: List[tuple[int, str]] = []
    tmp_dir = tempfile.mkdtemp(prefix="crag_pdf_imgs_")

    try:
        for page_idx, page in enumerate(reader.pages):
            page_texts.append((page.extract_text() or "").strip())
            try:
                for img_idx, img_obj in enumerate(page.images):
                    ext = os.path.splitext(img_obj.name or "")[1] or ".png"
                    img_path = os.path.join(tmp_dir, f"p{page_idx}_{img_idx}{ext}")
                    with open(img_path, "wb") as f:
                        f.write(img_obj.data)
                    img_records.append((page_idx, img_path))
            except Exception as e:
                print(f"[VectorStore] Failed extracting images on page {page_idx + 1} of {source_name}: {e}")

        ocr_by_page: dict[int, List[str]] = {}
        if img_records:
            ocr_map = ocr_images_batch([p for _, p in img_records])
            for page_idx, img_path in img_records:
                txt = ocr_map.get(img_path, "").strip()
                if txt:
                    ocr_by_page.setdefault(page_idx, []).append(txt)

        docs: List[Document] = []
        for page_idx, base_text in enumerate(page_texts):
            parts = []
            if base_text:
                parts.append(base_text)
            ocr_parts = ocr_by_page.get(page_idx, [])
            if ocr_parts:
                parts.append("[Image OCR]\n" + "\n\n".join(ocr_parts))
            combined = "\n\n".join(parts).strip()
            if combined:
                docs.append(
                    Document(
                        page_content=combined,
                        metadata={"source": source_name, "page": page_idx, "file_type": "pdf"},
                    )
                )
        return docs
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def add_documents_to_index(file_paths: List[str], user_id: str) -> int:
    """Index PDFs (with embedded image OCR) and standalone images into the user's vector store."""
    from langchain_core.vectorstores import InMemoryVectorStore
    from langchain_text_splitters import RecursiveCharacterTextSplitter
    from ocr import is_image_file, ocr_images_batch

    docs: List[Document] = []
    image_paths: List[str] = []

    for path in file_paths:
        if is_image_file(path):
            image_paths.append(path)
        else:
            try:
                docs.extend(_load_pdf_with_ocr(path))
            except Exception as e:
                print(f"[VectorStore] Failed to load PDF {path}: {e}")

    if image_paths:
        ocr_map = ocr_images_batch(image_paths)
        for img_path in image_paths:
            text = ocr_map.get(img_path, "").strip()
            if text:
                docs.append(
                    Document(
                        page_content=text,
                        metadata={
                            "source": os.path.basename(img_path),
                            "page": 0,
                            "file_type": "image",
                        },
                    )
                )

    if not docs:
        return 0

    splitter = RecursiveCharacterTextSplitter(chunk_size=800, chunk_overlap=120)
    chunks = splitter.split_documents(docs)

    store = _get_store(user_id)
    if store is None:
        store = InMemoryVectorStore(embedding=get_embeddings())
    store.add_documents(chunks)

    os.makedirs(_user_index_dir(user_id), exist_ok=True)
    store.dump(_user_store_file(user_id))
    _user_stores[user_id] = store
    print(f"[VectorStore] Saved {len(chunks)} chunks for user {user_id}")
    return len(chunks)


def add_pdfs_to_index(file_paths: List[str], user_id: str) -> int:
    """Backward-compatible wrapper for indexing PDFs and images."""
    return add_documents_to_index(file_paths, user_id)


def clear_index(user_id: str):
    """Delete this user's entire vector store from disk and memory."""
    _user_stores.pop(user_id, None)
    path = _user_index_dir(user_id)
    if os.path.exists(path):
        shutil.rmtree(path, ignore_errors=True)
        print(f"[VectorStore] Cleared index for user {user_id}")


def remove_pdf_from_index(user_id: str, filename: str) -> int:
    """Remove chunks associated with a specific filename from this user's index."""
    store = _get_store(user_id)
    if store and hasattr(store, "store"):
        ids_to_delete = [
            obj_id for obj_id, item in store.store.items()
            if item.get("metadata", {}).get("source") == filename
        ]

        if ids_to_delete:
            store.delete(ids_to_delete)
            os.makedirs(_user_index_dir(user_id), exist_ok=True)
            store.dump(_user_store_file(user_id))
            _user_stores[user_id] = store
            print(f"[VectorStore] Deleted {len(ids_to_delete)} chunks matching {filename} for user {user_id}")
            return len(ids_to_delete)

    return 0


def match_target_sources(question: str, indexed_files: List[str]) -> List[str]:
    """Match PDF filenames explicitly referenced in the user's question."""
    q_lower = question.lower()
    q_norm = re.sub(r"[_-]+", " ", q_lower)
    matched: List[str] = []

    for filename in indexed_files:
        fname_lower = filename.lower()
        if fname_lower in q_lower:
            matched.append(filename)
            continue

        stem = os.path.splitext(fname_lower)[0]
        stem_norm = re.sub(r"[_-]+", " ", stem).strip()
        if len(stem_norm) >= 3 and re.search(rf"\b{re.escape(stem_norm)}\b", q_norm):
            matched.append(filename)

    return matched


def retrieve_for_user(
    user_id: str,
    question: str,
    k: int = 5,
    allowed_sources: Optional[List[str]] = None,
) -> list:
    """Run hybrid similarity + keyword search, optionally scoped to specific PDF filenames."""
    import numpy as np

    store = _get_store(user_id)
    if store is None or not getattr(store, "store", None):
        return []

    allowed_set = set(allowed_sources) if allowed_sources else None
    candidates = [
        item for item in store.store.values()
        if allowed_set is None or item.get("metadata", {}).get("source") in allowed_set
    ]
    if not candidates:
        return []

    q_vec = np.asarray(get_embeddings().embed_query(question), dtype=np.float32)
    q_norm = float(np.linalg.norm(q_vec))
    q_tokens = set(_content_tokens(question))

    scored = []
    for idx, item in enumerate(candidates):
        d_vec = np.asarray(item["vector"], dtype=np.float32)
        d_norm = float(np.linalg.norm(d_vec))
        cosine = float(np.dot(q_vec, d_vec) / (q_norm * d_norm)) if q_norm > 0 and d_norm > 0 else 0.0

        if q_tokens:
            doc_tokens = set(_content_tokens(item["text"]))
            overlap = len(q_tokens & doc_tokens) / len(q_tokens)
        else:
            overlap = 0.0

        score = 0.6 * cosine + 0.4 * overlap
        scored.append((score, -idx, item))

    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return [
        Document(page_content=item["text"], metadata=item.get("metadata", {}))
        for _, _, item in scored[:k]
    ]


# ─── State ─────────────────────────────────────────────────────────────────────

class CRAGState(TypedDict):
    question: str
    session_id: str
    user_id: str
    short_term_context: str
    long_term_context: str
    target_sources: List[str]
    retrieved_context: list
    filtered_context: str
    web_context: str
    final_answer: str
    is_relevant: bool
    is_chatter: bool
    needs_web: bool
    sources: List[str]
    step_log: List[str]


# ─── Nodes ─────────────────────────────────────────────────────────────────────

def _get_chatter_output_class():
    from pydantic import BaseModel, Field
    class ChatterOutput(BaseModel):
        is_chatter: bool = Field(description="Is the user input just casual chatter or a greeting?")
    return ChatterOutput


def detect_chatter(state: CRAGState):
    question = state["question"]
    user_id = state.get("user_id", "")
    step_log = state.get("step_log", [])

    web_trigger_keywords = [
        "latest", "recent", "news", "today", "yesterday", "this week",
        "this month", "current", "now", "update", "2024", "2025", "2026",
        "trending", "breaking", "just announced", "new development"
    ]
    q_lower = question.lower()
    needs_web = any(kw in q_lower for kw in web_trigger_keywords)

    explicit_targets = state.get("target_sources") or []
    auto_targets = [] if explicit_targets else match_target_sources(question, get_indexed_files(user_id))
    target_sources = explicit_targets or auto_targets

    if target_sources:
        return {
            "is_chatter": False,
            "needs_web": needs_web,
            "target_sources": target_sources,
            "step_log": step_log + [f"router: scoped to {target_sources}, needs_web={needs_web}"],
        }

    from langchain_core.output_parsers import JsonOutputParser
    ChatterOutput = _get_chatter_output_class()
    parser = JsonOutputParser(pydantic_object=ChatterOutput)
    prompt = f"""You are a routing classifier. Return `is_chatter: true` ONLY if the user input is a pure greeting, farewell, or pleasantry (e.g., "hi", "hello", "good morning", "how are you", "thank you", "bye").
For ANY factual, informational, or document-related question—even simple ones like "what is the capital of France" or "who is Elon Musk"—you MUST return `is_chatter: false`.

{parser.get_format_instructions()}

User Input: {question}
"""
    try:
        response = get_model().invoke(prompt)
        parsed = parser.invoke(response)
        is_chatter = parsed.get("is_chatter", False)
    except Exception:
        is_chatter = False

    return {
        "is_chatter": is_chatter,
        "needs_web": needs_web,
        "target_sources": [],
        "step_log": step_log + [f"router: is_chatter={is_chatter}, needs_web={needs_web}"]
    }


def decide_chatter(state: CRAGState):
    return "chatter" if state.get("is_chatter") else "rag"


def build_chatter_prompt(state: CRAGState) -> str:
    question = state["question"]
    short_term = state.get("short_term_context", "")
    long_term = state.get("long_term_context", "")

    memory_section = ""
    if long_term:
        memory_section += f"\nUser's background:\n{long_term}\n"
    if short_term:
        memory_section += f"\nPrevious conversation:\n{short_term}\n"

    return f"""You are a friendly, helpful AI assistant. Answer the following conversational message naturally.
{memory_section}
User: {question}
Assistant:"""


def generate_chatter(state: CRAGState):
    step_log = state.get("step_log", [])
    response = get_model().invoke(build_chatter_prompt(state))
    return {
        "final_answer": response.content,
        "step_log": step_log + ["generate_chatter: responded to chatter"]
    }


def retrieve_node(state: CRAGState):
    question = state["question"]
    user_id = state.get("user_id", "")
    target_sources = state.get("target_sources") or []
    step_log = state.get("step_log", [])

    result = retrieve_for_user(
        user_id,
        question,
        k=5,
        allowed_sources=target_sources or None,
    )

    if not result:
        return {
            "retrieved_context": [],
            "sources": [],
            "step_log": step_log + ["retrieve: no docs found for this user"]
        }

    sources = sorted({d.metadata.get("source", "unknown") for d in result})
    scope_label = f" (scoped to {target_sources})" if target_sources else ""
    return {
        "retrieved_context": result,
        "sources": sources,
        "step_log": step_log + [f"retrieve: found {len(result)} chunks from {sources}{scope_label}"]
    }


def _get_grade_output_class():
    from pydantic import BaseModel, Field
    class GradeOutput(BaseModel):
        is_relevant: bool = Field(description="Are any chunks useful to answer the question?")
        relevant_indices: List[int] = Field(
            default_factory=list,
            description="0-based indices of chunks that are actually relevant to the question and requested document",
        )
    return GradeOutput


def _format_chunk_label(doc: Document, idx: Optional[int] = None) -> str:
    source = doc.metadata.get("source", "unknown")
    page = doc.metadata.get("page")
    page_str = f", Page {page + 1}" if isinstance(page, int) else ""
    prefix = f"Chunk {idx} | " if idx is not None else ""
    return f"[{prefix}Source: {source}{page_str}]"


def grade_documents(state: CRAGState):
    question = state["question"]
    context = state["retrieved_context"]
    target_sources = state.get("target_sources") or []
    step_log = state.get("step_log", [])

    if not context:
        return {
            "is_relevant": False,
            "retrieved_context": [],
            "sources": [],
            "step_log": step_log + ["grade: no chunks found, marking out-of-context"],
        }

    content = "\n\n".join(
        f"{_format_chunk_label(d, idx)}\n{d.page_content}"
        for idx, d in enumerate(context)
    )
    from langchain_core.output_parsers import JsonOutputParser
    GradeOutput = _get_grade_output_class()
    parser = JsonOutputParser(pydantic_object=GradeOutput)

    scope_instruction = (
        f"- The user specifically asked about: {', '.join(target_sources)}. Only mark chunks from those document(s) as relevant."
        if target_sources
        else "- Only mark chunks that actually contain facts needed to answer the Question."
    )

    prompt = f"""You are a strict document-grounding evaluator.

{parser.get_format_instructions()}

Task:
- Determine whether the Context Chunks below ACTUALLY contain the information needed to answer the Question.
- Return `is_relevant: true` ONLY if the chunks contain specific facts directly answering the Question, and list their 0-based indices in `relevant_indices`.
{scope_instruction}
- If the Question asks about anything NOT covered in the Context Chunks (out of context), you MUST return `is_relevant: false` and `relevant_indices: []`. Do NOT guess or assume outside knowledge counts.

Question: {question}

Context Chunks:
{content}
"""

    response = get_model().invoke(prompt)
    try:
        parsed = parser.invoke(response)
        is_relevant = bool(parsed.get("is_relevant", False))
        raw_indices = parsed.get("relevant_indices", [])
        valid_indices = [i for i in raw_indices if isinstance(i, int) and 0 <= i < len(context)]
    except Exception as e:
        print(f"Failed to parse grading output: {e}, Raw: {response.content}")
        is_relevant = False
        valid_indices = []

    if is_relevant and valid_indices:
        kept_docs = [context[i] for i in valid_indices]
    elif is_relevant:
        kept_docs = context
    else:
        kept_docs = []

    kept_sources = sorted({d.metadata.get("source", "unknown") for d in kept_docs})
    return {
        "is_relevant": is_relevant,
        "retrieved_context": kept_docs,
        "sources": kept_sources,
        "step_log": step_log + [f"grade: relevant={is_relevant}, kept={len(kept_docs)}/{len(context)} chunks from {kept_sources}"]
    }


def out_of_context_node(state: CRAGState):
    user_id = state.get("user_id", "")
    target_sources = state.get("target_sources") or []
    step_log = state.get("step_log", [])
    indexed_files = get_indexed_files(user_id)

    if not indexed_files:
        msg = "No documents are uploaded yet. Please upload a PDF or image first — I only process questions whose answers are present in your uploaded documents."
    elif target_sources:
        docs_label = ", ".join(target_sources)
        msg = f"This information is not present in {docs_label}. I only process questions that are present in the uploaded document(s)."
    else:
        msg = "This information is not present in your uploaded document(s). I only process questions whose answers are present in the uploaded PDFs or images."

    return {
        "final_answer": msg,
        "sources": [],
        "step_log": step_log + ["out_of_context: question not found in uploaded documents"],
    }


def decide_path(state: CRAGState):
    return "good" if state["is_relevant"] else "bad"


def web_search_node(state: CRAGState):
    question = state["question"]
    step_log = state.get("step_log", [])

    try:
        from tavily import TavilyClient
        client = TavilyClient(api_key=os.getenv("TAVILY_API_KEY"))
        web_result = client.search(question, search_depth="advanced", max_results=5)
        web_context = "\n\n".join(
            [f"[{i['title']}]\n{i['content']}" for i in web_result.get("results", [])]
        )
        web_sources = [i.get("url", "") for i in web_result.get("results", [])]
        print(f"[Tavily] Found {len(web_result.get('results', []))} results.")
    except Exception as e:
        print(f"[Tavily] Search failed: {e}")
        web_context = ""
        web_sources = []

    return {
        "web_context": web_context,
        "sources": sorted(set(state.get("sources", []) + web_sources)),
        "step_log": step_log + [f"web_search: fetched {len(web_sources)} web results"]
    }


def build_answer_prompt(state: CRAGState) -> str:
    question = state["question"]
    short_term = state.get("short_term_context", "")
    long_term = state.get("long_term_context", "")
    target_sources = state.get("target_sources") or []

    pdf_chunks = [
        f"### {_format_chunk_label(d)}\n{d.page_content}"
        for d in state.get("retrieved_context", [])
        if hasattr(d, "page_content")
    ]
    pdf_context = "\n\n".join(pdf_chunks)
    web_context = state.get("web_context", "")

    memory_section = ""
    if long_term:
        memory_section += f"\nUser's background (long-term memory):\n{long_term}\n"
    if short_term:
        memory_section += f"\nPrevious conversation:\n{short_term}\n"

    context_block = ""
    if web_context:
        context_block += f"## Web Search Results (latest, prioritise these for recent events):\n{web_context}\n\n"
    if pdf_context:
        context_block += f"## Document Knowledge (from uploaded PDFs):\n{pdf_context}\n"

    if not context_block:
        context_block = "No context available."

    isolation_rule = (
        f"The user specifically asked about: {', '.join(target_sources)}. Answer ONLY using excerpts from {', '.join(target_sources)} and do not include information from other PDFs."
        if target_sources
        else "Each excerpt is labeled with `[Source: <filename>]`. Keep facts from different PDFs strictly separate, never mix details across PDFs, and cite the source PDF filename when answering."
    )

    return f"""You are an expert document assistant.
{memory_section}
Answer the following question strictly using ONLY the Document Knowledge excerpts below.
- Do NOT use outside or general knowledge that is not in the excerpts.
- {isolation_rule}
- If any part of the question is not present in the excerpts, state clearly that it is not present in the document.

Question: {question}

{context_block}

Answer:"""


def generate_answer(state: CRAGState):
    step_log = state.get("step_log", [])
    response = get_model().invoke(build_answer_prompt(state))
    return {
        "final_answer": response.content,
        "step_log": step_log + ["generate: answer produced"]
    }


async def _stream_llm_tokens(prompt: str):
    """Stream tokens from the synchronous DeepSeek client without blocking the event loop."""
    import asyncio
    import threading

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()

    def _worker():
        try:
            for token in get_model().stream(prompt):
                loop.call_soon_threadsafe(queue.put_nowait, ("token", token))
        except Exception as exc:
            loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, ("end", None))

    threading.Thread(target=_worker, daemon=True).start()

    while True:
        kind, payload = await queue.get()
        if kind == "token":
            yield payload
        elif kind == "error":
            raise payload
        else:
            break


async def stream_crag_events(state_input: dict):
    """Run CRAG routing/retrieval/grading and stream LLM answer tokens in real time."""
    import asyncio

    state = dict(state_input)

    def _apply_step(node_name: str, out: dict) -> dict:
        state.update(out)
        logs = state.get("step_log") or []
        return {"type": "step", "node": node_name, "log": logs[-1] if logs else ""}

    out = await asyncio.to_thread(detect_chatter, state)
    yield _apply_step("detect_chatter", out)

    if decide_chatter(state) == "chatter":
        prompt = build_chatter_prompt(state)
        chunks: List[str] = []
        async for token in _stream_llm_tokens(prompt):
            chunks.append(token)
            yield {"type": "token", "token": token}
        answer = "".join(chunks).strip()
        yield {"type": "step", "node": "generate_chatter", "log": "generate_chatter: streamed response"}
        yield {"type": "done", "answer": answer, "sources": []}
        return

    out = await asyncio.to_thread(retrieve_node, state)
    yield _apply_step("retrieve", out)

    out = await asyncio.to_thread(grade_documents, state)
    yield _apply_step("grade", out)

    if decide_after_grade(state) == "out_of_context":
        out = await asyncio.to_thread(out_of_context_node, state)
        yield _apply_step("out_of_context", out)
        yield {"type": "done", "answer": state["final_answer"], "sources": []}
        return

    prompt = build_answer_prompt(state)
    chunks = []
    async for token in _stream_llm_tokens(prompt):
        chunks.append(token)
        yield {"type": "token", "token": token}
    answer = "".join(chunks).strip()
    yield {"type": "step", "node": "generate", "log": "generate: streamed answer"}
    yield {"type": "done", "answer": answer, "sources": state.get("sources", [])}


# ─── Graph ─────────────────────────────────────────────────────────────────────

def decide_after_grade(state: CRAGState):
    is_relevant = state.get("is_relevant", False)
    if not is_relevant:
        return "out_of_context"
    return "generate"


_graph = None


def get_graph():
    """Lazily build and cache the CRAG LangGraph.
    This prevents heavy compilation from blocking port binding on startup."""
    global _graph
    if _graph is None:
        from langgraph.graph import StateGraph, END
        print("[RAG] Compiling LangGraph...")
        builder = StateGraph(CRAGState)

        builder.add_node("detect_chatter", detect_chatter)
        builder.add_node("generate_chatter", generate_chatter)
        builder.add_node("retrieve", retrieve_node)
        builder.add_node("grade", grade_documents)
        builder.add_node("out_of_context", out_of_context_node)
        builder.add_node("generate", generate_answer)

        builder.set_entry_point("detect_chatter")
        builder.add_conditional_edges(
            "detect_chatter", decide_chatter,
            {"chatter": "generate_chatter", "rag": "retrieve"}
        )
        builder.add_edge("generate_chatter", END)
        builder.add_edge("retrieve", "grade")
        builder.add_conditional_edges(
            "grade", decide_after_grade,
            {"generate": "generate", "out_of_context": "out_of_context"}
        )
        builder.add_edge("out_of_context", END)
        builder.add_edge("generate", END)

        _graph = builder.compile()
        print("[RAG] LangGraph compiled.")
    return _graph
