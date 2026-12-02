"""Rebuild the demo store and print its verified graph counts."""

from pathlib import Path
from tempfile import TemporaryDirectory

from data.seed_data import CONCEPTS, MISCONCEPTIONS, PROBLEMS
from store import DATABASE, Queries, connect, counts, print_counts

CREATE_CONCEPT = """CREATE (:Concept {
  id: $id, name: $name, subject: $subject, topic: $topic,
  mastered: $mastered, description: $description
})"""

CREATE_PROBLEM = """CREATE (:Problem {
  id: $id, title: $title, subject: $subject, difficulty: $difficulty,
  attempted: $attempted, correct: $correct
})"""

CREATE_MISCONCEPTION = """CREATE (:Misconception {id: $id, name: $name, description: $description})"""

CREATE_REQUIRES = """MATCH (c:Concept {id: $source}), (p:Concept {id: $target})
CREATE (c)-[:REQUIRES]->(p)"""

CREATE_TESTS = """MATCH (p:Problem {id: $source}), (c:Concept {id: $target})
CREATE (p)-[:TESTS]->(c)"""

CREATE_MISTAKE = """MATCH (m:Misconception {id: $source}), (c:Concept {id: $target})
CREATE (m)-[:TRIGGERS_MISTAKE]->(c)"""


def rebuild(path=DATABASE):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="seed-", dir=path.parent) as directory:
        new_path = Path(directory) / path.name
        with connect(new_path, read_only=False) as connection:
            connection.autocommit = False
            queries = Queries(connection)
            for id_, name, subject, topic, mastered, description, _ in CONCEPTS:
                queries.run(CREATE_CONCEPT, dict(id=id_, name=name, subject=subject, topic=topic,
                                                 mastered=mastered, description=description))
            for id_, title, subject, difficulty, result, _ in PROBLEMS:
                queries.run(CREATE_PROBLEM, dict(id=id_, title=title, subject=subject, difficulty=difficulty,
                                                 attempted=result is not None, correct=result is True))
            for id_, name, description, _ in MISCONCEPTIONS:
                queries.run(CREATE_MISCONCEPTION, dict(id=id_, name=name, description=description))
            for statement, entries in ((CREATE_REQUIRES, CONCEPTS), (CREATE_TESTS, PROBLEMS)):
                for id_, *_, targets in entries:
                    for target in targets:
                        queries.run(statement, {"source": id_, "target": target})
            for id_, _, _, target in MISCONCEPTIONS:
                queries.run(CREATE_MISTAKE, {"source": id_, "target": target})
            connection.commit()
            summary = counts(queries)
        new_path.replace(path)
    return summary, queries.metadata()


if __name__ == "__main__":
    summary, _ = rebuild()
    print_counts(summary)
