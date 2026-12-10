"""Usage state: rate limiting (in memory), daily budget, per-client limits and
the duplicate-request cache (SQLite, survives restarts). Run with one worker
process and several threads so in-memory limits stay consistent."""
from __future__ import annotations

import collections
import datetime
import json
import pathlib
import sqlite3
import threading
import time


def utc_day(now: float) -> str:
    return datetime.datetime.fromtimestamp(now, datetime.timezone.utc).date().isoformat()


def seconds_to_midnight(now: float) -> int:
    d = datetime.datetime.fromtimestamp(now, datetime.timezone.utc)
    nxt = (d + datetime.timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(1, int((nxt - d).total_seconds()))


class RateLimiter:
    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self._events = collections.defaultdict(collections.deque)
        self._lock = threading.Lock()

    def check(self, client: str, now: float) -> int:
        """Return 0 when allowed (and record), else seconds to wait."""
        with self._lock:
            q = self._events[client]
            while q and now - q[0] >= 60:
                q.popleft()
            if len(q) >= self.per_minute:
                return max(1, int(60 - (now - q[0])) + 1)
            q.append(now)
            return 0


class Store:
    def __init__(self, path: pathlib.Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._lock = threading.Lock()
        with self._lock:
            self._db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS budget (day TEXT PRIMARY KEY, requests INTEGER NOT NULL DEFAULT 0, tokens INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS client_daily (day TEXT, client TEXT, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, client));
                CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, created REAL NOT NULL, request_id TEXT NOT NULL, document TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS lookups (key TEXT PRIMARY KEY, created REAL NOT NULL, value TEXT NOT NULL);
            """)

    # ----- budget -----
    def usage(self, day):
        with self._lock:
            row = self._db.execute("SELECT requests, tokens FROM budget WHERE day=?", (day,)).fetchone()
        return row or (0, 0)

    def reserve(self, day, client, request_budget, token_budget, client_limit):
        """Atomically check limits and count one provider request. Returns None or an error code."""
        with self._lock:
            req, tok = self._db.execute("SELECT requests, tokens FROM budget WHERE day=?", (day,)).fetchone() or (0, 0)
            if request_budget and req >= request_budget:
                return "budget_exhausted"
            if token_budget and tok >= token_budget:
                return "budget_exhausted"
            (count,) = self._db.execute("SELECT count FROM client_daily WHERE day=? AND client=?", (day, client)).fetchone() or (0,)
            if count >= client_limit:
                return "daily_limit"
            self._db.execute("INSERT INTO budget(day, requests) VALUES(?, 1) ON CONFLICT(day) DO UPDATE SET requests=requests+1", (day,))
            self._db.execute("INSERT INTO client_daily(day, client, count) VALUES(?, ?, 1) ON CONFLICT(day, client) DO UPDATE SET count=count+1", (day, client))
            return None

    def add_tokens(self, day, tokens):
        if tokens:
            with self._lock:
                self._db.execute("INSERT INTO budget(day, tokens) VALUES(?, ?) ON CONFLICT(day) DO UPDATE SET tokens=tokens+?", (day, tokens, tokens))

    # ----- duplicate cache -----
    def cache_get(self, key, ttl_seconds, now):
        with self._lock:
            row = self._db.execute("SELECT created, request_id, document FROM cache WHERE key=?", (key,)).fetchone()
        if row and now - row[0] <= ttl_seconds:
            return row[1], json.loads(row[2])
        return None

    # ----- lookup cache (deterministic data adapters) -----
    def lookup_get(self, key, ttl_seconds, now):
        with self._lock:
            row = self._db.execute("SELECT created, value FROM lookups WHERE key=?", (key,)).fetchone()
        return json.loads(row[1]) if row and now - row[0] <= ttl_seconds else None

    def lookup_put(self, key, value, now):
        with self._lock:
            self._db.execute("INSERT OR REPLACE INTO lookups(key, created, value) VALUES(?,?,?)", (key, now, json.dumps(value)))

    def cache_put(self, key, request_id, doc, now):
        with self._lock:
            self._db.execute("INSERT OR REPLACE INTO cache(key, created, request_id, document) VALUES(?,?,?,?)",
                             (key, now, request_id, json.dumps(doc, ensure_ascii=False)))


class InFlight:
    """Collapse concurrent identical requests onto one provider call."""

    def __init__(self):
        self._lock = threading.Lock()
        self._running: dict[str, dict] = {}

    def begin(self, key):
        with self._lock:
            slot = self._running.get(key)
            if slot:
                return slot, False
            slot = {"event": threading.Event(), "result": None}
            self._running[key] = slot
            return slot, True

    def finish(self, key, result):
        with self._lock:
            slot = self._running.pop(key, None)
        if slot:
            slot["result"] = result
            slot["event"].set()


def now() -> float:
    return time.time()
