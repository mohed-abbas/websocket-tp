/* global io, h, renderResults, showFlash */

const $ = (id) => document.getElementById(id);

let socket = null;
let rooms = []; // RoomOverview[]

// ---------------------------------------------------------------------------
// Connexion protégée par token (F4)
// ---------------------------------------------------------------------------

$("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  connect($("token").value);
});

$("logout").addEventListener("click", () => {
  if (socket) socket.disconnect();
  socket = null;
  showLogin();
});

function connect(token) {
  if (socket) socket.disconnect();
  $("login-error").replaceChildren();

  socket = io("/admin", { transports: ["websocket"], auth: { token } });

  socket.on("connect", () => {
    $("offline").classList.add("hidden");
    showApp();
  });

  socket.on("connect_error", (err) => {
    if (socket.active) {
      $("offline").classList.remove("hidden");
      return;
    }
    socket = null;
    showLogin();
    $("login-error").replaceChildren(h("div", { class: "flash error", role: "alert" }, `Accès refusé : ${err.message}`));
  });

  socket.on("disconnect", (reason) => {
    if (reason !== "io client disconnect") $("offline").classList.remove("hidden");
  });

  // F9 : sondage et résultats de chaque salle, envoyés à chaque changement
  socket.on("admin:rooms", (data) => {
    rooms = data;
    renderRoomSelect();
    renderRooms();
  });
}

// ---------------------------------------------------------------------------
// Ouverture (F5) et clôture (F6)
// ---------------------------------------------------------------------------

$("open-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const payload = {
    room: $("open-room").value,
    question: $("question").value,
    choices: [...document.querySelectorAll(".choice")].map((i) => i.value).filter((v) => v.trim() !== ""),
  };
  socket.emit("poll:open", payload, (res) => {
    if (!res.ok) return showFlash($("open-flash"), `Refusé : ${res.error}`, "error");
    showFlash($("open-flash"), `Sondage n°${res.data.poll.id} ouvert dans « ${res.data.poll.room} ».`, "ok");
    $("question").value = "";
    document.querySelectorAll(".choice").forEach((i) => (i.value = ""));
  });
});

function closePoll(room) {
  socket.emit("poll:close", room, (res) => {
    if (!res.ok) return showFlash($("close-flash"), `Refusé : ${res.error}`, "error");
    showFlash($("close-flash"), `Sondage clos dans « ${room} ».`, "ok");
  });
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

function renderRoomSelect() {
  const select = $("open-room");
  const previous = select.value;
  const names = rooms.map((r) => r.room);
  select.replaceChildren(...names.map((n) => h("option", { value: n }, n)));
  if (names.includes(previous)) select.value = previous;
}

function renderRooms() {
  $("rooms").replaceChildren(
    ...rooms.map((r) => {
      const view = r.current;
      let pollBlock = h("p", { class: "muted" }, "Aucun sondage.");
      if (view) {
        pollBlock = h(
          "div",
          {},
          h("span", { class: `badge ${view.poll.open ? "open" : "closed"}` }, view.poll.open ? "Ouvert" : "Clos"),
          h("p", { class: "question", style: "font-size:1.05rem;margin-top:8px" }, view.poll.question),
          renderResults(view, null),
          h("p", { class: "muted" }, `${view.totalVotes} vote(s) au total`),
          view.poll.open
            ? h("button", { type: "button", class: "danger", onclick: () => closePoll(r.room) }, "Clore le sondage")
            : null,
        );
      }
      return h("section", { class: "card" }, h("h2", {}, r.room), pollBlock);
    }),
  );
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
