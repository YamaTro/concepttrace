"""Relate file location and per-statement instrumentation."""

from contextlib import closing, contextmanager
from pathlib import Path
from time import perf_counter

import relate

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "data" / "exam_graph.rl"
DATABASE_NAME = DATABASE.relative_to(ROOT).as_posix()

NODE_COUNTS = """MATCH (n)
RETURN labels(n)[0] AS label, count(n) AS count
ORDER BY label"""

EDGE_COUNTS = """MATCH ()-[r]->()
RETURN type(r) AS relationship, count(r) AS count
ORDER BY relationship"""


class Queries:
    def __init__(self, connection):
        self.connection = connection
        self.trace = []

    def run(self, cypher, parameters=None):
        start = perf_counter()
        with closing(self.connection.cursor()) as cursor:
            rows = [dict(row) for row in cursor.execute(cypher, parameters).fetchall()]
        self.trace.append({
            "cypher": cypher,
            "parameters": parameters or {},
            "ms": round((perf_counter() - start) * 1000, 3),
            "rows": len(rows),
        })
        return rows

    def metadata(self):
        return {
            "cypher": "\n\n".join(entry["cypher"] for entry in self.trace),
            "ms": round(sum(entry["ms"] for entry in self.trace), 3),
            "rows": sum(entry["rows"] for entry in self.trace),
            "queries": self.trace,
        }


@contextmanager
def connect(path=DATABASE, *, read_only=True):
    with closing(relate.connect(str(path), read_only=read_only)) as connection:
        yield connection


def counts(queries):
    nodes = {row["label"]: row["count"] for row in queries.run(NODE_COUNTS)}
    edges = {row["relationship"]: row["count"] for row in queries.run(EDGE_COUNTS)}
    return {"nodes": nodes, "edges": edges, "node_count": sum(nodes.values()), "edge_count": sum(edges.values())}


def print_counts(summary):
    for title, group, total in (("Nodes", "nodes", "node_count"), ("Relationships", "edges", "edge_count")):
        print(f"{title} ({summary[total]})")
        for name, count in summary[group].items():
            print(f"  {name}: {count}")
