"""Inspect the shipped graph through a read-only Relate connection."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from store import DATABASE_NAME, Queries, connect, counts, print_counts

SAMPLES = [
    """MATCH (p:Problem)
WHERE p.attempted = true AND p.correct = false
RETURN p.id AS id, p.title AS failed_problem ORDER BY id LIMIT 3""",
    """MATCH path = (:Problem {id: 'p02'})-[:TESTS]->(:Concept)-[:REQUIRES*1..5]->(:Concept {id: 'trig-composition'})
RETURN [node IN nodes(path) | coalesce(node.title, node.name)] AS evidence""",
    """MATCH (m:Misconception)-[:TRIGGERS_MISTAKE]->(c:Concept)
RETURN m.name AS misconception, c.name AS concept ORDER BY m.id LIMIT 3""",
]


def main():
    print(DATABASE_NAME)
    with connect(read_only=True) as connection:
        queries = Queries(connection)
        print_counts(counts(queries))
        for index, statement in enumerate(SAMPLES, 1):
            print(f"\nSample {index}\n{statement}")
            for row in queries.run(statement):
                print(" ", row)


if __name__ == "__main__":
    main()
