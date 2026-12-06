# ConceptTrace

ConceptTrace turns a student's Math × Physics knowledge into a portable Relate graph. Select wrong answers, trace them to shared prerequisite gaps, and see which concept would open the most study material if you mastered it. Changes live in one local file, `data/exam_graph.rl`.

![ConceptTrace diagnosis: seven failed Physics problems converge on Trig Composition, with the 4-hop evidence path highlighted and the executed Cypher shown in the Live Cypher Inspector](docs/diagnosis.png)

*Diagnosis in the running app: **Trig Composition** explains 4 of 7 failed Physics problems; the red path is the 4-hop evidence chain, and the inspector shows the actual Cypher Relate executed (3.226 ms, 8 rows).*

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
3. **Live Cypher Inspector.** Use the inspector's query menu to review the exact statements Relate ran, their bound parameters, elapsed milliseconds, and returned row counts. Every statement from each graph load, diagnosis, ROI calculation, mastery write, and demo reset appears in the menu.

One four-hop evidence path in the demo is:

**Locate the nodes of a standing wave** → Standing Waves → Wave Superposition → Traveling-Wave Phase → **Trig Composition**

The first edge is `TESTS`. The next three are `REQUIRES`. Diagnosis follows up to five prerequisite edges beyond the tested concept, then ranks unmastered prerequisites by the number of distinct selected problems that reach them.

## Why a graph

Prerequisites form a directed acyclic graph with multiple parents and shared ancestors. A path through waves and a path through circuits can both reach the same angle-sum identities. An integral can matter to both an energy problem and a force pulse. Preserving the edges makes these shared bottlenecks inspectable and lets the app explain a ranking with an actual path.

In SQLite, the same model would need an edge table and recursive common table expressions to recover paths, deduplicate converging routes, and compute blockers. A JSON representation would need traversal, deduplication, and persistence code in the app. Relate expresses variable-length traversal and aggregation in Cypher and keeps the graph in one embedded, portable file that any Relate tool can address by the same path.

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

## Graph schema and core queries

```text
(:Problem)-[:TESTS]->(:Concept)-[:REQUIRES]->(:Concept)
(:Misconception)-[:TRIGGERS_MISTAKE]->(:Concept)
```

Diagnosis is one variable-length Cypher traversal. It walks from each failed problem through the concept it tests and up to five prerequisite edges, then ranks unmastered prerequisites by how many distinct failed problems reach them:

```cypher
MATCH path = (p:Problem)-[:TESTS]->(:Concept)-[:REQUIRES*1..5]->(prereq:Concept)
WHERE p.id IN $problem_ids AND p.attempted = true AND p.correct = false
  AND prereq.mastered = false
WITH prereq, p, collect([node IN nodes(path) | node.id]) AS paths
RETURN prereq.id AS id, prereq.name AS name, prereq.subject AS subject,
       count(p) AS coverage,
       collect({problem_id: p.id, problem_title: p.title, paths: paths}) AS evidence
ORDER BY coverage DESC, name
```

The study plan is built from the full prerequisite closure — every concept a target depends on, directly or transitively:

```cypher
MATCH (dependent:Concept)-[:REQUIRES*1..]->(required:Concept)
RETURN DISTINCT dependent.id AS concept, required.id AS required
ORDER BY concept, required
```

A concept counts toward a candidate's unlock total when that candidate is the only unmastered prerequisite left in its closure (the app combines this closure query with the matching problem query). Both queries run against the same `.rl` file the browser app uses, in milliseconds.

## Inspect or connect the file

The Python inspector opens the shipped file read-only and prints label and relationship counts and three sample Cypher results:

```sh
python scripts/inspect_rl.py
```

Sample output against the shipped file:

```text
data/exam_graph.rl
Nodes (110)
  Concept: 45
  Misconception: 15
  Problem: 50
Relationships (146)
  REQUIRES: 64
  TESTS: 67
  TRIGGERS_MISTAKE: 15

Sample 2
MATCH path = (:Problem {id: 'p02'})-[:TESTS]->(:Concept)-[:REQUIRES*1..5]->(:Concept {id: 'trig-composition'})
RETURN [node IN nodes(path) | coalesce(node.title, node.name)] AS evidence
  {'evidence': ['Locate the nodes of a standing wave', 'Standing Waves', 'Wave Superposition', 'Traveling-Wave Phase', 'Trig Composition']}
```

The store is a standard Relate file, so the official [Relate CLI and MCP tools](https://relatedb.ai/docs/) can also open it — see the official documentation for the current commands. The Python inspector above is the verified inspection path for this repository; CLI and MCP execution were not part of the verified checks (the build environment could not download the CLI installer). See [BUILD_LOG.md](BUILD_LOG.md) for what was and was not verified.

## License and AI use

ConceptTrace is MIT-licensed. The vendored [Cytoscape.js 3.33.1 distribution](https://github.com/cdnjs/cdnjs/blob/master/ajax/libs/cytoscape/3.33.1/cytoscape.min.js) carries its upstream MIT notice. The app requires no API key and has no paid dependencies.

This project was built with AI assistance, disclosed here in full. An AI consultant (Gemini) helped select the project concept and audit the verification plan. Codex (OpenAI) wrote the initial implementation from a written specification. Muse (Meta) coordinated the project and independently verified the finished app — fresh-install, real-server, and real-browser tests against the real Relate engine, recorded in [BUILD_LOG.md](BUILD_LOG.md). The demo video's narration was generated with an AI text-to-speech voice. The design decisions, verification, and final submission are the author's.
