"""ConceptTrace's local HTTP application and Relate queries."""

from importlib.metadata import version
from threading import Lock

import uvicorn
from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StrictBool

from seed import rebuild
from store import DATABASE_NAME, ROOT, Queries, connect, counts

STATIC = ROOT / "static"
app = FastAPI(title="ConceptTrace", docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory=STATIC), name="static")

# A single .rl file can be opened for inspection between writes.
store_lock = Lock()

GRAPH_NODES = """MATCH (n)
RETURN labels(n)[0] AS kind, properties(n) AS details
ORDER BY kind, n.id"""

GRAPH_EDGES = """MATCH (source)-[r]->(target)
RETURN source.id AS source, target.id AS target, type(r) AS kind
ORDER BY kind, source, target"""

PREREQUISITES = """MATCH (dependent:Concept)-[:REQUIRES*1..]->(required:Concept)
RETURN DISTINCT dependent.id AS concept, required.id AS required
ORDER BY concept, required"""

SELECTED_FAILURES = """MATCH (p:Problem)
WHERE p.id IN $problem_ids AND p.attempted = true AND p.correct = false
RETURN p.id AS id
ORDER BY id"""

DIAGNOSE = """MATCH path = (p:Problem)-[:TESTS]->(:Concept)-[:REQUIRES*1..5]->(prereq:Concept)
WHERE p.id IN $problem_ids AND p.attempted = true AND p.correct = false
  AND prereq.mastered = false
WITH prereq, p, collect([node IN nodes(path) | node.id]) AS paths
RETURN prereq.id AS id, prereq.name AS name, prereq.subject AS subject,
       count(p) AS coverage,
       collect({problem_id: p.id, problem_title: p.title, paths: paths}) AS evidence
ORDER BY coverage DESC, name"""

UNMASTERED = """MATCH (c:Concept)
WHERE c.mastered = false
RETURN c.id AS id, c.name AS name, c.subject AS subject, c.topic AS topic
ORDER BY name, id"""

ROI_CONCEPTS = """MATCH (dependent:Concept)-[:REQUIRES*1..]->(required:Concept)
WHERE dependent.mastered = false AND required.mastered = false
WITH dependent, collect(DISTINCT required.id) AS missing
WHERE size(missing) = 1
UNWIND missing AS id
RETURN id, count(dependent) AS total
ORDER BY id"""

ROI_PROBLEMS = """MATCH (p:Problem)-[:TESTS]->(:Concept)-[:REQUIRES*0..]->(required:Concept)
WHERE required.mastered = false
WITH p, collect(DISTINCT required.id) AS missing
WHERE size(missing) = 1
UNWIND missing AS id
RETURN id, count(p) AS total
ORDER BY id"""

SET_MASTERY = """MATCH (c:Concept {id: $id})
SET c.mastered = $mastered
RETURN c.id AS id, c.mastered AS mastered"""


class DiagnosisRequest(BaseModel):
    problem_ids: list[str] = Field(min_length=1, max_length=50)


class MasteryRequest(BaseModel):
    mastered: StrictBool


def prerequisite_sets(queries):
    required = {}
    for row in queries.run(PREREQUISITES):
        required.setdefault(row["concept"], set()).add(row["required"])
    return required


@app.get("/")
def home():
    return FileResponse(STATIC / "index.html")


@app.get("/api/graph")
def graph():
    with store_lock, connect() as connection:
        queries = Queries(connection)
        nodes = [{"kind": row["kind"], **row["details"]} for row in queries.run(GRAPH_NODES)]
        edges = queries.run(GRAPH_EDGES)
        required = prerequisite_sets(queries)

    unmastered = {n["id"] for n in nodes if n["kind"] == "Concept" and not n["mastered"]}
    tests = {}
    for edge in edges:
        if edge["kind"] == "TESTS":
            tests.setdefault(edge["source"], set()).add(edge["target"])
    for node in nodes:
        id_ = node["id"]
        if node["kind"] == "Concept":
            missing = required.get(id_, set()) & unmastered
            node["locked"] = bool(missing) and not node["mastered"]
        elif node["kind"] == "Problem":
            tested = tests.get(id_, set())
            required_for_problem = tested.union(*(required.get(target, set()) for target in tested))
            node["locked"] = bool(required_for_problem & unmastered)

    return {"nodes": nodes, "edges": edges, **queries.metadata()}


@app.post("/api/diagnose")
def diagnose(request: DiagnosisRequest):
    selected = sorted(set(request.problem_ids))
    parameters = {"problem_ids": selected}
    with store_lock, connect() as connection:
        queries = Queries(connection)
        valid = {row["id"] for row in queries.run(SELECTED_FAILURES, parameters)}
        if valid != set(selected):
            return JSONResponse(
                {"detail": "Choose attempted, incorrect problems from the graph.", **queries.metadata()},
                status_code=422,
            )
        ranking = queries.run(DIAGNOSE, parameters)

    for cause in ranking:
        for item in cause["evidence"]:
            item["paths"] = sorted(item["paths"], key=lambda path: (len(path), path))
        # Show a representative path per problem. Lead with the deepest of those shortest paths.
        cause["evidence"].sort(key=lambda item: (-len(item["paths"][0]), item["problem_id"]))
    return {"ranking": ranking, "problem_ids": selected, **queries.metadata()}


@app.get("/api/roi")
def roi():
    with store_lock, connect() as connection:
        queries = Queries(connection)
        candidates = queries.run(UNMASTERED)
        concept_totals = {row["id"]: row["total"] for row in queries.run(ROI_CONCEPTS)}
        problem_totals = {row["id"]: row["total"] for row in queries.run(ROI_PROBLEMS)}
        required = prerequisite_sets(queries)

    unmastered = {candidate["id"] for candidate in candidates}
    for candidate in candidates:
        id_ = candidate["id"]
        candidate["unlocks_concepts"] = concept_totals.get(id_, 0)
        candidate["unlocks_problems"] = problem_totals.get(id_, 0)
        candidate["unlocks_total"] = candidate["unlocks_concepts"] + candidate["unlocks_problems"]
        candidate["missing_prerequisites"] = sorted(required.get(id_, set()) & unmastered)

    ranked = sorted(candidates, key=lambda item: (
        -item["unlocks_total"], -item["unlocks_problems"],
        len(required.get(item["id"], set())), item["name"], item["id"],
    ))[:5]
    # Every dependent has strictly more transitive prerequisites than any of its ancestors in a DAG.
    plan = sorted(ranked, key=lambda item: len(required.get(item["id"], set())))
    return {"plan": plan, **queries.metadata()}


@app.post("/api/concepts/{concept_id}/mastered")
def mastery(concept_id: str, request: MasteryRequest):
    with store_lock, connect(read_only=False) as connection:
        connection.autocommit = False
        queries = Queries(connection)
        result = queries.run(SET_MASTERY, {"id": concept_id, "mastered": request.mastered})
        if not result:
            return JSONResponse({"detail": "Concept not found.", **queries.metadata()}, status_code=404)
        connection.commit()
    return {"concept": result[0], **queries.metadata()}


@app.post("/api/reset")
def reset():
    with store_lock:
        summary, trace = rebuild()
    return {**summary, **trace}


@app.get("/api/health")
def health():
    with store_lock, connect() as connection:
        queries = Queries(connection)
        summary = counts(queries)
    return {"database": DATABASE_NAME, "relate_db_version": version("relate-db"), **summary, **queries.metadata()}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
