# TP WebSocket – Sondage en direct

Dépôt : https://github.com/mohed-abbas/websocket-tp

## Lancement

```bash
docker compose up --build -d
```

- Participants : http://localhost:3000
- Animateur : http://localhost:3000/admin.html
- Token animateur de test : `animateur-secret` (variable `ADMIN_TOKEN`, voir `.env.example`)

## Événements socket.io

Les réponses passent par un ack : `{ ok: true, data }` ou `{ ok: false, error }`.

**Namespace `/`** (connexion avec `auth: { pseudo }`)

| Événement | Sens | Données |
| --- | --- | --- |
| `session:welcome` | serveur → client | `{ pseudo, rooms }` |
| `room:join` | client → serveur | `room` + ack |
| `room:leave` | client → serveur | ack |
| `room:members` | serveur → salle | `{ room, members }` |
| `poll:state` | serveur → client | `{ poll, results, totalVotes }` ou `null` |
| `poll:opened` | serveur → salle | `{ poll, results, totalVotes }` |
| `poll:vote` | client → serveur | `{ pollId, choice }` + ack |
| `poll:results` | serveur → salle | `{ pollId, results, totalVotes }` |
| `poll:closed` | serveur → salle | `{ poll, results, totalVotes }` |

**Namespace `/admin`** (connexion avec `auth: { token }`)

| Événement | Sens | Données |
| --- | --- | --- |
| `admin:rooms` | serveur → animateur | `[{ room, current }]` |
| `poll:open` | client → serveur | `{ room, question, choices }` + ack |
| `poll:close` | client → serveur | `room` + ack |

## Avancement

- Fait : F1 à F10
- Non fait : B1, B2, B3, B4
