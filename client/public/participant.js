/* global io, h, renderResults, showFlash */

const $ = (id) => document.getElementById(id);

let socket = null;
let rooms = [];
let currentRoom = null;
let members = [];
let poll = null; // { poll, results, totalVotes, myVote }

// ---------------------------------------------------------------------------
// Connexion (F1)
// ---------------------------------------------------------------------------

$("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  connect($("pseudo").value);
});

$("logout").addEventListener("click", () => {
  if (socket) socket.disconnect();
  socket = null;
  resetState();
  showLogin();
});

function connect(pseudo) {
  if (socket) socket.disconnect();
  $("login-error").replaceChildren();

  socket = io({
    transports: ["websocket"],
    auth: { pseudo },
  });

  socket.on("connect", () => {
    $("offline").classList.add("hidden");
  });

  socket.on("connect_error", (err) => {
    if (socket.active) {
      // Coupure temporaire : socket.io retente seul.
      $("offline").classList.remove("hidden");
      return;
    }
    // Refus du serveur (middleware) : on affiche la raison.
    socket = null;
    resetState();
    showLogin();
    $("login-error").replaceChildren(h("div", { class: "flash error", role: "alert" }, err.message));
  });

  socket.on("disconnect", (reason) => {
    if (reason !== "io client disconnect") $("offline").classList.remove("hidden");
  });

  socket.on("session:welcome", (data) => {
    $("me").textContent = data.pseudo;
    rooms = data.rooms;
    currentRoom = null;
    members = [];
    poll = null;
    showApp();
    render();
  });

  // F3
  socket.on("room:members", (data) => {
    if (data.room !== currentRoom) return;
    members = data.members;
    renderMembers();
  });

  // F7 : état du sondage à l'arrivée dans une salle
  socket.on("poll:state", (view) => {
    poll = view ? { ...view, myVote: null } : null;
    renderPoll();
  });

  socket.on("poll:opened", (view) => {
    if (view.poll.room !== currentRoom) return;
    poll = { ...view, myVote: null };
    renderPoll();
    showFlash($("flash"), "Nouveau sondage ouvert !", "info");
  });

  // F9
  socket.on("poll:results", (data) => {
    if (!poll || poll.poll.id !== data.pollId) return;
    poll.results = data.results;
    poll.totalVotes = data.totalVotes;
    renderPoll();
  });

  // F6
  socket.on("poll:closed", (view) => {
    if (view.poll.room !== currentRoom) return;
    poll = { ...view, myVote: poll && poll.poll.id === view.poll.id ? poll.myVote : null };
    renderPoll();
    showFlash($("flash"), "Le sondage est clos : voici les résultats finaux.", "info");
  });
}

// ---------------------------------------------------------------------------
// Salles (F2)
// ---------------------------------------------------------------------------

function joinRoom(room) {
  socket.emit("room:join", room, (res) => {
    if (!res.ok) return showFlash($("flash"), res.error, "error");
    currentRoom = res.data.room;
    render();
  });
}

$("leave").addEventListener("click", () => {
  socket.emit("room:leave", (res) => {
    if (!res.ok) return showFlash($("flash"), res.error, "error");
    currentRoom = null;
    members = [];
    poll = null;
    render();
  });
});

// ---------------------------------------------------------------------------
// Vote (F8)
// ---------------------------------------------------------------------------

function vote(choice) {
  if (!poll) return;
  socket.emit("poll:vote", { pollId: poll.poll.id, choice }, (res) => {
    if (!res.ok) return showFlash($("flash"), `Vote refusé : ${res.error}`, "error");
    poll.myVote = res.data.choice;
    renderPoll();
    showFlash($("flash"), "Vote accepté, merci !", "ok");
  });
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

function render() {
  renderRooms();
  renderMembers();
  renderPoll();
}

function renderRooms() {
  $("rooms").replaceChildren(
    ...rooms.map((room) =>
      h(
        "button",
        {
          type: "button",
          class: room === currentRoom ? "active" : "",
          "aria-pressed": room === currentRoom ? "true" : "false",
          onclick: () => joinRoom(room),
        },
        room,
      ),
    ),
  );
  $("room-status").textContent = currentRoom ? `Vous êtes dans « ${currentRoom} ».` : "Vous n'êtes dans aucune salle.";
  $("leave").classList.toggle("hidden", !currentRoom);
}

function renderMembers() {
  $("members-card").classList.toggle("hidden", !currentRoom);
  const me = $("me").textContent;
  $("members-count").textContent = `(${members.length})`;
  $("members").replaceChildren(...members.map((m) => h("li", { class: m === me ? "me" : "" }, m)));
}

function renderPoll() {
  const hasRoom = Boolean(currentRoom);
  $("poll-card").classList.toggle("hidden", !hasRoom || !poll);
  $("no-poll").classList.toggle("hidden", !hasRoom || Boolean(poll));
  if (!poll) return;

  const { poll: p, myVote } = poll;
  $("poll-question").textContent = p.question;
  $("poll-badges").replaceChildren(
    h("span", { class: `badge ${p.open ? "open" : "closed"}` }, p.open ? "Ouvert" : "Clos"),
  );

  const canVote = p.open && !myVote;
  $("poll-choices").replaceChildren(
    ...(p.open
      ? p.choices.map((choice) =>
          h(
            "button",
            { type: "button", class: choice === myVote ? "chosen" : "", disabled: !canVote, onclick: () => vote(choice) },
            choice,
          ),
        )
      : []),
  );
  $("poll-results").replaceChildren(renderResults(poll, myVote));
  $("poll-total").textContent = `${poll.totalVotes} vote(s)${myVote ? ` · vous avez voté « ${myVote} »` : ""}`;
}

function resetState() {
  currentRoom = null;
  members = [];
  poll = null;
  rooms = [];
}

function showLogin() {
  $("login-view").classList.remove("hidden");
  $("app-view").classList.add("hidden");
  $("who").classList.add("hidden");
  $("offline").classList.add("hidden");
}

function showApp() {
  $("login-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  $("who").classList.remove("hidden");
}
