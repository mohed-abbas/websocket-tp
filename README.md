# Sondage en direct — TP noté 2 (WebSocket / socket.io)

Outil de sondages en direct pour un salon de conférences à plusieurs salles : un animateur ouvre une question à choix dans une salle, les participants présents votent et tout le monde voit les résultats évoluer sans rechargement.

**Dépôt Git :** <https://github.com/mohed-abbas/websocket-tp>

## Lancement

Seul Docker est nécessaire :

```bash
docker compose up --build -d
```

- Client (participants) : <http://localhost:3000>
- Client (animateur) : <http://localhost:3000/admin.html>
- Serveur socket.io : <http://localhost:3001> (santé : `/health`)

Arrêt : `docker compose down`.

### Développement sans Docker (optionnel)

```bash
cd server && npm install && ADMIN_TOKEN=animateur-secret npm run dev   # tsx watch src/server.ts
```

Le client est un dossier statique (`client/public`) : en développement, il faut un serveur qui relaie `/socket.io/` vers le port 3001, comme le fait nginx dans Docker.

### Token animateur

**Token de test : `animateur-secret`**

Le serveur lit le token dans la variable d'environnement `ADMIN_TOKEN`. Sans fichier `.env`, `docker compose` utilise `animateur-secret` par défaut. Pour le changer : `cp .env.example .env`, puis modifiez `ADMIN_TOKEN`.

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `ADMIN_TOKEN` | Token de l'espace animateur | `animateur-secret` |
| `CLIENT_ORIGIN` | Origine CORS autorisée | `http://localhost:3000` |

## Architecture

```
.
├── docker-compose.yml
├── .env.example
├── server/                 Node 22 · Express 5 · TypeScript · socket.io
│   ├── Dockerfile
│   └── src/
│       ├── types.ts        Participant, Poll, Vote (imposés) + types des événements
│       └── server.ts       Express + socket.io : namespaces "/" et "/admin", middlewares, rooms
└── client/                 Application séparée, servie par son propre serveur nginx
    ├── Dockerfile
    ├── nginx.conf          Sert les pages et relaie /socket.io/ vers le serveur (WebSocket)
    └── public/
        ├── index.html + participant.js   Page participant
        ├── admin.html + admin.js         Page animateur
        └── shared.js, style.css
```

- **Temps réel uniquement via socket.io**, transport forcé à `websocket` côté client **et** serveur (aucun SSE, polling ni long polling).
- Le client nginx relaie `/socket.io/` vers le conteneur `server` : le navigateur parle à une seule origine (`localhost:3000`).
- Les événements sont typés côté serveur (`Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>`) et le code n'utilise aucun `any`.
- Notions du cours utilisées : accusés de réception (acks), `io.to(room).emit` et `socket.join` / `socket.leave` pour les salles, namespace `/admin`, middlewares `io.use` / `admin.use` sur `socket.handshake.auth`, erreurs reçues dans `connect_error`.
- Les données restent en mémoire (perdues au redémarrage du serveur).
- Le salon compte 3 salles : `Amphi A`, `Amphi B`, `Amphi C`.

## Événements socket.io

Les réponses directes passent par un **accusé de réception (ack)** au format :

```ts
type Ack<T> = { ok: true; data: T } | { ok: false; error: string };
```

### Namespace `/` (participants)

Handshake : `io({ auth: { pseudo } })`. Un middleware refuse la connexion si le pseudo est absent, vide, trop long (> 20) ou déjà pris par un participant connecté. Le navigateur reçoit la raison dans `connect_error` (`err.message`).

| Événement | Sens | Données | Réponse / effet |
| --- | --- | --- | --- |
| `session:welcome` | serveur → client | `{ pseudo, rooms: string[] }` | Envoyé à la connexion acceptée, avec la liste des salles. |
| `room:join` | client → serveur | `room: string` + ack | Ack `{ ok, data: { room } }` ou `Salle inconnue.`. Quitte l'ancienne salle, rejoint la nouvelle, puis envoie `room:members` et `poll:state`. |
| `room:leave` | client → serveur | ack | Ack `{ ok, data: null }` ou `Vous n'êtes dans aucune salle.` |
| `room:members` | serveur → salle | `{ room, members: string[] }` | Liste des présents, renvoyée à chaque arrivée, départ ou déconnexion. |
| `poll:state` | serveur → client | `{ poll, results, totalVotes } \| null` | Envoyé à l'arrivée dans une salle : sondage ouvert (ou dernier clos) avec les résultats actuels. |
| `poll:opened` | serveur → salle | `{ poll, results, totalVotes }` | Nouveau sondage ouvert dans la salle. |
| `poll:vote` | client → serveur | `{ pollId: number, choice: string }` + ack | Ack `{ ok, data: { choice } }` ou refus : `Sondage inconnu.`, `Vous n'êtes pas dans la salle de ce sondage.`, `Le sondage est clos.`, `Choix inconnu.`, `Vous avez déjà voté pour ce sondage.` |
| `poll:results` | serveur → salle | `{ pollId, results: Record<choix, nombre>, totalVotes }` | Envoyé après chaque vote accepté, uniquement à la salle du sondage. |
| `poll:closed` | serveur → salle | `{ poll, results, totalVotes }` | Résultats finaux, qui restent affichés. |

### Namespace `/admin` (animateur)

Handshake : `io("/admin", { auth: { token } })`. Un middleware compare `token` à `process.env.ADMIN_TOKEN`. En cas de refus, `connect_error` contient `Token animateur invalide.`, et la page l'affiche.

| Événement | Sens | Données | Réponse / effet |
| --- | --- | --- | --- |
| `admin:rooms` | serveur → animateurs | `RoomState[]` = `{ room, current: { poll, results, totalVotes } \| null }[]` | Envoyé à la connexion, puis à chaque ouverture, vote et clôture : résultats en direct chez l'animateur (F9). |
| `poll:open` | client → serveur | `{ room, question, choices: string[] }` + ack | Ack `{ ok, data: { poll } }` ou refus : salle inconnue, question vide, moins de 2 ou plus de 4 choix, choix en double, sondage déjà ouvert dans la salle. |
| `poll:close` | client → serveur | `room: string` + ack | Ack `{ ok, data: { poll } }` ou `Aucun sondage ouvert dans « … ».`. La salle reçoit `poll:closed`. |

## Exigences

| # | Exigence | État |
| --- | --- | --- |
| F1 | Pseudo contrôlé au handshake, raison du refus affichée | ✅ Terminé |
| F2 | Au moins 3 salles, changement de salle, une seule salle à la fois | ✅ Terminé |
| F3 | Liste des présents à jour (arrivée, départ, déconnexion) | ✅ Terminé |
| F4 | Espace animateur séparé, token lu dans `ADMIN_TOKEN`, refus affiché | ✅ Terminé |
| F5 | Ouverture avec 2 à 4 choix, confirmation ou refus motivé | ✅ Terminé |
| F6 | Clôture : plus de votes, résultats finaux envoyés à la salle | ✅ Terminé |
| F7 | Sondage reçu à l'ouverture et à l'arrivée dans la salle, avec résultats | ✅ Terminé |
| F8 | Vote validé par le serveur, réponse directe par ack | ✅ Terminé |
| F9 | Résultats en direct pour la salle et l'animateur uniquement | ✅ Terminé |
| F10 | Un vote par pseudo et par sondage, même après reconnexion | ✅ Terminé |
| B1 | Retour automatique dans la salle après une coupure réseau | ❌ Non fait |
| B2 | Durée du sondage et clôture automatique | ❌ Non fait |
| B3 | Présents et votants par salle chez l'animateur | ❌ Non fait |
| B4 | Message privé de l'animateur à un participant | ❌ Non fait |

Terminé : F1 à F10. Non terminé : les bonus B1 à B4.

## Tester rapidement

1. Ouvrir <http://localhost:3000/admin.html> et saisir le token `animateur-secret`.
2. Ouvrir <http://localhost:3000> dans deux onglets (dont un en navigation privée) avec deux pseudos différents.
3. Rejoindre `Amphi A` dans les deux onglets, ouvrir un sondage dans `Amphi A` côté animateur, voter, puis clore.
4. Reprendre un pseudo déjà connecté : la connexion est refusée et la raison s'affiche.
5. Se déconnecter (« Quitter »), revenir avec le même pseudo et revoter : le vote est refusé (déjà voté).
