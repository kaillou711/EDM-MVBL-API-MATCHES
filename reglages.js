// Page "Réglages" : choisir ses équipes favorites.
// Le choix est gardé dans le navigateur (localStorage) : pas de compte, pas de base de données.
// Utilise les fonctions de script.js (getFavs, setFavs, teamKey, teamCode).

function showStatus(text, isError) {
  const status = document.getElementById("status");
  status.textContent = text;
  status.classList.toggle("error", !!isError);
  clearTimeout(showStatus.timer);
  if (!isError) showStatus.timer = setTimeout(() => { status.textContent = ""; }, 2000);
}

function favRow(team, favs) {
  const row = el("label", "fav-row");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  box.checked = favs.has(team.key);

  box.addEventListener("change", () => {
    if (box.checked) favs.add(team.key); else favs.delete(team.key);
    const ok = setFavs([...favs]);
    if (ok) showStatus("Enregistré sur cet appareil.");
    else showStatus("Impossible d’enregistrer : le stockage du navigateur est bloqué (navigation privée ?).", true);
  });

  const sw = el("span", "switch");
  sw.append(box, el("span", "switch-track"));
  row.append(el("span", "sem-chip", team.code), el("span", "fav-name", team.key), sw);
  return row;
}

async function settingsPage() {
  const content = document.getElementById("content");
  try {
    const res = await fetch(DATA_URL + "?t=" + Date.now());
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();

    // Une ligne par équipe présente dans les données
    const byKey = new Map();
    data.matches.forEach((m) => { if (!byKey.has(teamKey(m))) byKey.set(teamKey(m), { key: teamKey(m), code: teamCode(m) }); });
    const teams = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key, "fr"));

    if (!teams.length) { content.append(el("p", "empty", "Aucune équipe pour le moment.")); return; }
    const favs = new Set(getFavs());
    teams.forEach((t) => content.append(favRow(t, favs)));
  } catch (err) {
    content.append(el("p", "error", "Impossible de charger les équipes (" + err.message + ")."));
  }
}

settingsPage();
