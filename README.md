# ConceptTrace

ConceptTrace turns a student's Math × Physics knowledge into a portable Relate graph. Select wrong answers, trace them to shared prerequisite gaps, and see which concept would open the most study material if you mastered it. Changes live in one local file, `data/exam_graph.rl`.

## Quick start

From this directory with Python 3.11 or later:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open [ConceptTrace on localhost](http://127.0.0.1:8000). The repository includes the seeded graph. FastAPI serves the page on your own machine, and Relate runs inside the Python process. Once the Python dependencies are installed, the app runs with internet access disabled. The browser loads the vendored Cytoscape.js file locally.

Use **Reset Demo Data** in the header to restore the demo student. You can also stop the app and run `python seed.py`. Either method replaces the store and discards mastery changes.

## Try the demo

1. **Root-cause diagnosis.** Leave all seven Physics failures selected and press **Diagnose selected problems**. The spring's initial phase, standing-wave nodes, AC phase, and a moving wave crest converge on **Trig Composition**. Nonlinear spring work, a shaped force pulse, and voltage across a nonuniform field converge on **Substitution Integration**. Select a ranked cause or use the evidence dropdown to see another path. The graph highlights the active path in red.
2. **Highest-ROI study path and live unlock.** Click **Trig Composition** in the study plan and check **Mastered**. Four downstream concepts and one problem turn green immediately. The plan recalculates and the diagnosis refreshes if you already ran it. Reload the page or restart the app and select Trig Composition again to see its saved mastery state.
3. **Live Cypher Inspector and MCP bridge.** Use the inspector's query menu to review the exact statements Relate ran, their bound parameters, elapsed milliseconds, and returned row counts. Every statement from each graph load, diagnosis, ROI calculation, mastery write, and demo reset appears in the menu. The footer shows the CLI and MCP commands for the same file.

One four-hop evidence path in the demo is:

**Locate the nodes of a standing wave** → Standing Waves → Wave Superposition → Traveling-Wave Phase → **Trig Composition**

The first edge is `TESTS`. The next three are `REQUIRES`. Diagnosis follows up to five prerequisite edges beyond the tested concept, then ranks unmastered prerequisites by the number of distinct selected problems that reach them.

## Why a graph

Prerequisites form a directed acyclic graph with multiple parents and shared ancestors. A path through waves and a path through circuits can both reach the same angle-sum identities. An integral can matter to both an energy problem and a force pulse. Preserving the edges makes these shared bottlenecks inspectable and lets the app explain a ranking with an actual path.

In SQLite, the same model would need an edge table and recursive common table expressions to recover paths, deduplicate converging routes, and compute blockers. A JSON representation would need traversal, deduplication, and persistence code in the app. Relate expresses variable-length traversal and aggregation in Cypher and keeps the graph in an embedded, portable file that the browser app, CLI, and read-only MCP bridge can address by the same path.

The study plan counts **immediate** unlocks. Relate finds every unmastered prerequisite in each target's transitive closure. A target contributes to a candidate's unlock count when that candidate is its only remaining blocker. A problem also requires mastery of the concepts it directly tests. The top five candidates are chosen by total immediate unlocks, with problems as the first tiebreaker, then displayed with prerequisites before dependents. If someone manually marks an advanced concept mastered, any still-unmastered ancestors continue to block dependent material.

## What's in the demo file

| Nodes | Count | Relationships | Count |
| --- | ---: | --- | ---: |
| Math concepts | 25 | REQUIRES | 64 |
| Physics concepts | 20 | TESTS | 67 |
| Problems | 50 | TRIGGERS_MISTAKE | 15 |
| Misconceptions | 15 | | |
| **Total** | **110** | **Total** | **146** |

`REQUIRES` points from a concept to a prerequisite, including from Physics into Math. `TESTS` points from a problem to each concept it tests. `TRIGGERS_MISTAKE` points from a misconception to the concept where that error arises. The demo contains fictional study progress and no personal data.

## Inspect or connect the file

The Python inspector opens the shipped file read-only and prints label and relationship counts and three sample Cypher results:

```sh
python scripts/inspect_rl.py
```

With the separate [Relate CLI](https://relatedb.ai/docs/get-started/install/), query the database or start a read-only MCP server over stdio:

```sh
relate --database data/exam_graph.rl --read-only "MATCH (n) RETURN labels(n)[0] AS label, count(n) AS count"
relate serve --mcp stdio --database data/exam_graph.rl --read-only
```

The app opens the file only for each request. Stop the app before keeping an MCP session open so both tools have exclusive access when needed. Run the commands from the project root so the relative path resolves to the seeded store.

The Python inspector was verified against the shipped file. The build environment blocked the CLI installer download from `https://relatedb.ai/install.sh`, so CLI execution and MCP startup remain unverified. See [BUILD_LOG.md](BUILD_LOG.md) for the checks.

## License and AI use

ConceptTrace is MIT-licensed. The vendored [Cytoscape.js 3.33.1 distribution](https://github.com/cdnjs/cdnjs/blob/master/ajax/libs/cytoscape/3.33.1/cytoscape.min.js) carries its upstream MIT notice. The app requires no API key and has no paid dependencies.

The project used Codex CLI for implementation and the Neon consultation NEON-20261202-RELATE-IDEA-01 for idea selection. The app code and graph data were exercised with the real Relate engine. [BUILD_LOG.md](BUILD_LOG.md) records which checks ran and where the environment limited verification.
