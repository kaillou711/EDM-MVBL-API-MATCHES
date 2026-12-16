#!/usr/bin/env python3
"""
Récupère les matchs d'une ou plusieurs poules sur le site de la FFvolley
et les enregistre dans data/matches.json, avec le classement de chaque poule.

Usage :
    python scraper.py                  # télécharge les pages en ligne
    python scraper.py --file page.html # teste sur une page enregistrée (hors ligne)
"""
import argparse
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup, NavigableString

BASE_URL = "https://www.ffvbbeach.org/ffvbapp/resu/vbspo_calendrier.php"
HEADERS = {"User-Agent": "calendrier-club-volley/1.0 (projet de club, contact : ton-email@exemple.fr)"}
OUTPUT = Path("data/matches.json")
SEP = "§"  # marqueur qui remplace le ballon entre l'équipe à domicile et l'équipe visiteuse


# ---------- 1. TÉLÉCHARGER ----------
def fetch_html(team):
    params = {"saison": team["saison"], "codent": team["codent"], "poule": team["poule"]}
    r = requests.get(BASE_URL, params=params, headers=HEADERS, timeout=30)
    r.raise_for_status()
    r.encoding = r.apparent_encoding  # évite les accents cassés
    return r.text


# ---------- 2. TRANSFORMER LE HTML EN TEXTE ----------
def html_to_text(html):
    soup = BeautifulSoup(html, "html.parser")
    # Le ballon de volley sépare les deux équipes : on le remplace par un marqueur
    for img in soup.find_all("img"):
        if "ballon_volley" in (img.get("src") or ""):
            img.replace_with(NavigableString(f" {SEP} "))
    text = soup.get_text(" ", strip=True)
    return re.sub(r"\s+", " ", text)


# ---------- 3. EXTRAIRE LES MATCHS ----------
def parse_matches(text, poule):
    # Deux types de repères dans le texte : "Journée 02" et "PMB006 10/10/26 20:00"
    token = re.compile(
        r"(?P<journee>Journée\s+(?P<jn>\d+))"
        r"|(?P<code>" + re.escape(poule) + r"\d{3})\s+(?P<date>\d{2}/\d{2}/\d{2})\s+(?P<time>\d{2}:\d{2})\s+"
    )
    tokens = list(token.finditer(text))

    raw, journee = [], None
    for i, tok in enumerate(tokens):
        if tok.group("journee"):
            journee = int(tok.group("jn"))
            continue
        end = tokens[i + 1].start() if i + 1 < len(tokens) else len(text)
        body = text[tok.end():end].strip()
        if SEP not in body:
            print(f"  ! match {tok.group('code')} ignoré (format inattendu) : {body[:60]}")
            continue
        home, _, rest = body.partition(SEP)
        raw.append({"code": tok.group("code"), "date": tok.group("date"), "time": tok.group("time"),
                    "journee": journee, "home": home.strip(), "rest": rest.strip()})

    # Chaque équipe joue au moins une fois à domicile : on s'en sert pour connaître les noms exacts.
    # Cela permet de séparer "équipe visiteuse" et "gymnase / score" qui sont collés dans le texte.
    teams = sorted({m["home"] for m in raw}, key=len, reverse=True)

    matches = []
    for m in raw:
        away = next((t for t in teams if m["rest"] == t or m["rest"].startswith(t + " ")), None)
        if away is None:
            print(f"  ! match {m['code']} ignoré (équipe visiteuse introuvable)")
            continue
        after = m["rest"][len(away):].strip()

        # Match joué : "3 0 25:15, 25:17, 25:21 075-053 ARBITRES"
        played = re.match(r"(\d)\s+(\d)\s+((?:\d+:\d+,?\s*)+)", after)
        if played:
            sets = [[int(a), int(b)] for a, b in re.findall(r"(\d+):(\d+)", played.group(3))]
            score_home, score_away, venue, status = int(played.group(1)), int(played.group(2)), None, "played"
        else:  # Match à venir : il ne reste que le gymnase (éventuellement vide)
            sets, score_home, score_away, venue, status = [], None, None, after or None, "upcoming"

        matches.append({
            "id": m["code"],
            "poule": poule,
            "journee": m["journee"],
            "date": datetime.strptime(f"{m['date']} {m['time']}", "%d/%m/%y %H:%M").isoformat(timespec="minutes"),
            "home": m["home"], "away": away, "venue": venue, "status": status,
            "score_home": score_home, "score_away": score_away, "sets": sets,
        })
    return matches


# ---------- 4. FILTRER SUR LE CLUB ----------
def keep_club(matches, keyword):
    if not keyword:
        return matches
    k = keyword.upper()
    return [m for m in matches if k in m["home"].upper() or k in m["away"].upper()]


# ---------- 5. CLASSEMENT DE LA POULE ----------
def compute_standings(matches):
    """Classement calculé sur TOUS les matchs de la poule (avant le filtre sur le club).
    Barème FFvolley : victoire 3-0 ou 3-1 = 3 pts (défaite 0) ; victoire 3-2 = 2 pts (défaite 1)."""
    table = {}

    def row(name):
        return table.setdefault(name, {"team": name, "points": 0, "won": 0, "lost": 0,
                                       "sets_for": 0, "sets_against": 0})

    for m in matches:
        home, away = row(m["home"]), row(m["away"])  # une équipe sans match joué apparaît quand même
        if m["status"] != "played":
            continue
        sh, sa = m["score_home"], m["score_away"]
        winner, loser = (home, away) if sh > sa else (away, home)
        w_sets, l_sets = max(sh, sa), min(sh, sa)
        winner["won"] += 1
        loser["lost"] += 1
        winner["points"] += 3 if l_sets <= 1 else 2
        loser["points"] += 0 if l_sets <= 1 else 1
        home["sets_for"] += sh
        home["sets_against"] += sa
        away["sets_for"] += sa
        away["sets_against"] += sh

    rows = []
    for r in table.values():
        r["diff"] = r["sets_for"] - r["sets_against"]
        rows.append(r)
    # Classement : points, puis victoires, puis différence de sets, puis ordre alphabétique
    rows.sort(key=lambda r: (-r["points"], -r["won"], -r["diff"], r["team"]))
    return rows


# ---------- 6. ENREGISTRER (en gardant l'historique) ----------
def load_existing():
    if OUTPUT.exists():
        data = json.loads(OUTPUT.read_text(encoding="utf-8"))
        return {m["id"]: m for m in data["matches"]}, data.get("standings", {})
    return {}, {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", help="page HTML enregistrée, pour tester sans internet")
    args = ap.parse_args()

    config = json.loads(Path("config.json").read_text(encoding="utf-8"))
    (existing, standings), errors = load_existing(), 0

    for team in config["teams"]:
        print(f"> {team['label']} ({team['codent']} / {team['poule']})")
        try:
            html = Path(args.file).read_text(encoding="utf-8") if args.file else fetch_html(team)
            matches = parse_matches(html_to_text(html), team["poule"])
            if not matches:  # la fédé a sûrement changé sa page : on préfère échouer bruyamment
                raise ValueError("aucun match trouvé")
            standings[team["label"]] = compute_standings(matches)  # toute la poule, pas seulement le club
            for m in keep_club(matches, team["club_keyword"]):
                m["team"] = team["label"]
                m["id"] = f"{team['codent']}-{m['id']}"  # unique même si deux ligues ont une poule du même nom
                old = existing.get(m["id"])
                if old and not m["venue"]:  # le gymnase disparaît après le match : on le garde
                    m["venue"] = old.get("venue")
                existing[m["id"]] = m
            print(f"  {len(matches)} matchs lus")
        except Exception as e:
            errors += 1
            print(f"  ERREUR : {e}")
        if not args.file:
            time.sleep(2)  # politesse envers le serveur

    OUTPUT.parent.mkdir(exist_ok=True)
    payload = {"updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "standings": standings,
               "matches": sorted(existing.values(), key=lambda m: m["date"])}
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK : {len(payload['matches'])} matchs dans {OUTPUT}")
    sys.exit(1 if errors else 0)  # code 1 = GitHub Actions te préviendra par mail


if __name__ == "__main__":
    main()
