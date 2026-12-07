"""Ajoute (ou met à jour) une colonne « Retard (jours) » calculée par Excel dans les exports CRM.

Usage :
  python scripts/ajouter_retard.py                  traite tous les .xlsx/.xlsm de data/ (hors data/exemple/)
  python scripts/ajouter_retard.py fichier.xlsx     traite les fichiers ou dossiers donnés
  python scripts/ajouter_retard.py --copie ...      écrit une copie « *_retard.xlsx » au lieu de modifier le fichier

Pour chaque fichier :
  - repère la ligne d'en-tête (celle qui contient « Reference » et « Statut ») et la colonne d'échéance (Due date) ;
  - lit la date de l'export dans le nom du fichier (ex. export_rm_2026-11-30.xlsx) ;
  - écrit dans chaque ligne la formule  =SIERREUR(SI(échéance vide ; "" ; MAX(0 ; date de l'export − échéance)) ; "")
    et colore en rouge les retards positifs ;
  - convertit en vraies dates les échéances saisies comme du texte (« 15/11/2026 »), sinon Excel ne peut pas calculer.
Relancer le script sur un fichier déjà traité met la colonne à jour, sans la dupliquer.
Le dashboard ignore cette colonne : il recalcule le retard lui-même.
Nécessite : pip install openpyxl
"""
import re
import sys
import unicodedata
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

RACINE = Path(__file__).resolve().parent.parent
DOSSIER_DEFAUT = RACINE / "data"
TITRE = "Retard (jours)"
EXTENSIONS = {".xlsx", ".xlsm"}


def norm(v):
    """Comme le dashboard : sans accents, minuscules, lettres et chiffres seulement."""
    s = unicodedata.normalize("NFD", str(v or ""))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]", "", s)


def date_export(nom):
    """Date de l'export lue dans le nom du fichier (mêmes formats que le dashboard)."""
    m = re.search(r"(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})", nom)
    if m:
        a, mo, j = map(int, m.groups())
    else:
        m = re.search(r"(\d{2})[-_.](\d{2})[-_.](20\d{2})", nom)
        if not m:
            return None
        j, mo, a = map(int, m.groups())
    try:
        return date(a, mo, j)
    except ValueError:
        return None


def texte_vers_date(v):
    """« 15/11/2026 », « 2026-11-15 »… -> date, sinon None."""
    s = str(v).strip()
    m = re.match(r"^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", s)
    if m:
        a, mo, j = map(int, m.groups())
    else:
        m = re.match(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})", s)
        if not m:
            return None
        j, mo, a = map(int, m.groups())
        if a < 100:
            a += 2000
    try:
        return datetime(a, mo, j)
    except ValueError:
        return None


def trouver_entete(ws):
    for r in range(1, min(15, ws.max_row) + 1):
        valeurs = [norm(c.value) for c in ws[r]]
        if any(re.match(r"^(reference|ref)", v) for v in valeurs) and any("statu" in v for v in valeurs):
            return r
    return None


def traiter(chemin, copie=False):
    d = date_export(chemin.name)
    if not d:
        return "ignoré : pas de date dans le nom (attendu ex. export_rm_2026-11-30.xlsx)"
    wb = load_workbook(chemin, keep_vba=chemin.suffix.lower() == ".xlsm")
    ws = wb.worksheets[0]
    h = trouver_entete(ws)
    if not h:
        return "ignoré : ligne d'en-tête introuvable (colonnes « Reference number » et « Statut »)"
    entetes = {norm(c.value): c.column for c in ws[h] if c.value not in (None, "")}
    col_ref = next((c for k, c in entetes.items() if re.match(r"^(reference|ref|numero|crm)", k)), None)
    col_due = next((c for k, c in entetes.items() if re.match(r"^due|echeance", k)), None)
    if not col_due:
        return "ignoré : colonne d'échéance (« Due date ») introuvable"
    col_ret = next((c for k, c in entetes.items() if k.startswith("retard")), None)
    if not col_ret:
        col_ret = max(c.column for c in ws[h] if c.value not in (None, "")) + 1
        ws.cell(h, col_ret, TITRE).font = Font(bold=True)
    L_due, L_ret = get_column_letter(col_due), get_column_letter(col_ret)

    lignes = converties = 0
    derniere = h
    for r in range(h + 1, ws.max_row + 1):
        if col_ref and ws.cell(r, col_ref).value in (None, ""):
            continue  # ligne vide ou de total
        cel = ws.cell(r, col_due)
        if isinstance(cel.value, str) and cel.value.strip():
            dt = texte_vers_date(cel.value)
            if dt:
                cel.value, cel.number_format = dt, "DD/MM/YYYY"
                converties += 1
        ret = ws.cell(r, col_ret)
        ret.value = (f'=IFERROR(IF({L_due}{r}="","",'
                     f'MAX(0,DATE({d.year},{d.month},{d.day})-{L_due}{r})),"")')
        ret.number_format = "0"
        lignes += 1
        derniere = r

    if lignes and not any(str(cf.sqref).startswith(L_ret) for cf in ws.conditional_formatting):
        ws.conditional_formatting.add(f"{L_ret}{h + 1}:{L_ret}{derniere}", CellIsRule(
            operator="greaterThan", formula=["0"], fill=PatternFill("solid", fgColor="FFC7CE"),
            font=Font(color="9C0006", bold=True)))
    ws.column_dimensions[L_ret].width = 15
    if (ws.column_dimensions[L_due].width or 0) < 12:  # sinon Excel affiche ##### à la place des dates
        ws.column_dimensions[L_due].width = 12
    wb.calculation.fullCalcOnLoad = True  # Excel recalcule les formules à l'ouverture

    cible = chemin.with_name(f"{chemin.stem}_retard{chemin.suffix}") if copie else chemin
    wb.save(cible)
    msg = f"{lignes} lignes, retard au {d.strftime('%d/%m/%Y')}, colonne {L_ret}"
    if converties:
        msg += f", {converties} échéances texte converties en dates"
    if copie:
        msg += f" -> {cible.name}"
    return msg


def fichiers(cibles):
    for c in cibles:
        p = Path(c).expanduser().resolve()
        if p.is_dir():
            for f in sorted(p.rglob("*")):
                if f.suffix.lower() in EXTENSIONS and not f.name.startswith("~$") \
                        and "exemple" not in f.relative_to(p).parts and not f.stem.endswith("_retard"):
                    yield f
        elif p.suffix.lower() in EXTENSIONS:
            yield p
        elif p.suffix.lower() == ".xls":
            print(f"{p.name} : ignoré, format .xls non pris en charge (l'enregistrer en .xlsx)")
        else:
            print(f"{c} : introuvable ou pas un fichier Excel")


def main():
    args = sys.argv[1:]
    copie = "--copie" in args
    cibles = [a for a in args if a != "--copie"] or [DOSSIER_DEFAUT]
    n = 0
    for f in fichiers(cibles):
        n += 1
        try:
            print(f"{f.name} : {traiter(f, copie)}")
        except PermissionError:
            print(f"{f.name} : impossible d'écrire, le fichier est peut-être ouvert dans Excel")
        except Exception as e:  # un fichier illisible ne doit pas arrêter les autres
            print(f"{f.name} : erreur, {e}")
    if not n:
        print("Aucun fichier Excel à traiter (dépose les exports dans data/ ou donne leur chemin).")


if __name__ == "__main__":
    main()
