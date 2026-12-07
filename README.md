# Suivi des CRM

Dashboard qui reconstruit l'historique des CRM à partir des exports Excel quotidiens/hebdomadaires :
un export **RM responsibility** et un export **Compliance responsibility** par date.
En comparant les exports successifs, il détecte les entrées, les sorties et les transferts RM ↔ Compliance,
puis calcule le stock, les flux et les durées dans le temps.

Tout tourne dans le navigateur : aucun serveur, aucune donnée envoyée. L'historique importé est gardé
dans le navigateur (IndexedDB) et peut être sauvegardé en `.json`.

## Lancer le POC

1. Ouvrir `src/index.html` dans Chrome, Edge ou Firefox (double-clic suffit).
2. Cliquer sur **Choisir des fichiers** et sélectionner les 14 fichiers de `data/exemple/1-historique/`
   (ou les glisser sur la zone bleue). La date et la responsabilité sont devinées depuis le nom : **Importer**.
   On obtient 7 semaines d'historique (7 sept. → 19 oct. 2026).
3. Importer ensuite les 12 fichiers de `data/exemple/2-recents/` : le dashboard complète l'historique
   jusqu'au 30 nov. 2026, comme si on ajoutait les nouveaux exports au fil des semaines.

Le bouton **Données d'exemple** génère aussi un jeu aléatoire sans aucun fichier.

## Modifier le code sur ton ordi

```bash
git clone https://github.com/jwangrevelain-hue/poc_suivi_crm.git
cd poc_suivi_crm
code .            # ouvre le projet dans VS Code
```

Dans VS Code, installe l'extension recommandée **Live Server**, fais clic droit sur `src/index.html` →
*Open with Live Server* : la page se recharge à chaque sauvegarde.

## Structure

```
src/
  index.html          structure de la page
  styles.css          mise en forme (couleurs dans :root)
  app.js              lecture Excel, reconstruction de l'historique, stats, graphiques
  vendor/xlsx...js    bibliothèque SheetJS (lecture Excel, hors ligne)
data/
  exemple/
    1-historique/     7 semaines d'exports fictifs (RM + Compliance)
    2-recents/        6 semaines suivantes, à importer après
scripts/
  generer_exemple.py  regénère les fichiers fictifs (pip install -r requirements.txt)
```

Les vrais exports ne doivent pas être commités : tout ce qui est dans `data/` hors `data/exemple/` est ignoré par git.

## Format attendu

Colonnes (la ligne d'en-tête est détectée automatiquement, accents et majuscules ignorés) :
Reference number, Statut, Opening date, Due date, Client id, RM, RM team, Deficiency type,
Deficient topic, Deficient document, Subject, Post it, Workflow.

Nom de fichier conseillé : `export_rm_AAAA-MM-JJ.xlsx` et `export_compliance_AAAA-MM-JJ.xlsx`
pour que la date et la responsabilité soient reconnues toutes seules.

## Règles de calcul

- Une date n'est prise en compte que si les deux exports (RM et Compliance) sont chargés.
- **Entrée** dans le périmètre : le CRM n'y était pas à l'export précédent et y est maintenant
  (nouveau CRM ou transfert depuis l'autre responsabilité).
- **Sortie** : il y était et n'y est plus (transfert ou disparition des exports, supposée = clôture).
- Les durées sont mesurées entre dates d'export, donc à la précision de la fréquence des exports.
  « ≥ » signale un CRM déjà présent au premier export.
- Un CRM présent dans les deux fichiers à la même date est classé « Les deux ».
