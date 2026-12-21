# Table de jeu V1 (prototype local)

Le module ne modifie ni personnages.json, ni les fichiers d'avatars. Le serveur
sert les fiches et l'API sur la même origine. GitHub Pages reste statique et
ne peut pas exécuter ce serveur Python.

## Démarrer depuis le PC

```bash
python -m unittest table.test_server -v
python table/server.py --host 0.0.0.0
```

Python 3.9 ou supérieur. Aucun paquet supplémentaire.
Le serveur affiche les cinq codes privés (MJ, Lou, Gabin, Yaya, Ben).
La base SQLite est créée dans ~/.jdr-table.sqlite3, hors du dépôt.
Ne pas publier les codes ni exposer ce serveur HTTP sur Internet.

Sur le PC : http://localhost:8765/?mj=1
Sur le réseau familial de confiance : http://ADRESSE_IP_DU_PC:8765/?perso=lou
(remplacer lou par ben, gabin ou yaya). L'adresse IP peut être obtenue avec
hostname -I. Utiliser l'adresse du réseau Wi-Fi local, pas celle d'un VPN.

## Déroulement

1. Le MJ se connecte avec son code, choisit les participants et renseigne la
   scène ainsi que les suggestions facultatives, une par ligne et par joueur.
2. Chaque joueur se connecte avec son propre code, saisit ou dicte son action,
   ou choisit une suggestion. Il relit et valide. L'équipement coché est joint
   au même envoi comme intention, sans modifier l'inventaire officiel.
3. Le compteur se synchronise toutes les deux secondes. Les joueurs peuvent
   corriger leur action jusqu'à la collecte. Les autres actions restent privées.
4. Le bouton de collecte n'est disponible qu'une fois toutes les actions
   reçues. Le serveur verrouille le tour et fournit au MJ un lot JSON.
5. Le MJ peut copier ce lot dans son outil de narration. Un nouveau tour est
   ouvert manuellement après résolution. V1 conserve le tour courant, pas un
   historique complet : copier le lot avant d'ouvrir le tour suivant.

## Micro et réseau

La dictée utilise la reconnaissance vocale du navigateur si disponible, en
français. Elle peut dépendre d'un service du navigateur et d'une connexion
Internet. Elle peut être bloquée sur HTTP hors localhost, notamment sur
mobile. Pour un déploiement durable, configurer HTTPS avec un certificat
reconnu par les appareils (ou un hébergement HTTPS). La dictée du clavier
reste une solution de repli. Aucun enregistrement audio n'est stocké par
notre serveur.

## API et narration : prochaine étape

Les routes actuelles sont GET /api/state, POST /api/round, POST /api/action,
POST /api/collect, authentifiées par code Bearer. Le lot verrouillé est le
point d'entrée de la future orchestration. Aucune API IA externe n'est appelée
dans cette V1. Prévoir un adaptateur serveur configurable (modèle local ou
service distant), génération de propositions selon la scène et les fiches,
résolution selon les règles et jets, narration, synthèse vocale et événements
sonores. Les clés des services distants resteront sur le serveur, jamais dans
le JavaScript ni GitHub. Les propositions ne sont pas des décisions du MJ.
