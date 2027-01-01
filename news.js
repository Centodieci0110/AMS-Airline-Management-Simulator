// ---------- News ----------
// The developer posts news, updates and fixes here. Players can read them and write comments.
//
// Saved in Firestore (see firestore.rules):
//   news          one document per post: title, html (the formatted text), createdAt, updatedAt
//   newsImages    one document per picture: data (the picture as a data: URL). Firebase Storage
//                 needs the paid Blaze plan, so pictures are kept in Firestore instead. A Firestore
//                 document can hold at most 1 MB, so screenshots are shrunk and GIFs must be small.
//   newsComments  one document per comment: postId, uid, name, text, createdAt
//
// Only the developer (DEV_UIDS) can write posts. The post text is HTML, but it is always cleaned
// by sanitizeNewsHtml() before it is shown, so only safe formatting gets through.
// Comments are plain text and shown with textContent, never as HTML.

const NEWS_TITLE_MAX = 120;
const NEWS_HTML_MAX = 200000;          // the formatted text of one post (pictures are stored separately)
const NEWS_COMMENT_MAX = 1000;
const NEWS_COMMENT_COOLDOWN_MS = 30 * 1000;
const NEWS_POSTS_SHOWN = 30;
const NEWS_IMAGE_MAX_CHARS = 950000;   // a picture as text must fit in one Firestore document
const NEWS_GIF_MAX_BYTES = 700 * 1024; // GIFs can't be shrunk without losing the animation
const NEWS_IMAGE_MAX_WIDTH = 1600;     // screenshots wider than this are scaled down
const NEWS_SEEN_KEY = "airline-sim-news-seen";

const NEWS_COLORS = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#ffffff", "#000000"];
const NEWS_SIZES = [
  { label: "Small", css: "small" },
  { label: "Normal", css: "" },
  { label: "Large", css: "large" },
  { label: "Huge", css: "x-large" },
];

let lastCommentSentMs = 0;
let editingPostId = null;              // the post open in the editor, or null for a new post
const newsImageCache = {};             // picture id -> data: URL, so pictures load only once

function newsDb() { return firebase.firestore(); }
function isNewsAdmin() {
  const user = ticketUser();
  return !!user && DEV_UIDS.includes(user.uid);
}

// ---------- Cleaning the post HTML ----------
const NEWS_TAGS = new Set(["P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "SPAN", "FONT",
  "H2", "H3", "UL", "OL", "LI", "A", "IMG", "BLOCKQUOTE", "HR"]);
const NEWS_FONT_SIZES = { 1: "x-small", 2: "small", 3: "", 4: "large", 5: "x-large", 6: "xx-large", 7: "xx-large" };

function safeColor(value) {
  value = String(value || "").trim();
  if (/^#[0-9a-f]{3,8}$/i.test(value)) return value;
  if (/^rgba?\(\s*[\d.\s,%]+\)$/i.test(value)) return value;
  if (/^[a-z]{3,20}$/i.test(value)) return value;
  return "";
}
function safeFontSize(value) {
  value = String(value || "").trim().toLowerCase();
  if (/^(xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)$/.test(value)) return value;
  const match = value.match(/^(\d+(?:\.\d+)?)(px|em|rem|%)$/);
  if (!match) return "";
  const n = parseFloat(match[1]);
  const limit = { px: 48, em: 3, rem: 3, "%": 300 }[match[2]];
  return n > 0 && n <= limit ? value : "";
}

// Keeps only the formatting the editor can make. Everything else (scripts, events, odd styles) is dropped.
function sanitizeNewsHtml(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const out = document.createElement("div");

  function copyChildren(from, to) {
    from.childNodes.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        to.append(document.createTextNode(node.textContent));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const clean = cleanElement(node);
        if (clean) to.append(clean);
      }
    });
  }

  function cleanElement(node) {
    const tag = node.tagName;
    if (!NEWS_TAGS.has(tag)) {
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "svg", "SVG", "MATH"].includes(tag)) return null;
      const box = document.createDocumentFragment();   // unknown tag: keep its text, drop the tag
      copyChildren(node, box);
      return box;
    }
    const clean = document.createElement(tag === "FONT" ? "span" : tag);

    // Styles: only colour, size, bold/italic/underline and alignment
    const style = [];
    const color = safeColor(node.style.color || (tag === "FONT" && node.getAttribute("color")));
    if (color) style.push(`color: ${color}`);
    const background = safeColor(node.style.backgroundColor);
    if (background) style.push(`background-color: ${background}`);
    let size = safeFontSize(node.style.fontSize);
    if (tag === "FONT" && node.getAttribute("size")) size = NEWS_FONT_SIZES[node.getAttribute("size")] || "";
    if (size) style.push(`font-size: ${size}`);
    if (/^(bold|bolder|[5-9]00)$/.test(node.style.fontWeight)) style.push("font-weight: bold");
    if (node.style.fontStyle === "italic") style.push("font-style: italic");
    const decoration = (node.style.textDecorationLine || node.style.textDecoration || "").match(/underline|line-through/g);
    if (decoration) style.push(`text-decoration: ${[...new Set(decoration)].join(" ")}`);
    if (/^(left|right|center|justify)$/.test(node.style.textAlign)) style.push(`text-align: ${node.style.textAlign}`);
    if (style.length && tag !== "IMG" && tag !== "BR" && tag !== "HR") clean.setAttribute("style", style.join("; "));

    if (tag === "A") {
      const href = node.getAttribute("href") || "";
      if (/^https:\/\//i.test(href)) {
        clean.setAttribute("href", href);
        clean.setAttribute("target", "_blank");
        clean.setAttribute("rel", "noopener noreferrer");
      }
    }
    if (tag === "IMG") {
      const id = node.getAttribute("data-img") || "";
      const src = node.getAttribute("src") || "";
      if (/^[A-Za-z0-9_-]{1,64}$/.test(id)) clean.setAttribute("data-img", id);
      else if (/^https:\/\//i.test(src) || /^data:image\/(png|jpeg|gif|webp);base64,/i.test(src)) clean.setAttribute("src", src);
      else return null;
      clean.setAttribute("alt", (node.getAttribute("alt") || "").slice(0, 200));
      clean.setAttribute("loading", "lazy");
      return clean;
    }
    copyChildren(node, clean);
    return clean;
  }

  copyChildren(doc.body.firstChild, out);
  return out;
}

// Fills in the pictures that are stored in Firestore (img data-img="id")
function loadNewsImages(container) {
  container.querySelectorAll("img[data-img]").forEach(async img => {
    const id = img.getAttribute("data-img");
    try {
      if (!newsImageCache[id]) {
        const snap = await newsDb().collection("newsImages").doc(id).get();
        if (!snap.exists) throw new Error("missing");
        newsImageCache[id] = snap.data().data;
      }
      img.src = newsImageCache[id];
    } catch (error) {
      img.replaceWith(el("span", "hint", "[picture could not be loaded]"));
    }
  });
}

// ---------- Showing the posts ----------
function newsPostCard(id, post, comments) {
  const card = el("article", "news-card");
  card.append(el("h3", "news-title", post.title || "News"));
  let meta = ticketDate(post.createdAt);
  if (post.updatedAt && post.createdAt && post.updatedAt.toMillis() - post.createdAt.toMillis() > 60000) {
    meta += " · edited " + ticketDate(post.updatedAt);
  }
  card.append(el("div", "ticket-meta", meta));

  const body = el("div", "news-body");
  body.append(sanitizeNewsHtml(post.html || ""));
  loadNewsImages(body);
  card.append(body);

  if (isNewsAdmin()) {
    const buttons = el("div", "card-buttons");
    const edit = el("button", "", "Edit");
    edit.addEventListener("click", () => openNewsEditor(id, post));
    const remove = el("button", "", "Delete post");
    remove.addEventListener("click", () => deleteNewsPost(id, post, remove));
    buttons.append(edit, remove);
    card.append(buttons);
  }

  card.append(newsCommentSection(id, comments));
  return card;
}

function newsCommentSection(postId, comments) {
  const box = el("div", "news-comments");
  box.append(el("div", "news-comments-head", comments.length === 1 ? "1 comment" : `${comments.length} comments`));
  const user = ticketUser();

  sortOldestFirst(comments).forEach(d => {
    const c = d.data();
    const row = el("div", "news-comment");
    const head = el("div", "ticket-meta");
    head.append(el("strong", "news-comment-name", c.name || "Player"));
    if (DEV_UIDS.includes(c.uid)) head.append(el("span", "al-badge al-hub", "Developer"));
    head.append(document.createTextNode(" · " + ticketDate(c.createdAt)));
    if (user && (c.uid === user.uid || isNewsAdmin())) {
      const remove = el("button", "news-comment-delete", "Delete");
      remove.addEventListener("click", async () => {
        try {
          await newsDb().collection("newsComments").doc(d.id).delete();
          toastSystem(true, "Comment deleted", "The comment was removed.");
          loadNews();
        } catch (error) {
          toastSystem(false, "Could not delete", error.message);
        }
      });
      head.append(remove);
    }
    row.append(head, el("p", "ticket-text", c.text));
    box.append(row);
  });

  if (!user) return box;
  const input = el("textarea", "ticket-input news-comment-input");
  input.maxLength = NEWS_COMMENT_MAX;
  input.rows = 2;
  input.placeholder = "Write a comment";
  const send = el("button", "", "Post comment");
  send.addEventListener("click", () => sendNewsComment(postId, input, send));
  const buttons = el("div", "card-buttons");
  buttons.append(send);
  box.append(input, buttons);
  return box;
}

function sortOldestFirst(docs) {
  const time = d => (d.data().createdAt && d.data().createdAt.toMillis) ? d.data().createdAt.toMillis() : Date.now();
  return docs.slice().sort((a, b) => time(a) - time(b));
}

// The name other players see next to a comment: the airline name, never the e-mail address
function commentName() {
  const name = (state.airline && state.airline.name || "").trim();
  return (name || "Unnamed airline").slice(0, 60);
}

async function sendNewsComment(postId, input, button) {
  const user = ticketUser();
  if (!user) return toastSystem(false, "Not logged in", "Log in to write a comment.");
  const text = input.value.trim();
  if (!text) return toastSystem(false, "Empty comment", "Write something before posting.");
  const waitMs = NEWS_COMMENT_COOLDOWN_MS - (Date.now() - lastCommentSentMs);
  if (waitMs > 0) return toastSystem(false, "Please wait", `You can post another comment in ${Math.ceil(waitMs / 1000)} s.`);
  button.disabled = true;
  try {
    await newsDb().collection("newsComments").add({
      postId,
      uid: user.uid,
      name: commentName(),
      text: text.slice(0, NEWS_COMMENT_MAX),
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
    lastCommentSentMs = Date.now();
    toastSystem(true, "Comment posted", "Thanks for your comment!");
    loadNews();
  } catch (error) {
    console.error("Posting a comment failed:", error);
    toastSystem(false, "Could not post", error.message);
  } finally {
    button.disabled = false;
  }
}

async function loadNews() {
  const list = document.getElementById("news-list");
  if (!list) return;
  if (!ticketUser()) {
    list.innerHTML = "";
    list.append(el("p", "hint", "Log in to read the news."));
    return;
  }
  try {
    const snap = await newsDb().collection("news").orderBy("createdAt", "desc").limit(NEWS_POSTS_SHOWN).get();
    const commentsByPost = {};
    await Promise.all(snap.docs.map(async d => {
      const c = await newsDb().collection("newsComments").where("postId", "==", d.id).get();
      commentsByPost[d.id] = c.docs;
    }));
    list.innerHTML = "";
    if (snap.empty) list.append(el("p", "hint", "No news yet. Check back soon!"));
    snap.docs.forEach(d => list.append(newsPostCard(d.id, d.data(), commentsByPost[d.id] || [])));
    if (!snap.empty) markNewsSeen(snap.docs[0].data().createdAt);
  } catch (error) {
    console.error("Loading the news failed:", error);
    list.innerHTML = "";
    list.append(el("p", "hint", "Could not load the news: " + error.message));
  }
}

// ---------- The red dot on the News button ----------
function markNewsSeen(timestamp) {
  if (timestamp && timestamp.toMillis) localStorage.setItem(NEWS_SEEN_KEY, String(timestamp.toMillis()));
  setNewsDot(false);
}
function setNewsDot(on) {
  const button = document.querySelector('.icon-btn[data-panel="news"]');
  if (button) button.classList.toggle("has-news", on);
}
async function checkForNews() {
  if (!ticketUser()) return;
  try {
    const snap = await newsDb().collection("news").orderBy("createdAt", "desc").limit(1).get();
    if (snap.empty) return;
    const newest = snap.docs[0].data().createdAt;
    const seen = Number(localStorage.getItem(NEWS_SEEN_KEY) || 0);
    if (newest && newest.toMillis() > seen && openPanel !== "news") setNewsDot(true);
  } catch (error) {
    console.warn("Could not check for news:", error.message);
  }
}

// ---------- The developer's editor ----------
function newsEditorEl() { return document.getElementById("news-editor-body"); }

// The cursor position in the editor is remembered, so the toolbar and the address box can use it
let newsSavedRange = null;
document.addEventListener("selectionchange", () => {
  const editor = newsEditorEl();
  const selection = window.getSelection();
  if (editor && selection.rangeCount && editor.contains(selection.anchorNode)) {
    newsSavedRange = selection.getRangeAt(0).cloneRange();
  }
});
function restoreNewsSelection() {
  const editor = newsEditorEl();
  editor.focus();
  const selection = window.getSelection();
  if (newsSavedRange && editor.contains(newsSavedRange.startContainer)) {
    selection.removeAllRanges();
    selection.addRange(newsSavedRange);
  }
}

// The address box under the toolbar, for links and pictures from the web
function linkBoxValue() {
  const box = document.getElementById("news-link");
  const url = box.value.trim();
  if (!url) {
    toastSystem(false, "No address", "Write or paste the address in the box under the buttons first.");
    return "";
  }
  if (!/^https:\/\//i.test(url)) {
    toastSystem(false, "Not a safe address", "The address must start with https://");
    return "";
  }
  box.value = "";
  return url;
}

function formatNews(command, value) {
  restoreNewsSelection();
  document.execCommand("styleWithCSS", false, true);
  document.execCommand(command, false, value);
}

// Puts a picture where the cursor is (or at the end)
function insertNewsImage(src) {
  const editor = newsEditorEl();
  restoreNewsSelection();
  const selection = window.getSelection();
  if (!selection.rangeCount || !editor.contains(selection.anchorNode)) {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  document.execCommand("insertHTML", false, `<img src="${src}" alt=""><br>`);
}

// Turns a picture file into a data: URL small enough for one Firestore document
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
async function shrinkPicture(file) {
  if (file.type === "image/gif") {
    if (file.size > NEWS_GIF_MAX_BYTES) {
      throw new Error(`GIFs can be at most ${Math.round(NEWS_GIF_MAX_BYTES / 1024)} KB (this one is ${Math.round(file.size / 1024)} KB). Make it smaller, or upload it somewhere and use "Picture from link".`);
    }
    return readFileAsDataUrl(file);
  }
  const original = await readFileAsDataUrl(file);
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("This file is not a picture the browser can open."));
    image.src = original;
  });
  let width = Math.min(img.naturalWidth, NEWS_IMAGE_MAX_WIDTH);
  for (let attempt = 0; attempt < 8; attempt++) {
    const height = Math.round(img.naturalHeight * width / img.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").drawImage(img, 0, 0, width, height);
    for (const quality of [0.9, 0.8, 0.7, 0.6]) {
      const url = canvas.toDataURL("image/webp", quality);
      const jpeg = url.startsWith("data:image/webp") ? url : canvas.toDataURL("image/jpeg", quality);
      if (jpeg.length <= NEWS_IMAGE_MAX_CHARS) return jpeg;
    }
    width = Math.round(width * 0.8);
  }
  throw new Error("The picture is too big even after shrinking it.");
}

async function addPictureFiles(files) {
  for (const file of files) {
    if (!file.type.startsWith("image/")) {
      toastSystem(false, "Not a picture", `${file.name} is not a picture.`);
      continue;
    }
    try {
      insertNewsImage(await shrinkPicture(file));
    } catch (error) {
      toastSystem(false, "Picture not added", error.message);
    }
  }
}

function openNewsEditor(id, post) {
  editingPostId = id || null;
  const box = document.getElementById("news-editor");
  box.classList.remove("hidden");
  document.getElementById("news-editor-heading").textContent = id ? "Edit post" : "New post";
  document.getElementById("news-editor-title").value = post ? post.title || "" : "";
  const editor = newsEditorEl();
  editor.innerHTML = "";
  if (post) {
    editor.append(sanitizeNewsHtml(post.html || ""));
    loadNewsImages(editor);
  }
  document.getElementById("news-publish").textContent = id ? "Save changes" : "Publish";
  box.scrollIntoView({ behavior: "smooth", block: "start" });
}
function closeNewsEditor() {
  editingPostId = null;
  document.getElementById("news-editor").classList.add("hidden");
  newsEditorEl().innerHTML = "";
  document.getElementById("news-editor-title").value = "";
}

function newImageId() {
  return newsDb().collection("newsImages").doc().id;
}

// Saves new pictures as their own documents and returns the cleaned post HTML
async function preparePostHtml() {
  const clean = sanitizeNewsHtml(newsEditorEl().innerHTML);
  const uploads = [];
  clean.querySelectorAll("img").forEach(img => {
    if (img.hasAttribute("data-img")) {
      img.removeAttribute("src");     // already stored: keep only its id
      return;
    }
    const src = img.getAttribute("src") || "";
    if (!src.startsWith("data:")) return;   // a link to a picture on the web: keep the link
    const id = newImageId();
    uploads.push(newsDb().collection("newsImages").doc(id).set({
      data: src,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    }).then(() => { newsImageCache[id] = src; }));
    img.removeAttribute("src");
    img.setAttribute("data-img", id);
  });
  await Promise.all(uploads);
  return clean.innerHTML;
}

function imageIdsIn(html) {
  const ids = [];
  sanitizeNewsHtml(html || "").querySelectorAll("img[data-img]").forEach(img => ids.push(img.getAttribute("data-img")));
  return ids;
}

async function publishNewsPost() {
  if (!isNewsAdmin()) return toastSystem(false, "Not allowed", "Only the developer can post news.");
  const title = document.getElementById("news-editor-title").value.trim();
  if (!title) return toastSystem(false, "No title", "Give the post a title first.");
  if (!newsEditorEl().textContent.trim() && !newsEditorEl().querySelector("img")) {
    return toastSystem(false, "Empty post", "Write something or add a picture first.");
  }
  const button = document.getElementById("news-publish");
  button.disabled = true;
  try {
    const html = await preparePostHtml();
    if (html.length > NEWS_HTML_MAX) throw new Error("The text is too long for one post.");
    const now = firebase.firestore.FieldValue.serverTimestamp();
    if (editingPostId) {
      const ref = newsDb().collection("news").doc(editingPostId);
      const old = await ref.get();
      await ref.update({ title: title.slice(0, NEWS_TITLE_MAX), html, updatedAt: now });
      // Pictures that were taken out of the post are deleted
      const kept = new Set(imageIdsIn(html));
      const removed = imageIdsIn(old.exists ? old.data().html : "").filter(id => !kept.has(id));
      await Promise.all(removed.map(id => newsDb().collection("newsImages").doc(id).delete()));
      toastSystem(true, "Post updated", "Your changes are live.");
    } else {
      await newsDb().collection("news").add({ title: title.slice(0, NEWS_TITLE_MAX), html, createdAt: now, updatedAt: now });
      toastSystem(true, "Post published", "Players can see it in the News tab now.");
    }
    closeNewsEditor();
    loadNews();
  } catch (error) {
    console.error("Publishing the post failed:", error);
    toastSystem(false, "Could not publish", error.message);
  } finally {
    button.disabled = false;
  }
}

async function deleteNewsPost(id, post, button) {
  // Two clicks instead of a pop-up: the first click asks, the second deletes
  if (!button.dataset.armed) {
    button.dataset.armed = "1";
    button.textContent = "Click again to delete";
    setTimeout(() => { delete button.dataset.armed; button.textContent = "Delete post"; }, 4000);
    return;
  }
  try {
    const comments = await newsDb().collection("newsComments").where("postId", "==", id).get();
    await Promise.all(comments.docs.map(d => d.ref.delete()));
    await Promise.all(imageIdsIn(post.html).map(img => newsDb().collection("newsImages").doc(img).delete()));
    await newsDb().collection("news").doc(id).delete();
    toastSystem(true, "Post deleted", "The post, its pictures and its comments were deleted.");
    if (editingPostId === id) closeNewsEditor();
    loadNews();
  } catch (error) {
    toastSystem(false, "Could not delete", error.message);
  }
}

// Deletes all of this player's comments (used when they delete their account)
async function deleteMyNewsComments() {
  const user = ticketUser();
  if (!user) return;
  const snap = await newsDb().collection("newsComments").where("uid", "==", user.uid).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
}

function buildNewsToolbar() {
  const bar = document.getElementById("news-toolbar");
  const button = (label, title, onClick, className) => {
    const b = el("button", "news-tool" + (className ? " " + className : ""), label);
    b.type = "button";
    b.title = title;
    b.addEventListener("mousedown", event => event.preventDefault());   // keeps the text selected
    b.addEventListener("click", onClick);
    bar.append(b);
    return b;
  };
  button("B", "Bold", () => formatNews("bold"), "tool-bold");
  button("I", "Italic", () => formatNews("italic"), "tool-italic");
  button("U", "Underline", () => formatNews("underline"), "tool-underline");
  button("S", "Strikethrough", () => formatNews("strikeThrough"), "tool-strike");

  const size = el("select", "news-tool");
  size.title = "Text size";
  NEWS_SIZES.forEach((s, i) => {
    const option = el("option", "", s.label);
    option.value = String(i);
    size.append(option);
  });
  size.value = "1";
  size.addEventListener("change", () => {
    const fontSize = { 0: 2, 1: 3, 2: 4, 3: 5 }[size.value];   // browser sizes 2-5, cleaned into CSS sizes
    formatNews("fontSize", fontSize);
    size.value = "1";
  });
  bar.append(size);

  button("H", "Heading", () => formatNews("formatBlock", "<h3>"));
  button("¶", "Normal paragraph", () => formatNews("formatBlock", "<p>"));
  button("•", "Bullet list", () => formatNews("insertUnorderedList"));
  button("1.", "Numbered list", () => formatNews("insertOrderedList"));

  NEWS_COLORS.forEach(color => {
    const swatch = button("", "Text colour " + color, () => formatNews("foreColor", color), "news-swatch");
    swatch.style.background = color;
  });
  const picker = el("input", "news-tool news-color");
  picker.type = "color";
  picker.title = "Any text colour";
  picker.value = "#2b7de9";
  picker.addEventListener("input", () => formatNews("foreColor", picker.value));
  bar.append(picker);

  button("🔗", "Link: select text, write the address in the box below, then press this", () => {
    const url = linkBoxValue();
    if (url) formatNews("createLink", url);
  });

  const file = el("input");
  file.type = "file";
  file.accept = "image/*";
  file.multiple = true;
  file.hidden = true;
  file.addEventListener("change", () => { addPictureFiles([...file.files]); file.value = ""; });
  bar.append(file);
  button("🖼️", "Add picture or GIF from your computer", () => file.click());
  button("🌐", "Picture from link: write the address in the box below, then press this", () => {
    const url = linkBoxValue();
    if (url) insertNewsImage(url.replace(/"/g, "%22").replace(/</g, "%3C").replace(/>/g, "%3E"));
  });
  button("⌫", "Remove formatting", () => formatNews("removeFormat"));
}

function buildNewsPage() {
  const section = document.getElementById("panel-news");
  if (!section) return;
  buildNewsToolbar();
  const editor = newsEditorEl();
  // Pasted or dropped pictures (e.g. a screenshot with Ctrl+V) go through the same shrinking
  editor.addEventListener("paste", event => {
    const files = [...(event.clipboardData ? event.clipboardData.files : [])].filter(f => f.type.startsWith("image/"));
    if (files.length) {
      event.preventDefault();
      addPictureFiles(files);
    }
  });
  editor.addEventListener("drop", event => {
    const files = [...(event.dataTransfer ? event.dataTransfer.files : [])].filter(f => f.type.startsWith("image/"));
    if (files.length) {
      event.preventDefault();
      addPictureFiles(files);
    }
  });
  document.getElementById("news-new").addEventListener("click", () => openNewsEditor(null, null));
  document.getElementById("news-publish").addEventListener("click", publishNewsPost);
  document.getElementById("news-cancel").addEventListener("click", closeNewsEditor);
  document.getElementById("news-refresh").addEventListener("click", loadNews);
  checkForNews();
  setInterval(checkForNews, 10 * 60 * 1000);   // look for new posts every 10 minutes
}

// Called by showPanel() when a panel opens
function onNewsPanelOpened(panel) {
  if (panel !== "news") return;
  document.getElementById("news-admin").classList.toggle("hidden", !isNewsAdmin());
  loadNews();
}
