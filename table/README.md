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

## Activer le micro local (facultatif)

Arrêter l'ancien serveur avec Ctrl+C. Depuis la copie de test :

```bash
git pull --ff-only
bash table/start_voice.sh
```

Le script crée un environnement Python isolé, installe Faster-Whisper si
nécessaire, initialise un certificat HTTPS privé et démarre la même table
sur le port 8766. Au premier lancement, le modèle Whisper small multilingue
est téléchargé. Ensuite, le traitement reste local. CPU INT8 par défaut pour
ne pas occuper le GPU utilisé par AvatarFactory. Aucun enregistrement audio
n'est écrit dans la base ni envoyé à un service externe. Les fichiers de la
campagne ne sont pas modifiés.

### Unique manipulation de sécurité

Pour autoriser le micro d'un téléphone, son navigateur doit reconnaître le
certificat HTTPS. Le serveur affiche le chemin du certificat d'autorité public :

`~/.local/share/jdr-table/tls/JDR-local.crt`

Transférer seulement ce fichier sur le téléphone, par USB ou par un moyen
de transfert de confiance. Dans les paramètres Android, rechercher
« Installer un certificat » puis choisir « Certificat d'autorité de
certification / CA » et ce fichier; le chemin exact varie selon Android
et MIUI. Sur le PC, importer également ce certificat dans les autorités
du navigateur utilisé pour consulter la table. Le certificat doit provenir
de ton PC et seulement de lui. **Ne jamais partager ca.key** ni les liens
privés. Retirer cette autorité de confiance des appareils si le projet est
abandonné. Cette autorité est réutilisée lors des prochains démarrages, y
compris si l'adresse IP du PC change; le certificat serveur est régénéré.

Ouvrir les nouveaux liens HTTPS. Sur la fiche, appuyer sur « Dicter »,
autoriser le micro, parler puis appuyer sur « Arrêter ». Après transcription,
le texte est ajouté au brouillon. Relire, corriger, valider. La durée est
limitée à 30 secondes par enregistrement. La transcription ne valide jamais
automatiquement l'action. Si le tour change, le résultat retardé est ignoré.

Si le PC possède plusieurs interfaces, choisir son adresse Wi-Fi avec
`bash table/start_voice.sh --lan-ip 192.168.X.Y`. Utiliser une adresse privée
réelle du PC, pas une adresse inventée. Pour un port différent, ajouter
`--port 8767`. N'ouvrir aucun port sur la box. Le service reste strictement
réservé au réseau familial.

Le mode sans micro fonctionne toujours avec `python3 table/server.py --demo
--host 0.0.0.0 --port 8766`. La dictée ne suppose aucun service vocal distant.
Le mode GPU (facultatif) demande des bibliothèques CUDA/cuDNN compatibles,
et peut être testé ultérieurement avec `--voice-device cuda`.

Les tests HTTPS de la dictée utilisent un moteur factice et vérifient que
les autres joueurs peuvent continuer pendant la transcription. La précision,
la latence et la compatibilité des micros doivent être mesurées sur le PC
et les téléphones.

## Ce qui n'est pas encore actif

- Suggestions IA (les propositions du banc sont fixes; les suivantes sont
  saisies par le MJ).
- Calcul des jets, résolution, narration, voix de synthèse, sons et mémoire.

## Future interface du moteur MJ

Routes authentifiées par code Bearer :
GET /api/state, POST /api/round, POST /api/action, POST /api/collect.
POST /api/transcribe reçoit un enregistrement audio (HTTPS uniquement) et
renvoie le texte au joueur sans valider l'action.

Un seul lot après la validation de tous les joueurs : le futur adaptateur
serveur transmettra les données utiles au moteur MJ à distance ou local. Les
clés API, l'état de jeu, la transcription et les médias restent sur le PC.
Les suggestions ne sont pas des décisions du MJ. La résolution et la
difficulté des actions seront ajoutées dans un module distinct.

Pour un test persistant sans scénario préchargé, omettre `--demo` et choisir
`--db ~/.jdr-table.sqlite3`. Ne pas utiliser cette base pour le banc fictif.
