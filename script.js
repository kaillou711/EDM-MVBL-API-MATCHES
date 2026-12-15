// Mot présent dans le nom de ton club (identique à club_keyword dans config.json)
const CLUB = "LANNOY";
const DATA_URL = "data/matches.json";

const fmtDate = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});
const fmtUpdated = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });

const isUs = (name) => name.toUpperCase().includes(CLUB);

// ---------- Outils ----------
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function whenLine(m) {
  const journee = m.journee ? " · Journée " + m.journee : "";
  return el("div", "when", fmtDate.format(new Date(m.date)) + journee);
}

function teamsLine(m) {
  const line = el("div", "teams");
  line.append(
    el("span", isUs(m.home) ? "us" : "", m.home),
    document.createTextNode(" – "),
    el("span", isUs(m.away) ? "us" : "", m.away)
  );
  return line;
}

// ---------- Cartes ----------
function upcomingCard(m, isNext) {
  const card = el("div", "card" + (isNext ? " next" : ""));
  if (isNext) card.append(el("div", "label", "Prochain match"));
  card.append(whenLine(m), teamsLine(m));
  if (m.venue) card.append(el("div", "venue", m.venue));
  return card;
}

function resultCard(m) {
  const card = el("div", "card row");

  const left = el("div");
  left.append(whenLine(m), teamsLine(m));

  const ourSets = isUs(m.home) ? m.score_home : m.score_away;
  const theirSets = isUs(m.home) ? m.score_away : m.score_home;
  const right = el("div", "score " + (ourSets > theirSets ? "win" : "loss"), m.score_home + " – " + m.score_away);
  right.append(el("small", "", m.sets.map((s) => s[0] + "-" + s[1]).join("  ")));

  card.append(left, right);
  return card;
}

// ---------- Affichage ----------
function render(matches, container) {
  const upcoming = matches.filter((m) => m.status === "upcoming").sort((a, b) => a.date.localeCompare(b.date));
  const played = matches.filter((m) => m.status === "played").sort((a, b) => b.date.localeCompare(a.date));

  container.append(el("h2", "", "À venir"));
  if (!upcoming.length) container.append(el("p", "empty", "Aucun match à venir."));
  upcoming.forEach((m, i) => container.append(upcomingCard(m, i === 0)));

  container.append(el("h2", "", "Résultats"));
  if (!played.length) container.append(el("p", "empty", "Aucun match joué pour le moment."));
  played.forEach((m) => container.append(resultCard(m)));
}

async function main() {
  const updated = document.getElementById("updated");
  const content = document.getElementById("content");
  try {
    const res = await fetch(DATA_URL + "?t=" + Date.now());
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();

    updated.textContent = "Mis à jour le " + fmtUpdated.format(new Date(data.updated_at));
    render(data.matches, content);
  } catch (err) {
    updated.textContent = "";
    content.append(el("p", "error", "Impossible de charger les matchs (" + err.message + ")."));
  }
}

main();
