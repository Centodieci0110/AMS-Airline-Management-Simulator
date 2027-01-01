// ---------- Support and Error reporting ----------
// Players send messages that are saved in Firestore, in the "tickets" collection.
// The Firestore rules (see firestore.rules) make sure a player can only read their own
// messages, and only the developer (the UID in the rules) can read everyone's and reply.
// All text written by players is shown with textContent, never as HTML.

const TICKET_KINDS = {
  support: {
    panel: "support",
    listId: "support-mine",
    adminId: "support-admin",
    sentTitle: "Message sent",
    sentText: "Thanks! You will see the reply here.",
  },
  bug: {
    panel: "bugs",
    listId: "bugs-mine",
    adminId: "bugs-admin",
    sentTitle: "Report sent",
    sentText: "Thanks for reporting it! You will see any reply here.",
  },
};
const TICKET_SUBJECT_MAX = 100;
const TICKET_MESSAGE_MAX = 2000;
const TICKET_REPLY_MAX = 2000;
const TICKET_COOLDOWN_MS = 60 * 1000;   // one message per minute, so nobody floods the inbox
let lastTicketSentMs = 0;

function ticketUser() {
  return (typeof firebase !== "undefined" && firebase.apps.length) ? firebase.auth().currentUser : null;
}
function isTicketAdmin() {
  const user = ticketUser();
  return !!user && DEV_UIDS.includes(user.uid);
}
function ticketsCollection() {
  return firebase.firestore().collection("tickets");
}

// A short line about the player's device, to help find bugs
function deviceInfo() {
  return [
    navigator.userAgent,
    `screen ${window.screen.width}x${window.screen.height}`,
    `window ${window.innerWidth}x${window.innerHeight}`,
    `save v${SAVE_VERSION}`,
  ].join(" | ").slice(0, 500);
}

function ticketDate(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== "function") return "just now";
  return timestamp.toDate().toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

const TICKET_STATUS = { open: "Waiting for a reply", answered: "Answered", closed: "Closed" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// One message card. With admin = true it also shows who sent it and the reply box.
function ticketCard(id, t, kind, admin) {
  const card = el("div", "ticket-card");
  const head = el("div", "ticket-head");
  head.append(el("strong", "", t.subject || "(no subject)"),
              el("span", `ticket-status status-${t.status}`, TICKET_STATUS[t.status] || t.status));
  card.append(head);

  const meta = [ticketDate(t.createdAt)];
  if (t.category) meta.push(t.category);
  if (admin) meta.unshift(t.name || "player");
  card.append(el("div", "ticket-meta", meta.join(" · ")));
  card.append(el("p", "ticket-text", t.message));

  if (admin && t.info) card.append(el("div", "ticket-meta ticket-info", t.info));
  if (admin) card.append(el("div", "ticket-meta ticket-info", "Player ID: " + t.uid));

  if (t.reply) {
    const reply = el("div", "ticket-reply");
    reply.append(el("div", "ticket-meta", "Reply from the developer · " + ticketDate(t.repliedAt)),
                 el("p", "ticket-text", t.reply));
    card.append(reply);
  }

  if (admin) {
    const box = el("textarea", "ticket-input");
    box.maxLength = TICKET_REPLY_MAX;
    box.rows = 3;
    box.placeholder = t.reply ? "Write a new reply (replaces the old one)" : "Write a reply";
    const buttons = el("div", "card-buttons");
    const send = el("button", "", "Send reply");
    send.addEventListener("click", () => {
      const text = box.value.trim();
      if (!text) return toastSystem(false, "Empty reply", "Write something before sending.");
      updateTicket(id, kind, {
        reply: text,
        repliedAt: firebase.firestore.FieldValue.serverTimestamp(),
        status: "answered",
      }, "Reply sent");
    });
    const toggle = el("button", "", t.status === "closed" ? "Reopen" : "Close");
    toggle.addEventListener("click", () =>
      updateTicket(id, kind, { status: t.status === "closed" ? (t.reply ? "answered" : "open") : "closed" },
                   t.status === "closed" ? "Reopened" : "Closed"));
    const remove = el("button", "", "Delete");
    remove.addEventListener("click", async () => {
      try {
        await ticketsCollection().doc(id).delete();
        toastSystem(true, "Deleted", "The message was deleted.");
        loadTickets(kind);
      } catch (error) {
        toastSystem(false, "Could not delete", error.message);
      }
    });
    buttons.append(send, toggle, remove);
    card.append(box, buttons);
  }
  return card;
}

async function updateTicket(id, kind, changes, doneTitle) {
  try {
    await ticketsCollection().doc(id).update(changes);
    toastSystem(true, doneTitle, "The message was updated.");
    loadTickets(kind);
  } catch (error) {
    toastSystem(false, "Could not update", error.message);
  }
}

function sortNewestFirst(docs) {
  const time = d => (d.data().createdAt && d.data().createdAt.toMillis) ? d.data().createdAt.toMillis() : Date.now();
  return docs.slice().sort((a, b) => time(b) - time(a));
}

function fillTicketList(listEl, docs, kind, admin, emptyText) {
  listEl.innerHTML = "";
  if (docs.length === 0) {
    listEl.append(el("p", "hint", emptyText));
    return;
  }
  sortNewestFirst(docs).forEach(d => listEl.append(ticketCard(d.id, d.data(), kind, admin)));
}

// Loads the player's own messages, and for the developer, everyone's
async function loadTickets(kind) {
  const info = TICKET_KINDS[kind];
  const mine = document.getElementById(info.listId);
  const user = ticketUser();
  if (!mine) return;
  if (!user) {
    mine.innerHTML = "";
    mine.append(el("p", "hint", "Log in to see your messages."));
    return;
  }
  try {
    const snap = await ticketsCollection().where("uid", "==", user.uid).where("kind", "==", kind).get();
    fillTicketList(mine, snap.docs, kind, false, "You have not sent anything yet.");
  } catch (error) {
    mine.innerHTML = "";
    mine.append(el("p", "hint", "Could not load your messages: " + error.message));
  }

  const adminBox = document.getElementById(info.adminId);
  if (!adminBox) return;
  adminBox.classList.toggle("hidden", !isTicketAdmin());
  if (!isTicketAdmin()) return;
  const adminList = adminBox.querySelector(".ticket-admin-list");
  try {
    const snap = await ticketsCollection().where("kind", "==", kind).get();
    const showClosed = adminBox.querySelector(".ticket-show-closed").checked;
    const docs = snap.docs.filter(d => showClosed || d.data().status !== "closed");
    fillTicketList(adminList, docs, kind, true, "No messages from players.");
  } catch (error) {
    adminList.innerHTML = "";
    adminList.append(el("p", "hint", "Could not load the inbox: " + error.message));
  }
}

async function sendTicket(kind, form) {
  const user = ticketUser();
  if (!user) return toastSystem(false, "Not logged in", "Log in to send a message.");
  const subject = form.querySelector(".ticket-subject").value.trim();
  const message = form.querySelector(".ticket-message").value.trim();
  const categoryEl = form.querySelector(".ticket-category");
  if (!subject) return toastSystem(false, "No subject", "Write a short subject first.");
  if (!message) return toastSystem(false, "No message", "Write what you need help with.");
  const waitMs = TICKET_COOLDOWN_MS - (Date.now() - lastTicketSentMs);
  if (waitMs > 0) return toastSystem(false, "Please wait", `You can send another message in ${Math.ceil(waitMs / 1000)} s.`);

  const button = form.querySelector(".ticket-send");
  button.disabled = true;
  try {
    await ticketsCollection().add({
      uid: user.uid,
      name: (user.displayName || user.email || "player").slice(0, 100),
      kind,
      category: categoryEl ? categoryEl.value : "",
      subject: subject.slice(0, TICKET_SUBJECT_MAX),
      message: message.slice(0, TICKET_MESSAGE_MAX),
      info: kind === "bug" ? deviceInfo() : "",
      status: "open",
      reply: "",
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
    lastTicketSentMs = Date.now();
    form.reset();
    toastSystem(true, TICKET_KINDS[kind].sentTitle, TICKET_KINDS[kind].sentText);
    loadTickets(kind);
  } catch (error) {
    console.error("Sending a message failed:", error);
    toastSystem(false, "Could not send", error.message);
  } finally {
    button.disabled = false;
  }
}

// Deletes all of this player's messages (used when they delete their account)
async function deleteMyTickets() {
  const user = ticketUser();
  if (!user) return;
  const snap = await ticketsCollection().where("uid", "==", user.uid).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
}

function buildSupportPages() {
  Object.keys(TICKET_KINDS).forEach(kind => {
    const section = document.getElementById("panel-" + TICKET_KINDS[kind].panel);
    if (!section) return;
    const form = section.querySelector(".ticket-form");
    form.addEventListener("submit", event => {
      event.preventDefault();
      sendTicket(kind, form);
    });
    const admin = document.getElementById(TICKET_KINDS[kind].adminId);
    if (admin) {
      admin.querySelector(".ticket-show-closed").addEventListener("change", () => loadTickets(kind));
      admin.querySelector(".ticket-refresh").addEventListener("click", () => loadTickets(kind));
    }
  });
}

// Called by showPanel() when a panel opens
function onSupportPanelOpened(panel) {
  if (panel === "support") loadTickets("support");
  if (panel === "bugs") loadTickets("bug");
}
