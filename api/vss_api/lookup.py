"""Deterministic scientific-data lookups (no general URL fetching).

PubChem PUG REST is queried at one fixed host and path template, by a validated
compound name, for molecular formula and weight. Results are cached in SQLite.
A lookup failure never fails generation: the draft keeps its unverified labels.
"""
from __future__ import annotations

import json
import re
import time
import urllib.parse

from .providers import ProviderError, ProviderTimeout

PUBCHEM_HOST = "https://pubchem.ncbi.nlm.nih.gov"
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ,'()\[\]+\-]{0,79}$")
FOUND, NOT_FOUND, UNAVAILABLE, INVALID = "found", "not_found", "unavailable", "invalid_name"


def pubchem_url(name: str) -> str:
    return f"{PUBCHEM_HOST}/rest/pug/compound/name/{urllib.parse.quote(name, safe='')}/property/MolecularFormula,MolecularWeight/JSON"


class PubChem:
    def __init__(self, store=None, timeout=5.0, transport=None, clock=time.time, ttl_seconds=30 * 86400):
        self.store, self.timeout, self.clock, self.ttl = store, timeout, clock, ttl_seconds
        self.transport = transport or (lambda url, timeout: _get(url, timeout))

    def compound(self, name):
        """Return (status, record). record = {cid, formula, weight, url} when found."""
        if not isinstance(name, str) or not NAME.match(name.strip()):
            return INVALID, None
        key = name.strip().lower()
        if self.store:
            hit = self.store.lookup_get("pubchem:" + key, self.ttl, self.clock())
            if hit is not None:
                return hit["status"], hit.get("record")
        try:
            status_code, body = self.transport(pubchem_url(key), self.timeout)
        except (ProviderTimeout, ProviderError, OSError):
            return UNAVAILABLE, None
        if status_code == 404:
            result = (NOT_FOUND, None)
        elif status_code != 200:
            return UNAVAILABLE, None
        else:
            try:
                props = json.loads(body)["PropertyTable"]["Properties"][0]
                cid = int(props["CID"])
                record = {"cid": cid, "formula": str(props["MolecularFormula"]), "weight": str(props.get("MolecularWeight", "")),
                          "url": f"{PUBCHEM_HOST}/compound/{cid}"}
                result = (FOUND, record)
            except (ValueError, KeyError, IndexError, TypeError):
                return UNAVAILABLE, None
        if self.store:
            self.store.lookup_put("pubchem:" + key, {"status": result[0], "record": result[1]}, self.clock())
        return result


def _get(url, timeout):
    import socket
    import urllib.error
    import urllib.request
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "vss365-api/0.3 (+https://vss365.now)"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, res.read(200_000)
    except urllib.error.HTTPError as e:
        return e.code, b""
    except (socket.timeout, TimeoutError) as e:
        raise ProviderTimeout() from e
    except urllib.error.URLError as e:
        raise ProviderError("connection failed") from e

