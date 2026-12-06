# ConceptTrace build log

Built on December 2, 2026 with Python 3.12.3. The app follows the Math × Physics study graph selected in Neon consultation NEON-20261202-RELATE-IDEA-01.

- `app.py` serves the offline page and the six JSON endpoints. `store.py` handles Relate connections, counts, and per-statement query metadata.
- `seed.py` rebuilds `data/exam_graph.rl` from `data/seed_data.py` in a transaction, then replaces the file after the new store has closed. `scripts/inspect_rl.py` reads the file through a read-only connection.
- `static/index.html`, `static/style.css`, and `static/app.js` provide the graph, diagnosis, study plan, mastery controls, and live inspector. The vendored Cytoscape.js 3.33.1 distribution matches upstream Git blob `c1364fdec9699afad463b34cf6174b4d10067e4f`.
- `requirements.txt` pins the tested package versions. `README.md`, `LICENSE`, and `.gitignore` document and package the app for local use.

## Acceptance checks

Commands use the project root with its virtual environment active, unless the check creates a fresh environment. The `/tmp/concepttrace-asgi.py` and `/tmp/concepttrace-ui.cjs` scripts were temporary verification harnesses. The first sent real ASGI request messages to the FastAPI app over a test transport. The second ran the delivered page scripts and Cytoscape against jsdom and sent their API calls to that same app. The harnesses used the shipped Relate file and replaced neither API results nor Cypher traces.

### 1. Fresh environment and seed — PASS

```sh
python3 -m venv .venv
source .venv/bin/activate
PIP_RETRIES=0 pip install -r requirements.txt
PIP_NO_INDEX=1 PIP_FIND_LINKS=/tmp/concepttrace-wheels pip install -r requirements.txt
pip check
python seed.py
```

The online install attempt failed because the sandbox blocked its network proxy. Installation in an empty virtual environment passed using the same pinned wheels recovered from the local pip cache. `pip check` found no broken requirements. The fresh venv, install attempts, dependency check, and seed took 10.4 seconds together. The regenerated store contained 45 concepts, 50 problems, 15 misconceptions, 64 REQUIRES edges, 67 TESTS edges, and 15 TRIGGERS_MISTAKE edges. Reseeding and resetting reproduced all counts.

### 2. Localhost browser flow and restart — FAIL

```sh
python app.py
curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8000/api/health
python -m uvicorn app:app --uds /tmp/concepttrace-verify.sock
```

Uvicorn reached application startup. The sandbox denied both TCP and Unix-socket binds, and curl could not connect to port 8000. A Playwright launch using the installed Muse Chromium was blocked by its required domain policy. The available stock Chromium also exited at startup because the sandbox denied a socket operation. These failures prevented a real-browser and HTTP-server restart check.

```sh
node --check static/app.js
node /tmp/concepttrace-ui.cjs
python /tmp/concepttrace-asgi.py persist
node /tmp/concepttrace-ui.cjs reset
python /tmp/concepttrace-asgi.py reset
python /tmp/concepttrace-asgi.py baseline
```

**PASS on the local ASGI and DOM fallback.** The harnesses exercised the page, all API endpoints, and local assets. Selecting the seeded failures, diagnosing, changing evidence paths, viewing the exact queries and their metrics, and clicking Mastered and Reset all passed. Mastering Trig Composition turned four downstream concepts and one problem green. A new Python process reopened the file and saw the saved mastery, the resulting unlocks, and the correctly blocked items. The reset restored the seeded mastery state and exposed all 258 reset statements in the inspector. The API check also compared the ROI counts with an independent calculation from the graph edges and checked prerequisite ordering.

### 3. Shared multi-hop diagnosis — PASS

```sh
python /tmp/concepttrace-asgi.py baseline
python scripts/inspect_rl.py
```

Relate ranked Trig Composition first, explaining four of seven seeded Physics failures. It ranked Substitution Integration second, explaining three. With only the oscillator, standing-wave, and AC phase problems selected, Trig Composition explained all three. The leading evidence path was four edges from the standing-wave problem through Standing Waves, Wave Superposition, and Traveling-Wave Phase to Trig Composition. The harness checked every returned path against the stored edges, including the first TESTS edge.

### 4. Read-only inspection — PASS

```sh
sha256sum data/exam_graph.rl > /tmp/concepttrace-db-before.sha
python scripts/inspect_rl.py
sha256sum -c /tmp/concepttrace-db-before.sha
```

The script reported 110 nodes and 146 edges, broke them down by label and relationship type, and printed three sample Cypher results. The file checksum stayed the same.

### 5. Relate CLI installation and read-only MCP startup — FAIL

```sh
curl -fsSL --connect-timeout 5 https://relatedb.ai/install.sh -o /tmp/concepttrace-install.sh && bash /tmp/concepttrace-install.sh
relate --version
relate serve --mcp stdio --database data/exam_graph.rl --read-only </dev/null
```

The installer download failed with curl exit 7 because the sandbox could not connect to its proxy. No `relate` binary was available on the path, and the MCP startup command returned exit 127. The README reports the unverified CLI and MCP execution separately from the verified Python inspector. The command syntax follows the official documentation. [Relate CLI installation](https://relatedb.ai/docs/get-started/install/), [Relate MCP over stdio](https://relatedb.ai/docs/guides/serve/mcp/)

### 6. Offline assets and repository credential scan — PASS

```sh
node /tmp/concepttrace-ui.cjs
rg -n -i 'https?://|@import|src=|href=' static/index.html static/style.css static/app.js
grep -rIiEn --exclude-dir=.git --exclude-dir=.venv --exclude-dir=__pycache__ --exclude=cytoscape.min.js \
  '(key|token|secret)' README.md app.py seed.py store.py data scripts static/index.html static/style.css static/app.js requirements.txt .gitignore LICENSE
rg -l --pcre2 '(sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?i:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["\x27][^"\x27]+)' \
  --glob '!.git/**' --glob '!.venv/**' --glob '!BUILD_LOG.md' .
```

The DOM flow permitted only same-origin requests. The page used local CSS and scripts, an inline empty favicon, and the loopback API routes. The source had no remote fonts, imports, or CDN references at runtime. The broad grep found explanatory text and ordinary key lookups. The credential-pattern scan found no matches. Network inspection in a full browser was blocked as described in check 2.

### 7. English UI, README, and source text — PASS

```sh
rg -l --pcre2 '[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]' README.md BUILD_LOG.md LICENSE \
  app.py seed.py store.py data/seed_data.py scripts/inspect_rl.py static
```

The scan returned exit 1 with no matches. The UI copy, descriptions, documentation, and project comments were reviewed in English.

## Implementation decisions and verification limits

The app uses the stack specified in the brief. An immediate unlock counts when the candidate is the target's sole remaining unmastered prerequisite in Relate's transitive closure. Problems also count their directly tested concepts as requirements. The app selects five candidates by unlock count and sorts that selection in prerequisite order. The study view shows the active branches and available practice. **Full graph** shows all 110 nodes.

The sandbox prevented verification over a listening localhost socket and prevented installation of the standalone CLI. Fresh dependency installation used cached wheels, and app behavior was verified through the actual ASGI routes and a DOM harness. The shipped store was reset before the local commit.

## Independent verification update (December 6, 2026)

The two FAIL items above were limitations of the December 2 build sandbox, not of the app. On December 6, 2026 the finished app was verified independently (by the project coordinator, on an isolated copy of this repository, with the original store's checksum confirmed unchanged before and after):

- **Fresh online install: PASS.** A new virtual environment installed `requirements.txt` directly from PyPI (`relate-db==1.5.0`, `fastapi==0.165.0`, `uvicorn==0.55.0`); `pip check` reported no broken requirements.
- **Real localhost server: PASS.** Uvicorn served the app on 127.0.0.1:8000; `GET /` and all static assets returned 200, and `/api/health`, `/api/graph`, and `/api/roi` returned the expected data (110 nodes, 146 relationships).
- **Diagnosis: PASS.** For the seven seeded failed problems, Trig Composition ranked first (coverage 4) and Substitution Integration second (coverage 3), with the 4-edge evidence path for the standing-wave problem reproduced exactly.
- **Real browser flow: PASS.** In headless Chromium (Playwright, 1280×720) the graph canvas rendered, the counts line read "45 concepts · 50 problems · 15 misconceptions", diagnosis ran from the UI, and the Mastered toggle worked from the UI — with 0 console errors, 0 page errors, 0 HTTP 4xx/5xx responses, and 0 requests to anything other than 127.0.0.1.
- **Genuine restart persistence: PASS.** The server process was fully stopped (port confirmed free) and restarted; the mastered state set before the restart was loaded back from the `.rl` file. Reset restored the seeded state.
- **Read-only inspection: PASS.** `python scripts/inspect_rl.py` reproduced the node/relationship counts and sample query results above.

Still not executed: the standalone Relate CLI and MCP server (the CLI installer download remains unavailable in this environment). The README describes them as standard Relate tooling that can open the same file; the Python inspector is the verified inspection path.
