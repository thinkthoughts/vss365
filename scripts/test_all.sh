#!/bin/sh
# Run every automated check from the repository root. No paid API calls are made.
# Browser tests need: pip install playwright && python3 -m playwright install chromium
# Accessibility scans need axe-core: npm install --prefix /tmp/axe axe-core@4 (or set AXE_PATH)
set -e
echo "== Site publishing, editorial converter, app static checks (Python) =="
python3 -m unittest discover -s tests -p 'test_*.py' -v
echo "== Word-generation API (Python, mock provider) =="
python3 -m unittest discover -s tests/api -v
echo "== Shared models, app logic, contract, generation client (Node) =="
node --test tests/app/*.test.mjs
echo "== Browser tests (Chromium; site + mock API on one origin) =="
python3 -m unittest discover -s tests/browser -v
echo "== Publishing check =="
python3 scripts/publish.py --check
