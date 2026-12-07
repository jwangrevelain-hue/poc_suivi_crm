"""Génère des exports Excel fictifs (RM et Compliance) pour la démo du dashboard.

Usage : python scripts/generer_exemple.py
Crée dans data/exemple/ un fichier RM et un fichier Compliance par date d'export,
avec environ 200 CRM fictifs qui passent d'une responsabilité à l'autre.
Nécessite : pip install openpyxl
"""
import random
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

COLONNES = ["Reference number", "Statut", "Opening date", "Due date", "Client id", "RM", "RM team",
            "Deficiency type", "Deficient topic", "Deficient document", "Subject", "Post it", "Workflow"]
NB_CRM = 200
NB_EXPORTS = 6          # une date d'export par semaine
SORTIE = Path(__file__).resolve().parent.parent / "data" / "exemple"

random.seed(42)
equipes = ["Private Banking 1", "Private Banking 2", "Corporate", "Wealth Mgmt", "Retail Premium"]
rms = ["A. Martin", "L. Bernard", "S. Dubois", "K. Petit", "M. Moreau", "J. Laurent", "C. Garcia"]
types = ["KYC incomplet", "Justificatif d'adresse", "Origine des fonds", "Questionnaire FATCA", "Pièce d'identité expirée"]
statuts = ["Open", "In progress", "Pending client", "Escalated"]
workflows = ["Standard", "Fast track", "Remediation"]
topics = ["Identité", "Patrimoine", "Fiscalité"]
docs = ["Passeport", "Avis d'imposition", "Attestation employeur", "Relevé bancaire"]

premier = date(2026, 10, 26)
dates = [premier + timedelta(weeks=i) for i in range(NB_EXPORTS)]
exports = {(d, r): [] for d in dates for r in ("RM", "Compliance")}

for n in range(NB_CRM):
    debut = max(0, random.randint(-3, NB_EXPORTS - 1))
    ouverture = dates[debut] - timedelta(days=random.randint(0, 40))
    ligne = [f"CRM-{10400 + n}", random.choice(statuts), ouverture,
             ouverture + timedelta(days=random.randint(25, 90)), str(random.randint(700000, 799999)),
             random.choice(rms), random.choice(equipes), random.choice(types), random.choice(topics),
             random.choice(docs), "Mise à jour dossier client",
             "Relancé par mail" if random.random() < 0.3 else "", random.choice(workflows)]
    resp = "RM" if random.random() < 0.65 else "Compliance"
    for d in dates[debut:]:
        exports[(d, resp)].append(ligne)
        x = random.random()
        if resp == "RM" and x < 0.25:
            resp = "Compliance"
        elif resp == "Compliance" and x < 0.15:
            resp = "RM"
        elif x < 0.30:  # CRM clôturé : il disparaît des exports
            break

SORTIE.mkdir(parents=True, exist_ok=True)
for (d, resp), lignes in exports.items():
    wb = Workbook()
    ws = wb.active
    ws.title = "Export"
    ws.append(COLONNES)
    for c in ws[1]:
        c.font = Font(bold=True)
    for l in lignes:
        ws.append(l)
    for row in ws.iter_rows(min_row=2):
        row[2].number_format = row[3].number_format = "DD/MM/YYYY"
    nom = f"export_{'rm' if resp == 'RM' else 'compliance'}_{d.isoformat()}.xlsx"
    wb.save(SORTIE / nom)
    print(f"{nom} : {len(lignes)} lignes")
