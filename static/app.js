"use strict";

const byId = (id) => document.getElementById(id);
const el = (tag, className, content) => {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content !== undefined) item.textContent = content;
  return item;
};
const entries = [];
const state = {
  nodes: new Map(),
  edges: [],
  failures: [],
  chosen: new Set(),
  ranking: [],
  diagnosed: false,
  activeCause: "",
  activePath: 0,
  selected: "",
  unlocked: new Set(),
  fullGraph: false,
  busy: false,
};

function showQuery() {
  const query = entries[Number(byId("query-history").value)];
  if (!query) return;
  const params = byId("query-params");
  params.hidden = !Object.keys(query.parameters).length;
  params.textContent = params.hidden ? "" : JSON.stringify(query.parameters, null, 2);
  byId("query-text").textContent = query.cypher;
  byId("query-text").scrollTop = 0;
  byId("query-metrics").textContent = `${query.ms.toFixed(3)} ms · ${query.rows} ${query.rows === 1 ? "row" : "rows"}`;
}

function recordQueries(label, queries) {
  const history = byId("query-history");
  const group = el("optgroup");
  group.label = label;
  queries.forEach((query, index) => {
    const option = el("option", "", `${label} · ${index + 1}/${queries.length}`);
    option.value = entries.length;
    entries.push(query);
    group.append(option);
  });
  history.append(group);
  history.value = String(entries.length - 1);
  showQuery();
}

async function api(path, label, body) {
  const options = body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  const response = await fetch(`/api/${path}`, options);
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(`${label} failed (HTTP ${response.status}).`);
  }
  const data = await response.json();
  if (data.queries?.length) recordQueries(label, data.queries);
  if (!response.ok) {
    throw new Error(typeof data.detail === "string" ? data.detail : `${label} failed (HTTP ${response.status}).`);
  }
  return data;
}

function announce(message, error = false) {
  const notice = byId("notice");
  notice.textContent = message;
  notice.hidden = !message;
  notice.classList.toggle("error", error);
}

function updateButtons() {
  byId("reset").disabled = state.busy;
  byId("diagnose").disabled = state.busy || !state.chosen.size;
  byId("selection-count").textContent = `${state.chosen.size} selected`;
  const toggle = byId("mastered");
  if (toggle) toggle.disabled = state.busy;
  for (const input of byId("failures").querySelectorAll("input")) {
    input.disabled = state.busy;
  }
}

async function run(action) {
  if (state.busy) return;
  state.busy = true;
  updateButtons();
  try {
    announce("");
    await action();
  } catch (error) {
    announce(error.message, true);
    renderDetail();
  } finally {
    state.busy = false;
    updateButtons();
  }
}

const graphStyles = [
  {
    selector: "node",
    style: {
      label: "data(label)", shape: "round-rectangle", width: 147, height: 45,
      "text-halign": "center", "text-valign": "center", "text-wrap": "wrap",
      "text-max-width": 131, "font-size": 12.5, "font-weight": 600,
      color: "#252e46", "background-color": "#edefef", "border-width": 1.5,
      "border-color": "#abb2c3", "overlay-opacity": 0,
    },
  },
  { selector: "node.Math", style: { "background-color": "#eee8ff", "border-color": "#9b82df" } },
  { selector: "node.Physics", style: { "background-color": "#e7f1ff", "border-color": "#77a0d8" } },
  { selector: "node.Problem", style: { shape: "cut-rectangle", "font-size": 11.5, "font-weight": 500 } },
  { selector: "node.Misconception", style: { "background-color": "#fff0cf", "border-color": "#c19a53", "font-size": 11.5 } },
  { selector: "node.locked", style: { "background-color": "#eef0f6" } },
  { selector: "node.unlocked", style: { "background-color": "#d7f4e6", "border-width": 2.5, "border-color": "#3a986d", color: "#165c3b" } },
  { selector: "node.Concept.Math.unlocked", style: { "border-color": "#9b82df" } },
  { selector: "node.Concept.Physics.unlocked", style: { "border-color": "#77a0d8" } },
  { selector: "node.failed", style: { "border-style": "dashed" } },
  {
    selector: "edge",
    style: {
      width: 1.35, "curve-style": "bezier", "target-arrow-shape": "triangle",
      "line-color": "#a4afc7", "target-arrow-color": "#a4afc7", "arrow-scale": .9,
    },
  },
  { selector: "edge.TESTS", style: { "line-style": "dashed" } },
  { selector: "edge.TRIGGERS_MISTAKE", style: { "line-style": "dotted", "line-color": "#b9a88d", "target-arrow-color": "#b9a88d" } },
  { selector: "node.focused", style: { "border-width": 3, "border-color": "#5b3bd6" } },
  { selector: "node.path", style: { "background-color": "#ffedf2", "border-width": 2, "border-color": "#dc6382", "z-index": 2 } },
  { selector: "edge.path", style: { width: 3, "line-color": "#d84a70", "target-arrow-color": "#d84a70", "z-index": 2 } },
  { selector: "node.cause", style: { "background-color": "#ffcedb", "border-width": 3.5, "border-color": "#c72853", color: "#7e1735", "z-index": 3 } },
  { selector: ".out-of-scope", style: { display: "none" } },
];

const cy = cytoscape({
  container: byId("graph"), style: graphStyles, layout: { name: "preset" },
  minZoom: .12, maxZoom: 2.2, autounselectify: true, autoungrabify: true,
});

const edgeId = ({ kind, source, target }) => `${kind}:${source}:${target}`;
const failed = (node) => node.kind === "Problem" && node.attempted && !node.correct;
const labelFor = (id) => state.nodes.get(id)?.name ?? state.nodes.get(id)?.title ?? id;
const quantity = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;

function studyScope() {
  const ids = new Set([
    ...state.failures.map((node) => node.id), ...state.unlocked,
    ...Array.from(state.nodes.values())
      .filter((node) => (node.kind === "Concept" && !node.mastered) ||
        (node.kind === "Problem" && !node.attempted && !node.locked))
      .map((node) => node.id),
  ]);
  const starting = new Set(ids);
  for (const edge of state.edges) {
    if (edge.kind !== "TRIGGERS_MISTAKE" && starting.has(edge.source)) ids.add(edge.target);
  }
  if (state.selected) ids.add(state.selected);
  for (const id of evidencePath()) ids.add(id);
  return ids;
}

function positionGraph(scope) {
  const outgoing = new Map();
  for (const edge of state.edges) {
    if (scope.has(edge.source) && scope.has(edge.target)) {
      if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
      outgoing.get(edge.source).push(edge.target);
    }
  }

  const depth = new Map();
  function layer(id) {
    if (!depth.has(id)) {
      const parents = outgoing.get(id) ?? [];
      depth.set(id, parents.length ? 1 + Math.max(...parents.map(layer)) : 0);
    }
    return depth.get(id);
  }

  const columns = new Map();
  for (const id of scope) {
    const rank = layer(id);
    if (!columns.has(rank)) columns.set(rank, []);
    columns.get(rank).push(id);
  }

  const positions = new Map();
  const rowGap = state.fullGraph ? 63 : 57;
  for (const [rank, ids] of [...columns.entries()].sort(([a], [b]) => a - b)) {
    const averageParentY = (id) => {
      const parents = outgoing.get(id) ?? [];
      return parents.length ? parents.reduce((sum, parent) => sum + positions.get(parent).y, 0) / parents.length : 0;
    };
    ids.sort((a, b) => averageParentY(a) - averageParentY(b) ||
      (state.nodes.get(a).subject ?? "").localeCompare(state.nodes.get(b).subject ?? "") ||
      labelFor(a).localeCompare(labelFor(b)));
    ids.forEach((id, index) => positions.set(id, { x: rank * 185, y: (index - (ids.length - 1) / 2) * rowGap }));
  }

  cy.batch(() => {
    cy.nodes().forEach((node) => {
      const position = positions.get(node.id());
      node.toggleClass("out-of-scope", !position);
      if (position) node.position(position);
    });
    cy.edges().forEach((edge) => {
      edge.toggleClass("out-of-scope", !scope.has(edge.source().id()) || !scope.has(edge.target().id()));
    });
  });
}

function drawGraph(refit) {
  const scope = state.fullGraph ? new Set(state.nodes.keys()) : studyScope();
  cy.batch(() => {
    for (const node of state.nodes.values()) {
      const unlocked = node.locked === false;
      const classes = [
        node.kind, node.subject, node.locked ? "locked" : "", unlocked ? "unlocked" : "", failed(node) ? "failed" : "",
      ].filter(Boolean).join(" ");
      const graphic = cy.getElementById(node.id);
      if (graphic.length) graphic.classes(classes);
      else cy.add({ group: "nodes", data: { id: node.id, label: labelFor(node.id) }, classes });
    }
    if (!cy.edges().length) {
      cy.add(state.edges.map((edge) => ({
        group: "edges",
        data: { id: edgeId(edge), source: edge.source, target: edge.target }, classes: edge.kind,
      })));
    }
  });
  positionGraph(scope);
  applyHighlights();
  if (refit) fitGraph();
}

function fitGraph() {
  const visible = cy.elements(":visible");
  if (visible.length) cy.fit(visible, 17);
}

function evidencePath() {
  const root = state.ranking.find((cause) => cause.id === state.activeCause);
  return root?.evidence[state.activePath]?.paths[0] ?? [];
}

function applyHighlights() {
  const path = evidencePath();
  const selected = cy.getElementById(state.selected);
  if (selected.hasClass("out-of-scope") || path.some((id) => cy.getElementById(id).hasClass("out-of-scope"))) {
    positionGraph(studyScope());
    fitGraph();
  }
  cy.batch(() => {
    cy.elements().removeClass("path cause focused");
    selected.addClass("focused");
    path.forEach((id, index) => {
      cy.getElementById(id).addClass("path");
      if (index) {
        const kind = index === 1 ? "TESTS" : "REQUIRES";
        cy.getElementById(edgeId({ kind, source: path[index - 1], target: id })).addClass("path");
      }
    });
    cy.getElementById(state.activeCause).addClass("cause");
  });
}

function renderFailures() {
  const list = byId("failures");
  list.replaceChildren();
  if (!state.failures.length) list.append(el("p", "muted", "There are no attempted, incorrect problems."));
  for (const problem of state.failures) {
    const label = el("label", "failure-item");
    const input = el("input");
    input.type = "checkbox";
    input.checked = state.chosen.has(problem.id);
    input.addEventListener("change", () => {
      if (input.checked) state.chosen.add(problem.id);
      else state.chosen.delete(problem.id);
      state.diagnosed = false;
      state.ranking = [];
      state.activeCause = "";
      renderDiagnosis();
      updateButtons();
    });
    label.append(input, el("span", "", problem.title));
    list.append(label);
  }
  updateButtons();
}

function renderDiagnosis() {
  const panel = byId("diagnosis");
  panel.replaceChildren();
  panel.hidden = !state.diagnosed;
  applyHighlights();
  if (!state.diagnosed) return;
  if (!state.ranking.length) {
    panel.append(el("p", "muted", "No unmastered prerequisites match these failures."));
    return;
  }
  panel.append(el("h3", "", "Ranked root causes"));
  const ranking = el("ol", "ranking");
  for (const cause of state.ranking) {
    const row = el("li");
    const button = el("button");
    button.type = "button";
    button.dataset.cause = cause.id;
    button.setAttribute("aria-pressed", String(state.activeCause === cause.id));
    button.append(el("span", "", cause.name), el("span", "row-metric", `${cause.coverage} / ${state.chosen.size} failures`));
    button.addEventListener("click", () => {
      state.activeCause = cause.id;
      state.activePath = 0;
      selectConcept(cause.id);
      renderDiagnosis();
      panel.querySelector('[aria-pressed="true"]')?.focus();
    });
    row.append(button);
    ranking.append(row);
  }
  panel.append(ranking);

  const current = state.ranking.find((cause) => cause.id === state.activeCause);
  const evidence = current.evidence[state.activePath];
  const path = evidence.paths[0];
  const box = el("div", "evidence");
  const heading = el("h3", "", "Evidence path");
  const selector = el("select");
  selector.id = "evidence-picker";
  selector.setAttribute("aria-label", "Failed problem for the evidence path");
  current.evidence.forEach((item, index) => {
    const option = el("option", "", item.problem_title);
    option.value = index;
    selector.append(option);
  });
  selector.value = state.activePath;
  selector.addEventListener("change", () => {
    state.activePath = Number(selector.value);
    renderDiagnosis();
    byId("evidence-picker").focus();
  });

  const steps = el("ol", "evidence-path");
  for (const id of path) {
    const step = el("li");
    step.append(el("span", "", labelFor(id)));
    steps.append(step);
  }
  const hops = path.length - 1;
  box.append(heading, el("p", "muted", `${quantity(hops, "hop")} from wrong answer to prerequisite`), selector, steps);
  panel.append(box);
}

function renderPlan(plan) {
  const list = byId("plan");
  list.replaceChildren();
  if (!plan.length) {
    list.append(el("li", "muted", "Every concept is mastered."));
    return;
  }
  plan.forEach((candidate, index) => {
    const row = el("li");
    const button = el("button");
    button.type = "button";
    const lead = el("span", "plan-start");
    const name = el("span");
    name.append(el("strong", "", candidate.name), el("small", "", candidate.missing_prerequisites.length ? "Prerequisites remaining" : "Ready to study"));
    lead.append(el("span", "plan-index", index + 1), name);
    button.append(lead, el("span", "row-metric unlock-total",
      `${quantity(candidate.unlocks_concepts, "concept")} · ${quantity(candidate.unlocks_problems, "problem")}`));
    button.addEventListener("click", () => selectConcept(candidate.id, true));
    row.append(button);
    list.append(row);
  });
}

function renderPicker() {
  const picker = byId("concept-picker");
  const options = [...state.nodes.values()].filter((node) => node.kind === "Concept");
  options.sort((a, b) => a.name.localeCompare(b.name));
  const first = el("option", "", "Choose a concept");
  first.value = "";
  picker.replaceChildren(first);
  for (const node of options) {
    const option = el("option", "", `${node.name} · ${node.subject}`);
    option.value = node.id;
    picker.append(option);
  }
}

function selectConcept(id, scroll = false) {
  state.selected = id;
  renderDetail();
  applyHighlights();
  if (scroll) {
    byId("detail-title").scrollIntoView({ block: "center" });
    byId("concept-picker").focus({ preventScroll: true });
  }
}

function renderDetail() {
  const detail = byId("detail");
  const node = state.nodes.get(state.selected);
  byId("concept-picker").value = node?.id ?? "";
  detail.replaceChildren();
  if (!node) {
    detail.append(el("p", "muted", "Select a concept in the graph or study plan to update mastery."));
    return;
  }
  const fields = [node.subject, node.topic, node.mastered ? "Mastered" : node.locked ? "Locked" : "Ready to study"];
  const label = el("label", "mastery-toggle");
  const toggle = el("input");
  toggle.id = "mastered";
  toggle.type = "checkbox";
  toggle.checked = node.mastered;
  toggle.disabled = state.busy;
  toggle.addEventListener("change", () => {
    const mastered = toggle.checked;
    run(async () => {
      await api(`concepts/${encodeURIComponent(node.id)}/mastered`, "Save mastery", { mastered });
      const { concepts, problems } = await loadWorkspace();
      if (state.diagnosed) await diagnose();
      const conceptMessage = quantity(concepts, "downstream concept");
      const problemMessage = quantity(problems, "problem");
      announce(mastered
        ? `${node.name} marked mastered. Unlocked ${conceptMessage} and ${problemMessage}.`
        : `${node.name} marked unmastered. Unlock counts updated.`);
    });
  });
  label.append(toggle, el("span", "", "Mastered"));
  detail.append(el("p", "detail-meta", fields.join(" · ")), el("h3", "", node.name),
    el("p", "muted detail-description", node.description), label);
}

async function loadWorkspace(reset = false) {
  const data = await api("graph", "Read graph");
  const plan = await api("roi", "Calculate study plan");
  const previous = state.nodes;
  state.nodes = new Map(data.nodes.map((node) => [node.id, node]));
  state.edges = data.edges;
  state.failures = data.nodes.filter(failed);
  const newSession = reset || !previous.size;
  let concepts = 0;
  let problems = 0;
  if (newSession) {
    state.chosen = new Set(state.failures.map((node) => node.id));
    state.unlocked.clear();
  } else {
    for (const node of data.nodes) {
      if (node.locked) state.unlocked.delete(node.id);
      if (previous.get(node.id)?.locked === true && node.locked === false) {
        state.unlocked.add(node.id);
        if (node.kind === "Problem") problems++;
        if (node.kind === "Concept" && !node.mastered) concepts++;
      }
    }
  }
  const nodeCount = (kind) => data.nodes.filter((node) => node.kind === kind).length;
  byId("graph-counts").textContent = `${nodeCount("Concept")} concepts · ${nodeCount("Problem")} problems · ${nodeCount("Misconception")} misconceptions`;
  drawGraph(newSession || concepts + problems > 0);
  renderFailures();
  renderPlan(plan.plan);
  renderPicker();
  renderDetail();
  return { concepts, problems };
}

async function diagnose() {
  const data = await api("diagnose", "Diagnose failures", { problem_ids: [...state.chosen] });
  state.ranking = data.ranking;
  state.diagnosed = true;
  state.activeCause = state.ranking[0]?.id ?? "";
  state.activePath = 0;
  renderDiagnosis();
}

byId("query-history").addEventListener("change", showQuery);
byId("graph-fit").addEventListener("click", fitGraph);
byId("graph-scope").addEventListener("click", (event) => {
  state.fullGraph = !state.fullGraph;
  event.currentTarget.setAttribute("aria-pressed", String(state.fullGraph));
  event.currentTarget.textContent = state.fullGraph ? "Study view" : "Full graph";
  drawGraph(true);
});
byId("concept-picker").addEventListener("change", (event) => selectConcept(event.currentTarget.value));
cy.on("tap", "node.Concept", (event) => selectConcept(event.target.id(), true));
byId("diagnose").addEventListener("click", () => run(diagnose));
byId("reset").addEventListener("click", () => run(async () => {
  if (!window.confirm("Reset demo data and discard mastery changes?")) return;
  await api("reset", "Reset demo data", {});
  state.selected = "";
  state.activeCause = "";
  state.ranking = [];
  state.diagnosed = false;
  await loadWorkspace(true);
  renderDiagnosis();
  announce("Demo data restored.");
}));
run(() => loadWorkspace());
