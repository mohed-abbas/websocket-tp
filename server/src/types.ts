// Types imposés par le cahier des charges
export type Participant = {
  pseudo: string;
  room: string | null;
};

export type Poll = {
  id: number;
  room: string;
  question: string;
  choices: string[];
  open: boolean;
};

export type Vote = {
  pollId: Poll["id"];
  pseudo: Participant["pseudo"];
  choice: string;
};

// Types utilisés par les événements socket.io
export type Results = Record<string, number>;

export type PollResults = {
  poll: Poll;
  results: Results;
  totalVotes: number;
};

export type RoomState = {
  room: string;
  current: PollResults | null;
};

// Réponse renvoyée par les accusés de réception (acks)
export type Ack<T = null> = { ok: true; data: T } | { ok: false; error: string };

export interface ClientToServerEvents {
  // namespace "/" : participants
  "room:join": (room: string, ack: (res: Ack<{ room: string }>) => void) => void;
  "room:leave": (ack: (res: Ack) => void) => void;
  "poll:vote": (
    payload: { pollId: number; choice: string },
    ack: (res: Ack<{ choice: string }>) => void,
  ) => void;
  // namespace "/admin" : animateur
  "poll:open": (
    payload: { room: string; question: string; choices: string[] },
    ack: (res: Ack<{ poll: Poll }>) => void,
  ) => void;
  "poll:close": (room: string, ack: (res: Ack<{ poll: Poll }>) => void) => void;
}

export interface ServerToClientEvents {
  // namespace "/" : participants
  "session:welcome": (data: { pseudo: string; rooms: string[] }) => void;
  "room:members": (data: { room: string; members: string[] }) => void;
  "poll:state": (state: PollResults | null) => void;
  "poll:opened": (state: PollResults) => void;
  "poll:results": (data: { pollId: number; results: Results; totalVotes: number }) => void;
  "poll:closed": (state: PollResults) => void;
  // namespace "/admin" : animateur
  "admin:rooms": (rooms: RoomState[]) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  pseudo: string;
}
