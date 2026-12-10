#!/bin/sh
# Run every automated check. Usage: sh scripts/test_all.sh   (from the repository root)
# Browser tests need: pip install playwright && python3 -m playwright install chromium
# Accessibility scans need axe-core: npm install --prefix /tmp/axe axe-core@4 (or set AXE_PATH)
set -e
echo "== Existing site: publishing regression and app static checks (Python) =="
python3 -m unittest discover -s tests -p 'test_*.py' -v
echo "== App logic, model registry and contract (Node) =="
node --test tests/app/*.test.mjs
echo "== Browser tests (Chromium) =="
python3 -m unittest discover -s tests/browser -v
echo "== Publishing check =="
python3 scripts/publish.py --check
