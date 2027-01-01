# Banc d'essai multijoueur V1 — Les Chroniques du Vieux Monde

Branche de test autonome. Les fiches, avatars et inventaires sont lus à partir
du dépôt, sans les modifier. Le serveur sert les fiches et l'API sur la même
origine. GitHub Pages reste en consultation statique.

## Lancer le banc

Sur le PC Linux, dans une copie séparée du dépôt sur la branche
`feat/table-bench-v1` :

```bash
python3 -m unittest discover -s table -v
python3 table/server.py --demo --host 0.0.0.0
```

Python 3.9 ou supérieur. Aucun paquet supplémentaire. Le port est 8765 par
défaut (modifiable par `--port 8766`). La scène du pont est déjà ouverte pour
les quatre personnages. Une base temporaire est automatiquement créée hors
du dépôt et supprimée à l'arrêt normal (Ctrl+C). Un redémarrage crée un
nouveau banc, avec de nouveaux codes. Aucune API IA n'est appelée.

Le terminal affiche un lien privé pour le MJ et un pour chacun des quatre
joueurs. Ouvrir le lien MJ sur le PC et transmettre chaque lien joueur sur
son appareil (ou ouvrir les cinq liens dans des onglets sur le même PC).
Chaque lien connecte uniquement le participant correspondant. Le code est
dans le fragment du lien, qui est retiré de l'adresse à l'ouverture.

Pour les téléphones : même Wi-Fi que le PC. Si l'adresse IP affichée n'est
pas celle du réseau familial (VPN, plusieurs cartes réseau), utiliser
`hostname -I` et remplacer l'adresse du lien, sans modifier le reste.
Si l'accès échoue, vérifier le pare-feu local, sans ouvrir de port sur la
box Internet. Le serveur HTTP est réservé à un réseau privé de confiance :
les liens et le trafic ne sont pas chiffrés. Ne jamais publier les liens.

Pour un essai sur un seul ordinateur, retirer `--host 0.0.0.0` : le serveur
écoute alors exclusivement sur 127.0.0.1.

## Scénario de validation (10 minutes)

| Test | Manipulation | Résultat attendu |
|---|---|---|
| 1 — Connexions | Ouvrir les quatre fiches et le pupitre MJ | Chacun voit sa fiche; le compteur indique 0/4. |
| 2 — Propositions | Lou clique sur une proposition; Gabin écrit une action libre | Le texte est modifiable; chacun ne voit que ses propres suggestions. |
| 3 — Intentions | Ben coche une arme compatible et choisit sa position; Yaya choisit « À couvert » | Les choix sont joints à l'action, sans modifier l'inventaire officiel. |
| 4 — Attente | Valider 3 actions, garder la quatrième en attente | MJ affiche 3/4; collecte impossible. |
| 5 — Correction | Le dernier valide, puis Lou corrige son action et la valide à nouveau | 4/4; pas de doublon. |
| 6 — Rechargement | Recharger la fiche de Lou | Action validée toujours disponible. |
| 7 — Collecte | MJ clique sur « Récupérer les actions validées » | Un lot JSON donne 4 actions avec textes, équipements et positions. Le tour est verrouillé. |
| 8 — Tour suivant | MJ copie le lot, ouvre une autre scène (éventuellement avec seulement 2 joueurs) | Compteur remis à zéro; seuls les participants sélectionnés peuvent agir. |

Les intentions de position et d'équipement sont déclaratives, pas des
décisions du MJ. Les joueurs peuvent corriger leurs actions jusqu'à la
collecte. Chaque joueur voit le compteur et sa propre action; le MJ reçoit
les textes des actions seulement à la collecte. Le compteur se synchronise
toutes les deux secondes, sans appel au moteur IA.

Le lot reste disponible jusqu'à l'ouverture du tour suivant. Copier le lot
avant cette ouverture si l'on souhaite en garder une trace. Ce prototype
n'enregistre pas encore un historique complet de campagne.

## Tests automatisés

`python3 -m unittest discover -s table -v` couvre les règles de collecte, la
persistance, la validation, les quatre envois concurrents, les autorisations,
les accès aux fichiers publics/privés et le tour suivant.

Un scénario navigateur facultatif est disponible avec Playwright et Chromium :
`python3 -m table.browser_bench`. Le moteur de jeu n'a pas besoin de ces
dépendances. Il faut un navigateur installé (ou préciser CHROMIUM_PATH).
Ce scénario ne remplace pas un test sur les téléphones physiques.

## Ce qui n'est pas encore actif

- Le micro est affiché mais désactivé : pas de SpeechRecognition navigateur
  susceptible de transmettre la voix à un service distant. La prochaine étape
  est la transcription sur le PC, puis HTTPS privé pour les microphones mobiles.
- Les suggestions du banc sont fixes; les suivantes sont saisies par le MJ.
- Le calcul des jets, la résolution, la narration, les voix, les sons et les
  mises à jour de la mémoire ne sont pas encore raccordés.

## Future interface du moteur MJ

Routes authentifiées par code Bearer :
GET /api/state, POST /api/round, POST /api/action, POST /api/collect.

Un seul lot après la validation de tous les joueurs : le futur adaptateur
serveur transmettra les données utiles au moteur MJ à distance ou local. Les
clés API, l'état de jeu, la transcription et les médias restent sur le PC.
Les suggestions ne sont pas des décisions du MJ. La résolution et la
difficulté des actions seront ajoutées dans un module distinct.

Pour un test persistant sans scénario préchargé, omettre `--demo` et choisir
`--db ~/.jdr-table.sqlite3`. Ne pas utiliser cette base pour le banc fictif.
