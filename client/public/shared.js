// Petits utilitaires partagés par les deux pages (aucune dépendance).

/** Crée un élément DOM. Le texte passe toujours par textContent (pas d'injection HTML). */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "class") el.className = value;
    else if (key === "style") el.setAttribute("style", value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Barres de résultats d'un sondage. */
function renderResults(view, myVote) {
  const total = view.totalVotes;
  return h(
    "ul",
    { class: "results" },
    view.poll.choices.map((choice) => {
      const count = view.results[choice] ?? 0;
      const pct = total === 0 ? 0 : Math.round((count / total) * 100);
      return h(
        "li",
        { class: choice === myVote ? "result mine" : "result" },
        h("div", { class: "result-bar", style: `width:${pct}%` }),
        h(
          "div",
          { class: "result-label" },
          h("span", {}, choice, choice === myVote ? "  ✓ votre vote" : ""),
          h("span", { class: "result-count" }, `${count} · ${pct}%`),
        ),
      );
    }),
  );
}

function showFlash(container, text, kind) {
  container.replaceChildren(h("div", { class: `flash ${kind || "info"}`, role: "status" }, text));
  clearTimeout(container._timer);
  container._timer = setTimeout(() => container.replaceChildren(), 4000);
}
