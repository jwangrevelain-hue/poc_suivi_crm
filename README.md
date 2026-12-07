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

Le bouton **Données d'exemple** génère aussi un jeu aléatoire sans aucun fichier. S'il n'y a pas encore de vrais
exports, ces données sont gardées après rechargement (pour tester les connexions RM) ; le premier vrai import
les remplace, avec les notes de suivi saisies dessus. Si de vrais exports sont déjà chargés, elles ne sont
qu'affichées, jamais enregistrées par-dessus.

## Suivi client (contacts et notes)

- Dans le tableau des CRM, le bouton **Contacté** enregistre « client contacté » à la date du jour
  (un seul contact sans note par jour). Les colonnes **Dernier contact** et **Notes** résument le suivi.
- Dans la fiche d'un CRM (clic sur la ligne), la zone **Suivi client** permet d'ajouter une note, ou de
  noter un contact avec une note jointe, à la date du jour ou à une autre date passée (champ **Date**),
  et affiche tout l'historique (date, action, auteur).
- La **chronologie** en haut de la fiche est proportionnelle au temps : couleur = responsabilité entre deux
  exports, **trait vert** = contact client, **trait gris** = note (survoler un trait affiche la date et la note).
  Chacun peut supprimer ses propres entrées (l'admin toutes), avec une confirmation.
- Le suivi est rattaché au **n° de CRM** et enregistré dans le navigateur à part des exports : il reste
  lié au CRM quand on importe de nouveaux exports, et « Tout effacer » ne le supprime pas.
- **Tableau de suivi (Excel)** télécharge un grand tableau : onglet *Suivi CRM* (une ligne par CRM avec
  dernier contact, nombre de contacts et de notes, dernière note, historique) et onglet *Journal*
  (une ligne par action). **Importer un suivi** relit ce fichier et ajoute ce qui manque, sans doublons :
  on peut garder un seul fichier de suivi, le passer d'un poste à l'autre, ou ajouter des lignes à la
  main dans le Journal (Date, N° CRM, Action « Client contacté » ou « Note », Note, Auteur).
  Un RM n'exporte et n'importe que ses propres CRM.
- La sauvegarde `.json` contient aussi le suivi.

## Exporter les stats dans Excel

Le bouton **Exporter les stats (Excel)** (barre de filtres) télécharge un classeur `stats-crm-AAAA-MM-JJ.xlsx`
calculé sur la vue affichée (périmètre, période, filtres ; un RM n'exporte que ses CRM).
Chaque onglet est un vrai tableau Excel (filtres, lignes alternées, en-tête figé) :

| Onglet | Contenu |
|---|---|
| Synthèse | chiffres clés : stock, entrées, sorties, durées, retards, transferts, + périmètre, période et filtres utilisés |
| Évolution | une ligne par date d'export : stock RM / Compliance, entrées, sorties, CRM en retard |
| Par RM, Par équipe, Par type | par groupe : CRM vus, stock, retards (nombre, part, moyenne), entrées, sorties, durée moyenne |
| Détail CRM | tous les CRM de la période avec tous les champs, responsabilité actuelle, durée, transferts, retard |
| Mouvements | toutes les entrées, sorties et transferts détectés entre deux exports |

## Accès par RM (test)

À l'ouverture, un écran de connexion demande un profil et un mot de passe.

- **Admin** : mot de passe par défaut `admin`. Voit tout, importe les exports et gère les accès dans
  **Exports chargés → Accès RM (mots de passe)**, où il peut aussi changer son propre mot de passe.
- **RM** : la liste des profils vient de la colonne RM des exports. Par défaut, le mot de passe d'un RM
  est son nom (majuscules, accents et ponctuation ignorés : « A. Martin » ou « amartin »). L'admin peut
  le personnaliser ; vider le champ remet le nom. Un RM ne voit que ses CRM (RM actuel du CRM) et n'a
  pas accès à l'import.

C'est un **simple filtre d'affichage** : les données de tous les RM restent dans le navigateur
(IndexedDB) et les mots de passe sont stockés en clair dans le `localStorage`. Suffisant pour une démo,
pas pour protéger des données réelles.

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

Les fichiers d'exemple ont en plus une colonne **Retard (jours)** calculée par Excel :
`=SI(échéance vide ; "" ; MAX(0 ; date de l'export − échéance))`, en rouge quand elle est positive.
La date de référence est celle de l'export (pas la date du jour), pour qu'un ancien export garde le
retard constaté ce jour-là. Le dashboard ignore cette colonne et recalcule le retard lui-même.

Pour ajouter la même colonne à de **vrais exports** : les déposer dans `data/` puis lancer

```bash
python scripts/ajouter_retard.py                 # tous les .xlsx de data/ (hors data/exemple/)
python scripts/ajouter_retard.py chemin/vers/export_rm_2026-12-07.xlsx   # ou des fichiers / dossiers précis
python scripts/ajouter_retard.py --copie ...      # écrit export_..._retard.xlsx sans toucher l'original
```

Le script repère tout seul la ligne d'en-tête et la colonne d'échéance, lit la date de l'export dans le nom
du fichier, convertit en dates les échéances saisies comme du texte, et peut être relancé sans dupliquer
la colonne. Le fichier doit être fermé dans Excel pendant le traitement. Format `.xls` non pris en charge.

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
- **Retard** d'un CRM : nombre de jours entre son échéance et la dernière date d'export de la période affichée,
  s'il est encore dans les exports (sinon 0). Le curseur **Retard (jours)** de la barre de filtres garde les CRM
  dont le retard est entre ses deux bornes ; poignée haute tout à droite = « et plus ». Ses bornes vont de 0 au
  plus gros retard de la période et s'ajustent quand on change les dates.
