#!/usr/bin/env python3
"""Build the Daily Book Concept Network.

    python build_network.py            validate, analyse, write everything to ./output
    python build_network.py --check    validate library.json only
    python build_network.py --out DIR  write somewhere else
    python build_network.py --public   leave out every link to private documents

library.json is the only file to edit when a new book is added.
Needs Python 3.9+ and nothing else. Author: Elies Bazine
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict, deque
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
RELATIONS = ("reinforces", "operationalizes", "contrasts")
Adjacency = dict[str, list[str]]


# ---------------------------------------------------------------- load + check

def validate(lib: dict) -> tuple[list[str], list[str]]:
    """Return (errors, warnings). Errors stop the build."""
    errors: list[str] = []
    warnings: list[str] = []
    cats = {c["id"] for c in lib["categories"]}

    def unique(kind: str, items: list[dict], field: str) -> None:
        for value, n in Counter(i.get(field) for i in items).items():
            if value and n > 1:
                errors.append(f"{kind}: {field} '{value}' is used {n} times")

    def required(kind: str, item: dict, fields: tuple[str, ...]) -> bool:
        missing = [f for f in fields if item.get(f) in (None, "")]
        if missing:
            errors.append(f"{kind} '{item.get('id', '?')}': missing {', '.join(missing)}")
        return not missing

    unique("book", lib["books"], "id")
    unique("book", lib["books"], "doc_id")
    unique("concept", lib["concepts"], "id")

    for b in lib["books"]:
        if not required("book", b, ("id", "title", "author", "category", "date", "thesis")):
            continue
        if b["category"] not in cats:
            errors.append(f"book '{b['id']}': unknown category {b['category']}")
        try:
            date.fromisoformat(b["date"])
        except ValueError:
            errors.append(f"book '{b['id']}': date '{b['date']}' is not YYYY-MM-DD")

    book_ids = {b["id"] for b in lib["books"]}
    for c in lib["concepts"]:
        if required("concept", c, ("id", "label", "book", "definition", "application")) and c["book"] not in book_ids:
            errors.append(f"concept '{c['id']}': unknown book '{c['book']}'")

    concept_ids = {c["id"] for c in lib["concepts"]}
    seen: set[frozenset] = set()
    for e in lib["links"]:
        name = f"link {e.get('source')} -> {e.get('target')}"
        for end in ("source", "target"):
            if e.get(end) not in concept_ids:
                errors.append(f"{name}: unknown {end}")
        if e.get("source") == e.get("target"):
            errors.append(f"{name}: links an idea to itself")
        if e.get("relation") not in RELATIONS:
            errors.append(f"{name}: relation must be one of {', '.join(RELATIONS)}")
        if not isinstance(e.get("weight"), (int, float)) or not 0 < e["weight"] <= 1:
            errors.append(f"{name}: weight must be above 0 and at most 1")
        if not e.get("rationale"):
            errors.append(f"{name}: missing rationale")
        pair = frozenset((e.get("source"), e.get("target")))
        if pair in seen:
            warnings.append(f"{name}: this pair is already linked, second entry ignored")
        seen.add(pair)

    linked = {x for e in lib["links"] for x in (e.get("source"), e.get("target"))}
    for c in lib["concepts"]:
        if c["id"] not in linked:
            warnings.append(f"concept '{c['id']}' is linked only to its own book")
    return errors, warnings


def make_graph(lib: dict) -> tuple[list[dict], list[dict]]:
    """Turn the library into flat node and link lists."""
    cats = {c["id"]: c for c in lib["categories"]}
    books = {b["id"]: b for b in lib["books"]}

    def shared(b: dict) -> dict:
        c = cats[b["category"]]
        return {
            "author": b["author"], "date": b["date"], "category_id": c["id"], "category_name": c["name"], "category_short": c["short"],
            "color": c["color"],
            "summary_url": f"https://docs.google.com/document/d/{b['doc_id']}/edit" if b.get("doc_id") else "",
        }

    nodes = [{"id": b["id"], "label": b["title"], "type": "book", **shared(b),
              "concept_url": f"#node={b['id']}", "description": b["thesis"],
              "operational_application": ""} for b in lib["books"]]
    links = []
    for c in lib["concepts"]:
        b = books[c["book"]]
        nodes.append({"id": c["id"], "label": c["label"], "type": "concept",
                      "book_id": b["id"], "book_title": b["title"], **shared(b),
                      "concept_url": f"#node={c['id']}", "description": c["definition"],
                      "operational_application": c["application"]})
        links.append({"source": b["id"], "target": c["id"], "relation": "introduces", "weight": 1.0,
                      "cross_category": False,
                      "rationale": f"{b['title']} introduces '{c['label']}'."})

    category = {n["id"]: n["category_id"] for n in nodes}
    seen: set[frozenset] = set()
    for e in lib["links"]:
        pair = frozenset((e["source"], e["target"]))
        if pair in seen:
            continue
        seen.add(pair)
        links.append({**e, "cross_category": category[e["source"]] != category[e["target"]]})
    return nodes, links


# ------------------------------------------------------------- graph algorithms

def adjacency(ids: list[str], links: list[dict]) -> Adjacency:
    adj: dict[str, dict[str, None]] = {i: {} for i in ids}  # dicts keep a stable order
    for e in links:
        adj[e["source"]][e["target"]] = None
        adj[e["target"]][e["source"]] = None
    return {k: list(v) for k, v in adj.items()}


def pagerank(adj: Adjacency, damping: float = 0.85, tol: float = 1e-12) -> dict[str, float]:
    n = len(adj)
    rank = dict.fromkeys(adj, 1 / n)
    for _ in range(500):
        dangling = sum(rank[u] for u in adj if not adj[u])
        new = {u: (1 - damping) / n + damping * (dangling / n + sum(rank[v] / len(adj[v]) for v in adj[u]))
               for u in adj}
        delta = sum(abs(new[u] - rank[u]) for u in adj)
        rank = new
        if delta < tol:
            break
    return rank


def shortest_path_metrics(adj: Adjacency) -> dict:
    """Brandes betweenness, Wasserman-Faust closeness, mean path length and diameter."""
    n = len(adj)
    between = dict.fromkeys(adj, 0.0)
    close: dict[str, float] = {}
    total = pairs = diameter = 0
    for s in adj:
        dist, sigma, pred, order = {s: 0}, defaultdict(float, {s: 1.0}), defaultdict(list), []
        queue = deque([s])
        while queue:
            v = queue.popleft()
            order.append(v)
            for w in adj[v]:
                if w not in dist:
                    dist[w] = dist[v] + 1
                    queue.append(w)
                if dist[w] == dist[v] + 1:
                    sigma[w] += sigma[v]
                    pred[w].append(v)
        delta: dict[str, float] = defaultdict(float)
        for w in reversed(order):
            for v in pred[w]:
                delta[v] += sigma[v] / sigma[w] * (1 + delta[w])
            if w != s:
                between[w] += delta[w]
        reach, dsum = len(dist) - 1, sum(dist.values())
        close[s] = (reach / dsum) * (reach / (n - 1)) if dsum else 0.0
        total, pairs, diameter = total + dsum, pairs + reach, max(diameter, max(dist.values()))
    scale = 1 / ((n - 1) * (n - 2)) if n > 2 else 1.0
    return {"betweenness": {u: b * scale for u, b in between.items()}, "closeness": close,
            "avg_path": total / pairs if pairs else 0.0, "diameter": diameter}


def local_clustering(adj: Adjacency) -> dict[str, float]:
    sets = {u: set(v) for u, v in adj.items()}
    out = {}
    for u, nb in adj.items():
        k = len(nb)
        tri = sum(b in sets[a] for i, a in enumerate(nb) for b in nb[i + 1:])
        out[u] = 2 * tri / (k * (k - 1)) if k > 1 else 0.0
    return out


def components(adj: Adjacency, removed: str | None = None) -> list[list[str]]:
    seen, out = {removed}, []
    for start in adj:
        if start in seen:
            continue
        seen.add(start)
        comp = [start]
        for u in comp:  # grows while we walk it
            for v in adj[u]:
                if v not in seen:
                    seen.add(v)
                    comp.append(v)
        out.append(comp)
    return sorted(out, key=len, reverse=True)


def modularity(adj: Adjacency, group: dict[str, int]) -> float:
    two_m = sum(len(v) for v in adj.values())
    if not two_m:
        return 0.0
    inside: Counter = Counter()
    degree: Counter = Counter()
    for u, nb in adj.items():
        degree[group[u]] += len(nb)
        inside[group[u]] += sum(group[v] == group[u] for v in nb)
    return sum(inside[c] / two_m - (degree[c] / two_m) ** 2 for c in degree)


def louvain(adj: Adjacency) -> dict[str, int]:
    """Louvain modularity clustering with a fixed visiting order, so results repeat."""
    member = {u: i for i, u in enumerate(adj)}
    weights: dict[int, dict[int, float]] = {member[u]: {member[v]: 1.0 for v in nb} for u, nb in adj.items()}
    two_m = sum(sum(w.values()) for w in weights.values())
    while two_m:
        comm = {u: u for u in weights}
        degree = {u: sum(w.values()) for u, w in weights.items()}
        total = dict(degree)
        moved_any = False
        for _ in range(100):
            moved = False
            for u in weights:
                to: dict[int, float] = defaultdict(float)
                for v, w in weights[u].items():
                    if v != u:
                        to[comm[v]] += w
                own = comm[u]
                total[own] -= degree[u]
                best, best_gain = own, to.get(own, 0) - total[own] * degree[u] / two_m
                for c in sorted(to):
                    gain = to[c] - total[c] * degree[u] / two_m
                    if gain > best_gain + 1e-12:
                        best, best_gain = c, gain
                total[best] += degree[u]
                if best != own:
                    comm[u], moved, moved_any = best, True, True
            if not moved:
                break
        if not moved_any:
            break
        member = {u: comm[c] for u, c in member.items()}
        merged: dict[int, dict[int, float]] = defaultdict(lambda: defaultdict(float))
        for u, nb in weights.items():
            for v, w in nb.items():
                merged[comm[u]][comm[v]] += w
        weights = {u: dict(merged[u]) for u in sorted(merged)}
    return member


# ---------------------------------------------------------------- text analysis

STOP = set("""the a an and or of to in on for is are be by with that this from as at it its your you not than rather
when what into before without only their them they who which how between under over any all more most can through while
where across instead every one two three four five seven ten own rules use non""".split())
SUFFIXES = ("ingly", "ation", "ments", "ment", "ings", "ing", "ies", "ed", "es", "s", "ly")


def words(text: str) -> list[tuple[str, str]]:
    """(stem, original word) pairs; the light stemmer only has to be consistent."""
    out = []
    for w in re.findall(r"[a-z]{3,}", text.lower()):
        if w in STOP:
            continue
        stem = next((w[:-len(s)] for s in SUFFIXES if w.endswith(s) and len(w) - len(s) >= 4), w)
        out.append((stem, w))
    return out


def suggest_links(nodes: list[dict], links: list[dict], limit: int = 24) -> dict:
    """Unlinked idea pairs whose wording is most alike (TF-IDF cosine), plus how well that signal works.

    `hit_rate` is the chance that a pair you linked yourself scores above a pair you did not.
    0.5 would be a coin toss. Shared neighbours were tested as a second signal and added nothing.
    """
    ideas = [n for n in nodes if n["type"] == "concept"]
    spelled: dict[str, str] = {}
    counts = {}
    for n in ideas:
        found = words(" ".join((n["label"], n["label"], n["description"], n["operational_application"])))
        for stem, word in found:
            spelled[stem] = min(spelled.get(stem, word), word, key=len)
        counts[n["id"]] = Counter(stem for stem, _ in found)
    df = Counter(w for c in counts.values() for w in c)
    vec = {}
    for i, c in counts.items():
        v = {w: (1 + math.log(k)) * math.log(len(ideas) / df[w]) for w, k in c.items() if df[w] > 1}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1
        vec[i] = {w: x / norm for w, x in v.items()}

    linked = {frozenset((e["source"], e["target"])) for e in links}
    book = {n["id"]: n["book_id"] for n in ideas}
    pos, neg, found = [], [], []
    ids = [n["id"] for n in ideas]
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            if book[a] == book[b]:
                continue
            shared = {w: vec[a][w] * vec[b][w] for w in vec[a].keys() & vec[b].keys()}
            score = sum(shared.values())
            if frozenset((a, b)) in linked:
                pos.append(score)
            else:
                neg.append(score)
                if len(shared) > 1:  # one word in common is too often a coincidence
                    top = sorted(shared, key=lambda w: (-shared[w], w))[:4]
                    found.append((score, a, b, [spelled[w] for w in top]))
    wins = sum((p > q) + 0.5 * (p == q) for p in pos for q in neg)
    found.sort(key=lambda x: (-x[0], x[1], x[2]))
    used: Counter = Counter()
    items = []
    for score, a, b, common in found:
        if used[a] >= 2 or used[b] >= 2:  # keep the list varied
            continue
        used[a] += 1
        used[b] += 1
        items.append({"source": a, "target": b, "score": round(score, 3), "shared_words": common})
        if len(items) == limit:
            break
    return {"hit_rate": round(wins / (len(pos) * len(neg)), 3) if pos and neg else None, "items": items}


# -------------------------------------------------------------------- assembly

def analyse(lib: dict, nodes: list[dict], links: list[dict]) -> dict:
    """Add metrics to every node and return the network-wide analytics."""
    by_id = {n["id"]: n for n in nodes}
    adj = adjacency(list(by_id), links)
    n_nodes = len(nodes)
    rank, paths, clust = pagerank(adj), shortest_path_metrics(adj), local_clustering(adj)
    comps = components(adj)

    # Clusters, numbered largest first and named after their two most central ideas
    raw = louvain(adj)
    groups: dict[int, list[str]] = defaultdict(list)
    for u, g in raw.items():
        groups[g].append(u)
    clusters, cluster_of = [], {}
    for i, members in enumerate(sorted(groups.values(), key=lambda m: (-len(m), m[0])), 1):
        ideas = sorted((m for m in members if by_id[m]["type"] == "concept"), key=lambda m: (-rank[m], m))
        clusters.append({"id": i, "label": " / ".join(by_id[m]["label"].split(" (")[0] for m in ideas[:2]),
                         "size": len(members), "categories": len({by_id[m]["category_id"] for m in members}),
                         "top_ideas": ideas[:5]})
        for m in members:
            cluster_of[m] = i

    for n in nodes:
        u = n["id"]
        other = {by_id[v]["category_id"] for v in adj[u]} - {n["category_id"]}
        lost = 0
        if len(adj[u]) > 1:  # what drops off the main network if this node goes?
            home = next(c for c in comps if u in c)
            rest = [c for c in components(adj, removed=u) if c[0] in set(home)]
            lost = sum(len(c) for c in rest[1:])
        n.update(degree=len(adj[u]), cross_category_links=len(other),
                 is_bridge=n["type"] == "concept" and len(other) >= 2,
                 pagerank=round(rank[u], 5), betweenness=round(paths["betweenness"][u], 5),
                 closeness=round(paths["closeness"][u], 4), clustering=round(clust[u], 4),
                 cut_off=lost, component=next(i for i, c in enumerate(comps) if u in c),
                 community_id=cluster_of[u], community_label=clusters[cluster_of[u] - 1]["label"])

    # Category matrix: links found, and links expected if ideas were joined at random
    idx = {c["id"]: i for i, c in enumerate(lib["categories"])}
    k = len(idx)
    found = [[0] * k for _ in range(k)]
    ends = [0] * k
    semantic = [e for e in links if e["relation"] != "introduces"]
    for e in semantic:
        a, b = (idx[by_id[e[x]]["category_id"]] for x in ("source", "target"))
        found[a][b] += 1
        if a != b:
            found[b][a] += 1
        ends[a] += 1
        ends[b] += 1
    m = len(semantic) or 1
    expected = [[round(ends[a] * ends[b] / (2 * m) / (2 if a == b else 1), 2) for b in range(k)] for a in range(k)]

    return {
        "density": round(2 * len(links) / (n_nodes * (n_nodes - 1)), 5),
        "avg_degree": round(2 * len(links) / n_nodes, 2),
        "avg_path_length": round(paths["avg_path"], 2),
        "diameter": paths["diameter"],
        "avg_clustering": round(sum(clust.values()) / n_nodes, 4),
        "connected_components": len(comps),
        "largest_component_size": len(comps[0]),
        "largest_component_pct": round(len(comps[0]) / n_nodes * 100, 1),
        "islands": [[u for u in c if by_id[u]["type"] == "book"] for c in comps[1:]],
        "cross_category_concept_edge_pct": round(sum(e["cross_category"] for e in semantic) / m * 100, 1),
        "modularity": round(modularity(adj, raw), 3),
        "communities_count": len(clusters),
        "communities": clusters,
        "category_matrix": found,
        "category_matrix_expected": expected,
        "suggested_links": suggest_links(nodes, links),
    }


def build(lib: dict) -> dict:
    nodes, links = make_graph(lib)
    analytics = analyse(lib, nodes, links)
    index = {n["id"]: i for i, n in enumerate(nodes)}
    dates = [b["date"] for b in lib["books"]]
    return {
        "directed": False, "multigraph": False,
        "metadata": {
            "title": lib["title"], "version": "2.1", "author": "Elies Bazine",
            "last_updated": max(dates), "public": lib.get("public", False),
            "date_range": {"start": min(dates), "end": max(dates)},
            "total_books": len(lib["books"]), "total_concepts": len(lib["concepts"]),
            "total_nodes": len(nodes), "total_edges": len(links),
            "cross_category_edges": sum(e["cross_category"] for e in links),
            "bridge_concepts": sum(n["is_bridge"] for n in nodes),
        },
        "analytics": analytics, "categories": lib["categories"], "nodes": nodes, "links": links,
        "pyg_edge_index": [[index[e[x]] for e in links] for x in ("source", "target")],
    }


# --------------------------------------------------------------------- writers

NODE_FIELDS = [
    ("label", "string"), ("type", "string"), ("category_id", "int"), ("category_name", "string"),
    ("color", "string"), ("author", "string"), ("date", "string"), ("summary_url", "string"),
    ("concept_url", "string"), ("description", "string"), ("operational_application", "string"),
    ("degree", "int"), ("cross_category_links", "int"), ("is_bridge", "boolean"), ("pagerank", "double"),
    ("betweenness", "double"), ("closeness", "double"), ("clustering", "double"), ("cut_off", "int"),
    ("community_id", "int"), ("community_label", "string"),
]
EDGE_FIELDS = [("relation", "string"), ("weight", "double"), ("cross_category", "boolean"), ("rationale", "string")]


def write_graphml(graph: dict, path: Path) -> None:
    root = ET.Element("graphml", xmlns="http://graphml.graphdrawing.org/xmlns")
    for prefix, target, fields in (("d", "node", NODE_FIELDS), ("e", "edge", EDGE_FIELDS)):
        for i, (name, kind) in enumerate(fields):
            ET.SubElement(root, "key", {"id": f"{prefix}{i}", "for": target, "attr.name": name, "attr.type": kind})
    g = ET.SubElement(root, "graph", id="DailyBookConceptNetwork", edgedefault="undirected")

    def data(parent: ET.Element, prefix: str, fields: list, item: dict) -> None:
        for i, (name, kind) in enumerate(fields):
            value = item.get(name, "")
            ET.SubElement(parent, "data", key=f"{prefix}{i}").text = str(value).lower() if kind == "boolean" else str(value)

    for n in graph["nodes"]:
        data(ET.SubElement(g, "node", id=n["id"]), "d", NODE_FIELDS, n)
    for i, e in enumerate(graph["links"]):
        data(ET.SubElement(g, "edge", id=f"edge_{i}", source=e["source"], target=e["target"]), "e", EDGE_FIELDS, e)
    tree = ET.ElementTree(root)
    ET.indent(tree)
    tree.write(path, encoding="utf-8", xml_declaration=True)


def write_csv(rows: list[dict], fields: list[str], path: Path) -> None:
    # utf-8-sig so that Excel shows accents and dashes correctly
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def strip_private(lib: dict) -> dict:
    """A copy of the library without anything that points into Google Drive."""
    slim = {k: v for k, v in lib.items() if k != "drive_folder_id"}
    slim["books"] = [{k: v for k, v in b.items() if k != "doc_id"} for b in lib["books"]]
    return {**slim, "public": True}


# On the website the fonts come from the site itself, and the page can be installed.
PUBLIC_HEAD = """<meta name="description" content="A map of ideas from {books} books and how they connect: explore it, trace routes between ideas and review them with cards.">
<meta property="og:type" content="website">
<meta property="og:title" content="Daily Book Concept Network">
<meta property="og:description" content="{ideas} ideas from {books} books, and the links between them.">
<meta property="og:url" content="https://ebazine.github.io/book-network/">
<meta property="og:image" content="https://ebazine.github.io/book-network/share.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#3b1d47">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-192.png">
<style>@font-face{{font-family:Literata;src:url(fonts/literata.woff2) format("woff2");font-weight:200 900;font-display:swap}}@font-face{{font-family:Figtree;src:url(fonts/figtree.woff2) format("woff2");font-weight:300 900;font-display:swap}}</style>"""


def write_page(graph: dict, path: Path) -> None:
    page = (HERE / "page_template.html").read_text(encoding="utf-8")
    if graph["metadata"]["public"]:
        head = PUBLIC_HEAD.format(books=graph["metadata"]["total_books"], ideas=graph["metadata"]["total_concepts"])
        page, n = re.subn(r"<!--fonts-->.*", lambda _: head, page)
        if n != 1:
            raise SystemExit("page_template.html must contain <!--fonts--> exactly once")
    slim = {k: v for k, v in graph.items() if k not in ("pyg_edge_index", "directed", "multigraph")}
    blob = json.dumps(slim, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    library = (HERE / "d3_bundle.js").read_text(encoding="utf-8")
    for marker, content in (("/*__D3__*/", library), ("__GRAPH_JSON__", blob)):
        if page.count(marker) != 1:
            raise SystemExit(f"page_template.html must contain {marker} exactly once")
        page = page.replace(marker, content)
    path.write_text(page, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--library", type=Path, default=HERE / "library.json")
    ap.add_argument("--out", type=Path, default=HERE / "output")
    ap.add_argument("--check", action="store_true", help="only validate the library")
    ap.add_argument("--public", action="store_true", help="leave out links to private documents, for the website")
    args = ap.parse_args()

    try:
        lib = json.loads(args.library.read_text(encoding="utf-8"))
    except json.JSONDecodeError as err:
        print(f"{args.library.name} is not valid JSON: {err}", file=sys.stderr)
        return 1
    errors, warnings = validate(lib)
    for w in warnings:
        print(f"note: {w}")
    for e in errors:
        print(f"ERROR: {e}", file=sys.stderr)
    if errors:
        return 1
    if args.check:
        print("library.json is valid")
        return 0

    if args.public:
        lib = strip_private(lib)
    graph = build(lib)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "concept_network.json").write_text(json.dumps(graph, ensure_ascii=False, indent=1), encoding="utf-8")
    write_graphml(graph, args.out / "concept_network.graphml")
    write_csv(graph["nodes"], ["id"] + [f for f, _ in NODE_FIELDS], args.out / "concept_network_nodes.csv")
    write_csv(graph["links"], ["source", "target"] + [f for f, _ in EDGE_FIELDS], args.out / "concept_network_edges.csv")
    write_page(graph, args.out / ("index.html" if args.public else "book_concept_network.html"))
    m, a = graph["metadata"], graph["analytics"]
    print(f"{m['total_books']} books, {m['total_concepts']} ideas, {m['total_edges']} links, "
          f"{a['communities_count']} clusters (modularity {a['modularity']}) -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
