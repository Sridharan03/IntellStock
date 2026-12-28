"""Groq-Powered AI Copilot Service for IntellStock.

Exclusively handles LLM completions through the Groq API with token-optimized
retrieval context, response caching, multi-turn memory optimization, and
backend-only API key management.
"""

from __future__ import annotations

import hashlib
import os
import time
from pathlib import Path
from typing import Any

import requests

from app.context_builder import build_retrieval_context


# ============================================================
# GROQ CONFIGURATION
# ============================================================

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

# GPT-OSS 20B is available on Groq and is suitable for this Copilot.
DEFAULT_MODEL = "openai/gpt-oss-20b"

REQUEST_TIMEOUT_SECONDS = 30


# ============================================================
# IN-MEMORY RESPONSE CACHE
# ============================================================

# hash -> (response_dict, timestamp)
_RESPONSE_CACHE: dict[str, tuple[dict, float]] = {}
MAX_CACHE_ENTRIES = 256
_ENV_MTIME_NS: int | None = None

# Cache successful responses for 5 minutes.
CACHE_TTL_SECONDS = 300


# ============================================================
# ENVIRONMENT LOADING
# ============================================================

def load_env() -> None:
    """Load backend-only configuration from the project .env file.

    The .env file is expected at the project root, one level above app/.
    Values in the project .env file take precedence so the key can be
    changed while the server is running.
    """

    env_file = Path(__file__).resolve().parent.parent / ".env"

    global _ENV_MTIME_NS
    try:
        mtime_ns = env_file.stat().st_mtime_ns
    except OSError:
        return
    if _ENV_MTIME_NS == mtime_ns:
        return

    try:
        lines = env_file.read_text(encoding="utf-8").splitlines()
    except OSError:
        return

    for line in lines:
        line = line.strip()

        if not line:
            continue

        if line.startswith("#"):
            continue

        if "=" not in line:
            continue

        key, value = line.split("=", 1)

        key = key.strip().removeprefix("export ").strip()
        value = value.strip().strip('"').strip("'")

        if key:
            os.environ[key] = value
    _ENV_MTIME_NS = mtime_ns


# ============================================================
# ERROR RESPONSE
# ============================================================

def _error(
    reply: str,
    error_code: str,
    *,
    retryable: bool,
    http_status: int,
) -> dict[str, Any]:
    """Return a stable, safe error contract for the API and frontend."""

    return {
        "reply": reply,
        "provider": "groq",
        "cached": False,
        "error": True,
        "retryable": retryable,
        "error_code": error_code,
        "http_status": http_status,
    }


# ============================================================
# CACHE MANAGEMENT
# ============================================================

def clear_response_cache() -> None:
    """Clear response cache when dataset is updated or stock changes."""

    _RESPONSE_CACHE.clear()


# ============================================================
# MAIN GROQ COPILOT FUNCTION
# ============================================================

def generate_response(
    conn,
    message: str,
    history: list[dict] | None = None,
    cache_scope: str = "default",
) -> dict[str, Any]:
    """Generate a factual, dataset-backed AI Copilot response using Groq API."""

    # --------------------------------------------------------
    # 1. Load environment
    # --------------------------------------------------------

    load_env()

    api_key = os.getenv("GROQ_API_KEY", "").strip()

    if not api_key or api_key == "your_groq_api_key_here":
        return _error(
            "⚠️ Groq API key is not configured. "
            "Add GROQ_API_KEY to the backend .env file and restart the server.",
            "missing_key",
            retryable=False,
            http_status=503,
        )

    # --------------------------------------------------------
    # 2. Validate user message
    # --------------------------------------------------------

    text = str(message or "").strip()

    if not text:
        return _error(
            "Please enter a question or query for IntellStock Copilot.",
            "invalid_request",
            retryable=False,
            http_status=400,
        )

    # --------------------------------------------------------
    # 3. Make sure a dataset is loaded
    # --------------------------------------------------------

    try:
        product_count = conn.execute(
            "SELECT COUNT(*) FROM products"
        ).fetchone()[0]
    except Exception as exc:
        print("DATABASE ERROR:", repr(exc))

        return _error(
            "⚠️ Unable to read the current warehouse workspace.",
            "database_error",
            retryable=True,
            http_status=500,
        )

    if product_count == 0:
        return _error(
            "Upload and process a dataset first. "
            "Copilot can then answer questions using your current "
            "in-memory warehouse workspace.",
            "dataset_required",
            retryable=False,
            http_status=409,
        )

    # --------------------------------------------------------
    # 4. Dataset timestamp for cache invalidation
    # --------------------------------------------------------

    try:
        ds_setting = conn.execute(
            """
            SELECT setting_value
            FROM app_settings
            WHERE setting_key='dataset_imported_at'
            """
        ).fetchone()

        ds_stamp = ds_setting[0] if ds_setting else "no_dataset"

    except Exception:
        ds_stamp = "no_dataset"

    # --------------------------------------------------------
    # 5. Cache lookup
    # --------------------------------------------------------

    model_for_cache = os.getenv("GROQ_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    cache_key = hashlib.sha256(
        f"{cache_scope}:{id(conn)}:{text.lower()}:{ds_stamp}:{model_for_cache}".encode("utf-8")
    ).hexdigest()

    now_time = time.time()

    cached_item = _RESPONSE_CACHE.get(cache_key)

    if cached_item:
        cached_res, timestamp = cached_item

        if now_time - timestamp < CACHE_TTL_SECONDS:
            res_copy = dict(cached_res)
            res_copy["cached"] = True
            return res_copy

        # Remove expired cache entry.
        _RESPONSE_CACHE.pop(cache_key, None)

    # --------------------------------------------------------
    # 6. Retrieve relevant dataset context
    # --------------------------------------------------------

    try:
        context_str = build_retrieval_context(conn, text)
    except Exception as exc:
        print("CONTEXT BUILDER ERROR:", repr(exc))

        return _error(
            "⚠️ Unable to retrieve warehouse information for Copilot.",
            "context_error",
            retryable=True,
            http_status=500,
        )
    # Keep the request below Groq's organization token-per-minute limit while
    # retaining the beginning of the structured, query-prioritized context.
    context_str = context_str[:16000]

    # --------------------------------------------------------
    # 7. System prompt
    # --------------------------------------------------------

    system_prompt = (
        "You are IntellStock's AI Warehouse Copilot, "
        "an enterprise inventory intelligence assistant.\n\n"

        "Your task is to answer user questions with high precision "
        "using ONLY the provided Workspace Database Context below.\n\n"

        "STRICT GUIDELINES:\n"

        "1. Base every statement, number, stock level, supplier metric, "
        "forecast, and recommendation strictly on the supplied "
        "Database Context.\n"

        "2. Do NOT invent or hallucinate products, stock quantities, "
        "forecasts, warehouse locations, supplier names, or other "
        "warehouse facts.\n"

        "3. If the required information is missing from the context, "
        "explicitly say that the uploaded dataset does not contain "
        "sufficient information to answer the question.\n"

        "4. Always reply in GitHub-flavored markdown that a chat UI "
        "can render.\n"

        "5. Use ## or ### headings for sections when appropriate.\n"

        "6. Use markdown tables with a header row and a |---|---| "
        "separator for SKUs, stock, suppliers, and comparisons.\n"

        "7. Use numbered lists (1. 2. 3.) for recommended actions.\n"

        "8. Use bullet lists starting with '- ' for takeaways.\n"

        "9. Use **bold** for product names, quantities, and currency "
        "amounts.\n"

        "10. Do not wrap the whole answer in a code fence.\n"

        "11. Always format currency amounts in Indian Rupees (₹) "
        "when present.\n\n"

        "--- WORKSPACE DATABASE CONTEXT ---\n"
        f"{context_str}\n"
        "-----------------------------------"
    )

    # --------------------------------------------------------
    # 8. Conversation history
    # --------------------------------------------------------

    formatted_messages: list[dict[str, str]] = [
        {
            "role": "system",
            "content": system_prompt,
        }
    ]

    for item in (history or [])[-3:]:

        if not isinstance(item, dict):
            continue

        role = item.get("role")

        content = str(
            item.get("text")
            or item.get("content")
            or ""
        ).strip()

        if not content:
            continue

        if role in {"user", "bot", "assistant"}:

            normalized_role = (
                "assistant"
                if role in {"bot", "assistant"}
                else "user"
            )

            formatted_messages.append(
                {
                    "role": normalized_role,
                    "content": content[:600],
                }
            )

    # --------------------------------------------------------
    # 9. Add current user message
    # --------------------------------------------------------

    formatted_messages.append(
        {
            "role": "user",
            "content": text[:1000],
        }
    )

    # --------------------------------------------------------
    # 10. Model configuration
    # --------------------------------------------------------

    model = (
        os.getenv("GROQ_MODEL", DEFAULT_MODEL).strip()
        or DEFAULT_MODEL
    )

    try:
        max_completion_tokens = int(
            os.getenv("MAX_TOKENS", "1200")
        )

        temperature = float(
            os.getenv("TEMPERATURE", "0.2")
        )

    except ValueError:

        max_completion_tokens = 1200
        temperature = 0.2

    # Keep values sensible.
    max_completion_tokens = max(
        100,
        min(max_completion_tokens, 4000),
    )

    temperature = max(
        0.0,
        min(temperature, 2.0),
    )

    # --------------------------------------------------------
    # 11. Groq request payload
    # --------------------------------------------------------

    # IMPORTANT:
    # We intentionally do NOT send reasoning_effort or
    # include_reasoning here.
    #
    # This keeps the request identical in structure to the
    # PowerShell request that successfully reached Groq.

    payload = {
        "model": model,
        "messages": formatted_messages,
        "temperature": temperature,
        "max_completion_tokens": max_completion_tokens,
        "reasoning_effort": "low",
    }

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "User-Agent": "IntellStock-AI/1.0",
    }

    # --------------------------------------------------------
    # 12. Send request to Groq
    # --------------------------------------------------------

    try:

        print("========================================")
        print("INTELLSTOCK GROQ REQUEST")
        print("Model:", model)
        print("Message length:", len(text))
        print("========================================")

        response = requests.post(
            GROQ_URL,
            headers=headers,
            json=payload,
            timeout=REQUEST_TIMEOUT_SECONDS,
        )

        print("GROQ STATUS:", response.status_code)

        # Avoid printing response bodies because Windows consoles may not
        # support currency and other Unicode characters returned by the model.

    # --------------------------------------------------------
    # 13. Timeout
    # --------------------------------------------------------

    except requests.Timeout:

        print("GROQ TIMEOUT")

        return _error(
            "⏱️ Groq request timed out. Please try again.",
            "timeout",
            retryable=True,
            http_status=504,
        )

    # --------------------------------------------------------
    # 14. Connection/network error
    # --------------------------------------------------------

    except requests.ConnectionError as exc:

        print(
            "GROQ CONNECTION ERROR:",
            repr(exc),
        )

        return _error(
            f"🌐 Unable to reach Groq AI API: {exc}",
            "network",
            retryable=True,
            http_status=502,
        )

    # --------------------------------------------------------
    # 15. Other requests errors
    # --------------------------------------------------------

    except requests.RequestException as exc:

        print(
            "GROQ REQUEST ERROR:",
            repr(exc),
        )

        return _error(
            f"🌐 Groq request failed: {exc}",
            "network",
            retryable=True,
            http_status=502,
        )

    # --------------------------------------------------------
    # 16. Unexpected HTTP/library error
    # --------------------------------------------------------

    except Exception as exc:

        print(
            "GROQ UNKNOWN ERROR:",
            repr(exc),
        )

        return _error(
            f"⚠️ Copilot could not complete the request: {exc}",
            "internal",
            retryable=True,
            http_status=502,
        )

    # --------------------------------------------------------
    # 17. Handle non-200 Groq responses
    # --------------------------------------------------------

    if response.status_code != 200:

        try:

            error_json = response.json()

            error_detail = (
                error_json
                .get("error", {})
                .get("message")
            )

            if not error_detail:
                error_detail = response.text

        except Exception:

            error_detail = response.text

        # Authentication failure
        if response.status_code == 401:

            return _error(
                "⚠️ Invalid Groq API key. "
                "Generate a new key and update the backend configuration.",
                "invalid_key",
                retryable=False,
                http_status=502,
            )

        # Forbidden
        if response.status_code == 403:

            return _error(
                f"⚠️ Groq denied this request: {error_detail}",
                "forbidden",
                retryable=False,
                http_status=502,
            )

        # Rate limit
        if response.status_code == 429:

            return _error(
                "⏳ Groq rate limit reached. "
                "Please try again shortly.",
                "rate_limited",
                retryable=True,
                http_status=429,
            )

        # Server-side error
        if response.status_code >= 500:

            return _error(
                "⚠️ Groq is temporarily unavailable. "
                "Please try again later.",
                f"http_{response.status_code}",
                retryable=True,
                http_status=502,
            )

        return _error(
            f"⚠️ Groq rejected this request: {error_detail}",
            f"http_{response.status_code}",
            retryable=False,
            http_status=502,
        )

    # --------------------------------------------------------
    # 18. Parse successful response
    # --------------------------------------------------------

    try:

        resp_data = response.json()

    except ValueError as exc:

        print(
            "GROQ JSON ERROR:",
            repr(exc),
        )

        return _error(
            "⚠️ Groq returned an invalid response.",
            "invalid_response",
            retryable=True,
            http_status=502,
        )

    # --------------------------------------------------------
    # 19. Extract assistant response
    # --------------------------------------------------------

    try:

        choices = resp_data.get("choices", [])

        if not choices:
            return _error(
                "⚠️ Groq returned no choices.",
                "empty_response",
                retryable=True,
                http_status=502,
            )

        message_data = choices[0].get("message", {})

        content = message_data.get("content")
        if isinstance(content, list):
            reply_text = "".join(
                str(part.get("text", ""))
                for part in content
                if isinstance(part, dict)
            ).strip()
        else:
            reply_text = str(content or "").strip()

    except Exception as exc:

        print(
            "GROQ RESPONSE PARSING ERROR:",
            repr(exc),
        )

        return _error(
            "⚠️ Unable to read Groq's response.",
            "response_parse_error",
            retryable=True,
            http_status=502,
        )

    # --------------------------------------------------------
    # 20. Empty answer check
    # --------------------------------------------------------

    if not reply_text:

        return _error(
            "⚠️ Groq returned no visible answer. Please try again.",
            "empty_response",
            retryable=True,
            http_status=502,
        )

    # --------------------------------------------------------
    # 21. Successful result
    # --------------------------------------------------------

    result = {
        "reply": reply_text,
        "provider": "groq",
        "cached": False,
        "error": False,
    }
    if any(term in text.lower() for term in ("purchase request", "create a purchase", "buy", "order")):
        candidate = conn.execute(
            """SELECT p.product_id, p.product_name, p.supplier_id, p.warehouse_id,
                      p.unit_cost, p.reorder_point, p.safety_stock,
                      p.minimum_order_quantity, p.supplier_id, i.current_stock,
                      i.reserved_stock, i.damaged_stock, i.in_transit_stock
               FROM products p
               JOIN inventory i ON i.product_id=p.product_id
               ORDER BY (i.current_stock - i.reserved_stock - i.damaged_stock
                         - p.reorder_point) ASC
               LIMIT 1"""
        ).fetchone()
        if candidate:
            available = max(0, candidate["current_stock"] - candidate["reserved_stock"] - candidate["damaged_stock"])
            quantity = max(
                int(candidate["minimum_order_quantity"] or 1),
                int(candidate["reorder_point"] or 0) + int(candidate["safety_stock"] or 0)
                - available - int(candidate["in_transit_stock"] or 0),
            )
            result["pending_action"] = {
                "type": "PURCHASE_REQUEST",
                "product_id": candidate["product_id"],
                "product_name": candidate["product_name"],
                "supplier_id": candidate["supplier_id"],
                "warehouse_id": candidate["warehouse_id"],
                "quantity": quantity,
                "unit_cost": float(candidate["unit_cost"] or 0),
                "estimated_cost": round(quantity * float(candidate["unit_cost"] or 0), 2),
                "reason": "Purchase request recommended by Copilot from current stock and reorder thresholds.",
            }
    elif any(term in text.lower() for term in ("cancel order", "cancel purchase", "cancel po")):
        po_id = next(
            (word.strip(".,:;()[]") for word in text.split() if word.upper().startswith(("PO-", "PR-"))),
            None,
        )
        if po_id:
            order = conn.execute("SELECT po_id, status FROM purchase_orders WHERE po_id=?", (po_id,)).fetchone()
            if order:
                result["pending_action"] = {
                    "type": "CANCEL_PURCHASE_ORDER",
                    "po_id": order["po_id"],
                    "reason": "Cancellation requested by the user through Copilot.",
                }

    # --------------------------------------------------------
    # 22. Cache successful response
    # --------------------------------------------------------

    if len(_RESPONSE_CACHE) >= MAX_CACHE_ENTRIES:
        _RESPONSE_CACHE.pop(next(iter(_RESPONSE_CACHE)))
    _RESPONSE_CACHE[cache_key] = (
        result,
        now_time,
    )

    return result