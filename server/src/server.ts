import http from "node:http";
import express from "express";
import cors from "cors";
import { Server, Socket } from "socket.io";
import type {
  Ack,
  ClientToServerEvents,
  InterServerEvents,
  Participant,
  Poll,
  PollResults,
  Results,
  RoomState,
  ServerToClientEvents,
  SocketData,
  Vote,
} from "./types";

const PORT = Number(process.env.PORT ?? 3001);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";

const ROOMS: string[] = ["Amphi A", "Amphi B", "Amphi C"];
const PSEUDO_MAX = 20;

// ---------------------------------------------------------------------------
// Données en mémoire
// ---------------------------------------------------------------------------

const participants = new Map<string, Participant>(); // clé : pseudo
const polls: Poll[] = [];
const votes: Vote[] = [];
let nextPollId = 1;

// ---------------------------------------------------------------------------
// Serveur Express + socket.io
// ---------------------------------------------------------------------------

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", rooms: ROOMS });
});

const server = http.createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(server, {
  cors: { origin: CLIENT_ORIGIN },
  transports: ["websocket"], // ni polling ni long polling
});

const admin = io.of("/admin");

type ParticipantSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

// ---------------------------------------------------------------------------
// Fonctions utilitaires
// ---------------------------------------------------------------------------

/** Renvoie l'ack du client, ou une fonction vide s'il n'en a pas envoyé. */
function reply<T>(ack: unknown): (res: Ack<T>) => void {
  return typeof ack === "function" ? (ack as (res: Ack<T>) => void) : () => undefined;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function membersOf(room: string): string[] {
  return [...participants.values()]
    .filter((p) => p.room === room)
    .map((p) => p.pseudo)
    .sort((a, b) => a.localeCompare(b));
}

/** Sondage ouvert d'une salle, s'il existe. */
function openPollOf(room: string): Poll | undefined {
  return polls.find((p) => p.room === room && p.open);
}

/** Sondage affiché dans une salle : l'ouvert, sinon le dernier clos. */
function currentPollOf(room: string): Poll | undefined {
  return openPollOf(room) ?? [...polls].reverse().find((p) => p.room === room);
}

function resultsOf(poll: Poll): Results {
  const results: Results = {};
  for (const choice of poll.choices) results[choice] = 0;
  for (const vote of votes) {
    if (vote.pollId === poll.id) results[vote.choice] = (results[vote.choice] ?? 0) + 1;
  }
  return results;
}

function stateOf(poll: Poll): PollResults {
  return {
    poll,
    results: resultsOf(poll),
    totalVotes: votes.filter((v) => v.pollId === poll.id).length,
  };
}

function roomsState(): RoomState[] {
  return ROOMS.map((room) => {
    const poll = currentPollOf(room);
    return { room, current: poll ? stateOf(poll) : null };
  });
}

/** F3 : la salle reçoit la liste à jour de ses présents. */
function sendMembers(room: string): void {
  io.to(room).emit("room:members", { room, members: membersOf(room) });
}

/** L'animateur reçoit l'état de toutes les salles. */
function sendAdminRooms(): void {
  admin.emit("admin:rooms", roomsState());
}

function leaveRoom(socket: ParticipantSocket, participant: Participant): void {
  const previous = participant.room;
  if (!previous) return;
  socket.leave(previous);
  participant.room = null;
  sendMembers(previous);
}

function joinRoom(socket: ParticipantSocket, participant: Participant, room: string): void {
  if (participant.room !== room) {
    leaveRoom(socket, participant); // jamais dans deux salles à la fois
    socket.join(room);
    participant.room = room;
    sendMembers(room);
  }
  // F7 : le nouvel arrivant reçoit tout de suite le sondage et les résultats actuels
  const poll = currentPollOf(room);
  socket.emit("poll:state", poll ? stateOf(poll) : null);
}

// ---------------------------------------------------------------------------
// Namespace "/" : participants
// ---------------------------------------------------------------------------

// F1 : middleware de pseudo, exécuté au handshake
io.use((socket, next) => {
  const pseudo: unknown = socket.handshake.auth.pseudo;

  if (typeof pseudo !== "string" || pseudo.trim() === "") {
    return next(new Error("Le pseudo est obligatoire."));
  }
  const clean = pseudo.trim();
  if (clean.length > PSEUDO_MAX) {
    return next(new Error(`Le pseudo ne doit pas dépasser ${PSEUDO_MAX} caractères.`));
  }
  if (participants.has(clean)) {
    return next(new Error(`Le pseudo « ${clean} » est déjà pris.`));
  }

  socket.data.pseudo = clean;
  next();
});

io.on("connection", (socket) => {
  const { pseudo } = socket.data;
  const participant: Participant = { pseudo, room: null };
  participants.set(pseudo, participant);
  console.log("Connecté :", pseudo, socket.id);

  socket.emit("session:welcome", { pseudo, rooms: ROOMS });

  // F2 : rejoindre ou changer de salle
  socket.on("room:join", (room, ack) => {
    const respond = reply<{ room: string }>(ack);
    if (typeof room !== "string" || !ROOMS.includes(room)) {
      return respond({ ok: false, error: "Salle inconnue." });
    }
    // L'ack part d'abord : le client connaît sa salle avant de recevoir présents et sondage.
    respond({ ok: true, data: { room } });
    joinRoom(socket, participant, room);
  });

  socket.on("room:leave", (ack) => {
    const respond = reply<null>(ack);
    if (!participant.room) return respond({ ok: false, error: "Vous n'êtes dans aucune salle." });
    leaveRoom(socket, participant);
    respond({ ok: true, data: null });
  });

  // F8 : le serveur valide le vote et répond directement par l'ack
  socket.on("poll:vote", (payload, ack) => {
    const respond = reply<{ choice: string }>(ack);
    if (typeof payload !== "object" || payload === null) {
      return respond({ ok: false, error: "Vote invalide." });
    }
    const { pollId, choice } = payload;
    const poll = polls.find((p) => p.id === pollId);
    if (!poll) return respond({ ok: false, error: "Sondage inconnu." });
    if (participant.room !== poll.room) {
      return respond({ ok: false, error: "Vous n'êtes pas dans la salle de ce sondage." });
    }
    if (!poll.open) return respond({ ok: false, error: "Le sondage est clos." });
    if (typeof choice !== "string" || !poll.choices.includes(choice)) {
      return respond({ ok: false, error: "Choix inconnu." });
    }
    // F10 : les votes sont gardés par pseudo, même après une déconnexion
    if (votes.some((v) => v.pollId === poll.id && v.pseudo === pseudo)) {
      return respond({ ok: false, error: "Vous avez déjà voté pour ce sondage." });
    }

    votes.push({ pollId: poll.id, pseudo, choice });
    respond({ ok: true, data: { choice } });

    // F9 : seulement la salle concernée et l'animateur
    const state = stateOf(poll);
    io.to(poll.room).emit("poll:results", {
      pollId: poll.id,
      results: state.results,
      totalVotes: state.totalVotes,
    });
    sendAdminRooms();
  });

  socket.on("disconnect", () => {
    console.log("Parti :", pseudo, socket.id);
    const room = participant.room;
    participants.delete(pseudo);
    if (room) sendMembers(room); // F3 : départ visible des autres
  });
});

// ---------------------------------------------------------------------------
// Namespace "/admin" : animateur
// ---------------------------------------------------------------------------

// F4 : middleware qui vérifie le token animateur
admin.use((socket, next) => {
  const token: unknown = socket.handshake.auth.token;
  if (ADMIN_TOKEN === "" || token !== ADMIN_TOKEN) {
    return next(new Error("Token animateur invalide."));
  }
  next();
});

admin.on("connection", (socket) => {
  console.log("Animateur connecté :", socket.id);
  socket.emit("admin:rooms", roomsState());

  // F5 : ouverture d'un sondage
  socket.on("poll:open", (payload, ack) => {
    const respond = reply<{ poll: Poll }>(ack);
    if (typeof payload !== "object" || payload === null) {
      return respond({ ok: false, error: "Sondage invalide." });
    }
    const { room, question, choices } = payload;

    if (typeof room !== "string" || !ROOMS.includes(room)) {
      return respond({ ok: false, error: "Salle inconnue." });
    }
    if (!isNonEmptyString(question)) {
      return respond({ ok: false, error: "La question est obligatoire." });
    }
    if (!Array.isArray(choices) || !choices.every((c) => typeof c === "string")) {
      return respond({ ok: false, error: "Les choix sont invalides." });
    }
    const cleanChoices = choices.map((c) => c.trim()).filter((c) => c !== "");
    if (cleanChoices.length < 2 || cleanChoices.length > 4) {
      return respond({ ok: false, error: "Il faut entre 2 et 4 choix non vides." });
    }
    if (new Set(cleanChoices).size !== cleanChoices.length) {
      return respond({ ok: false, error: "Les choix doivent être différents." });
    }
    if (openPollOf(room)) {
      return respond({ ok: false, error: `Un sondage est déjà ouvert dans « ${room} ».` });
    }

    const poll: Poll = {
      id: nextPollId++,
      room,
      question: question.trim(),
      choices: cleanChoices,
      open: true,
    };
    polls.push(poll);

    respond({ ok: true, data: { poll } });
    // F7 : la salle reçoit le sondage dès son ouverture
    io.to(room).emit("poll:opened", stateOf(poll));
    sendAdminRooms();
  });

  // F6 : clôture
  socket.on("poll:close", (room, ack) => {
    const respond = reply<{ poll: Poll }>(ack);
    if (typeof room !== "string" || !ROOMS.includes(room)) {
      return respond({ ok: false, error: "Salle inconnue." });
    }
    const poll = openPollOf(room);
    if (!poll) return respond({ ok: false, error: `Aucun sondage ouvert dans « ${room} ».` });

    poll.open = false;
    respond({ ok: true, data: { poll } });
    io.to(room).emit("poll:closed", stateOf(poll));
    sendAdminRooms();
  });

  socket.on("disconnect", () => {
    console.log("Animateur parti :", socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Serveur prêt sur http://localhost:${PORT}`);
  if (ADMIN_TOKEN === "") console.warn("ADMIN_TOKEN absent : l'espace animateur refusera tout le monde.");
});
