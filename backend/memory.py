"""
Memory Manager — Short-term and Long-term memory for the CRAG system.

Short-term: Last N messages per session (stored in SQLite `messages` table).
Long-term:  Summarized facts per user (stored in `long_term_memory` table),
            updated periodically using the LLM.
"""

from typing import List
from database import (
    get_long_term_record,
    get_recent_messages,
    insert_message,
    upsert_long_term_record,
)
from rag import get_model

SHORT_TERM_LIMIT = 10          # last N messages kept in context
SUMMARIZE_EVERY = 20           # summarize long-term every N messages


# ─── Short-Term Memory ─────────────────────────────────────────────────────────

async def get_short_term(user_id: str) -> List[dict]:
    """Return the last SHORT_TERM_LIMIT messages for a user."""
    return await get_recent_messages(user_id, SHORT_TERM_LIMIT)


def format_short_term(messages: List[dict]) -> str:
    """Format short-term messages into a readable context string."""
    if not messages:
        return ""
    lines = []
    for m in messages:
        role = "User" if m["role"] == "user" else "Assistant"
        lines.append(f"{role}: {m['content']}")
    return "\n".join(lines)


# ─── Long-Term Memory ──────────────────────────────────────────────────────────

async def get_long_term(user_id: str) -> str:
    """Return the long-term memory summary for a user."""
    doc = await get_long_term_record(user_id)
    if not doc:
        return ""
    return doc.get("summary", "")


async def update_long_term(user_id: str, new_qa: str):
    """
    Append a new Q&A turn to long-term memory.
    Every SUMMARIZE_EVERY turns, re-summarize using the LLM.
    """
    doc = await get_long_term_record(user_id)

    if not doc:
        turns = [new_qa]
        summary = ""
    else:
        turns = doc.get("turns", [])
        turns.append(new_qa)
        summary = doc.get("summary", "")

    if len(turns) % SUMMARIZE_EVERY == 0:
        summary = await _summarize(turns, summary)
        turns = []  # reset turns after summarizing

    await upsert_long_term_record(user_id, turns, summary)


async def _summarize(turns: List[str], existing_summary: str) -> str:
    """Use LLM to compress conversation history into key facts."""
    history_text = "\n".join(turns[-SUMMARIZE_EVERY:])
    prompt = f"""You are a memory assistant. Extract key facts and important information from this conversation history.

Existing summary:
{existing_summary or "None yet."}

New conversation turns:
{history_text}

Create a concise updated summary capturing the most important facts about this user's interests, topics discussed, and notable information. Keep it under 300 words.

Summary:"""
    llm = get_model()
    result = llm.invoke(prompt)
    return result.content


# ─── Save Turn ─────────────────────────────────────────────────────────────────

async def save_turn(user_id: str, question: str, answer: str, sources: list = []):
    """Persist a Q&A turn to short-term (messages) and update long-term memory."""
    await insert_message(user_id, "user", question, [])
    await insert_message(user_id, "assistant", answer, sources)

    qa_text = f"Q: {question}\nA: {answer}"
    await update_long_term(user_id, qa_text)
