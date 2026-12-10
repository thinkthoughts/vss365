"""Generation providers behind one interface: generate(word, language, context) -> Result.

Live adapters use the standard library HTTP client. Credentials stay inside the
adapter; errors raised to callers carry no response bodies or headers.
"""
from __future__ import annotations

import dataclasses
import json
import re
import socket
import time
import urllib.error
import urllib.request

from .prompt import build_messages


class ProviderTimeout(Exception):
    """The provider took longer than the configured timeout."""


class ProviderError(Exception):
    """The provider failed; message is safe for logs (status codes only)."""


class ProviderInvalidOutput(Exception):
    """The provider answered with content that is not a JSON object."""


@dataclasses.dataclass
class Result:
    raw: object
    generator: str
    tokens: int = 0


def default_transport(url, headers, body, timeout):
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as e:
        return e.code, b""
    except (socket.timeout, TimeoutError) as e:
        raise ProviderTimeout() from e
    except urllib.error.URLError as e:
        if isinstance(e.reason, (socket.timeout, TimeoutError)):
            raise ProviderTimeout() from e
        raise ProviderError("connection failed") from e


def parse_json_object(text) -> dict:
    if not isinstance(text, str):
        raise ProviderInvalidOutput("no text content")
    t = text.strip()
    m = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", t, re.S)
    if m:
        t = m.group(1)
    try:
        obj = json.loads(t)
    except json.JSONDecodeError as e:
        raise ProviderInvalidOutput("content is not JSON") from e
    if not isinstance(obj, dict):
        raise ProviderInvalidOutput("content is not a JSON object")
    return obj


class OpenAIProvider:
    """OpenAI Chat Completions (also any OpenAI-compatible endpoint via VSS_OPENAI_BASE_URL)."""
    name = "openai"

    def __init__(self, config, transport=default_transport):
        self._key, self._base, self._model = config.api_key, config.base_url, config.model
        self._max_tokens, self._timeout, self._transport = config.max_output_tokens, config.provider_timeout, transport

    def generate(self, word, language, ctx):
        system, user = build_messages(word, language, ctx["models"], ctx["domains"])
        body = json.dumps({
            "model": self._model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "response_format": {"type": "json_object"},
            "max_completion_tokens": self._max_tokens,
        }).encode()
        status, data = self._transport(f"{self._base}/chat/completions",
                                       {"Authorization": f"Bearer {self._key}", "Content-Type": "application/json"}, body, self._timeout)
        if status != 200:
            raise ProviderError(f"HTTP {status}")
        try:
            payload = json.loads(data)
            content = payload["choices"][0]["message"]["content"]
            tokens = int(payload.get("usage", {}).get("total_tokens", 0))
        except (ValueError, KeyError, IndexError, TypeError, AttributeError) as e:
            raise ProviderInvalidOutput("unexpected response shape") from e
        return Result(parse_json_object(content), f"openai:{self._model}", tokens)


class AnthropicProvider:
    """Anthropic Messages API."""
    name = "anthropic"

    def __init__(self, config, transport=default_transport):
        self._key, self._base, self._model = config.api_key, config.base_url, config.model
        self._max_tokens, self._timeout, self._transport = config.max_output_tokens, config.provider_timeout, transport

    def generate(self, word, language, ctx):
        system, user = build_messages(word, language, ctx["models"], ctx["domains"])
        body = json.dumps({"model": self._model, "max_tokens": self._max_tokens, "system": system,
                           "messages": [{"role": "user", "content": user}]}).encode()
        status, data = self._transport(f"{self._base}/v1/messages",
                                       {"x-api-key": self._key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                                       body, self._timeout)
        if status != 200:
            raise ProviderError(f"HTTP {status}")
        try:
            payload = json.loads(data)
            text = "".join(b.get("text", "") for b in payload["content"] if b.get("type") == "text")
            usage = payload.get("usage", {})
            tokens = int(usage.get("input_tokens", 0)) + int(usage.get("output_tokens", 0))
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            raise ProviderInvalidOutput("unexpected response shape") from e
        return Result(parse_json_object(text), f"anthropic:{self._model}", tokens)


class MockProvider:
    """Deterministic drafts for development and automated tests (no network, no cost)."""
    name = "mock"

    def __init__(self, config=None, sleep=time.sleep):
        self._sleep = sleep
        self._timeout = getattr(config, "provider_timeout", 60.0)

    def generate(self, word, language, ctx):
        from .mock_data import mock_draft
        if word == "mock-timeout":
            raise ProviderTimeout()
        if word == "mock-error":
            raise ProviderError("HTTP 500")
        if word == "mock-slow":
            self._sleep(1.5)
        if word == "mock-garbage":
            raise ProviderInvalidOutput("content is not JSON")
        return Result(mock_draft(word, language), "mock", 0)


def make_provider(config):
    if config.mode == "mock":
        return MockProvider(config)
    if config.mode == "openai":
        return OpenAIProvider(config)
    if config.mode == "anthropic":
        return AnthropicProvider(config)
    return None
