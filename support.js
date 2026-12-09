const SUPABASE_URL = "https://dlapwemckfhxklytbqkk.supabase.co";
const SUPABASE_KEY = "sb_publishable_VeeQLARNn-sULZ4snvp3HA_Hd78H5RN";
const $ = (id) => document.getElementById(id);

// Illustration für den leeren Haviki-Chat (haviko.-Satz), per dynamischem Import von der eigenen Adresse (CSP script-src 'self').
let illustrate = null;
function decorateChatEmpty() {
  if (!illustrate) return;
  document.querySelectorAll(".chat-empty:not([data-illu-done])").forEach((el) => {
    el.dataset.illuDone = "1";
    el.insertAdjacentHTML("afterbegin", illustrate("haviki-new-chat", { size: 140, className: "chat-empty-illu" }));
  });
}
import("./illustrations.js?v=1").then((m) => {
  illustrate = m.illustration;
  decorateChatEmpty();
  new MutationObserver(decorateChatEmpty).observe(document.documentElement, { childList: true, subtree: true });
}).catch(() => {});

// ==========================================================================
// Anonymous session for the Haviki chat - support.haviko.de is a public
// page with no Haviko account required, but the haviko-chat edge
// function needs a valid Supabase session either way, so a fresh
// anonymous one is created (and cached per browser tab) instead of
// requiring sign-in just to ask a question.
// ==========================================================================
async function getAnonymousAccessToken() {
  const cached = sessionStorage.getItem("haviko_support_anon_token");
  if (cached) return cached;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!response.ok) throw new Error("Chat ist gerade nicht erreichbar.");
  const data = await response.json();
  if (!data.access_token) throw new Error("Chat ist gerade nicht erreichbar.");
  sessionStorage.setItem("haviko_support_anon_token", data.access_token);
  return data.access_token;
}

async function sendSupportEmail(payload) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/support-email`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) throw new Error(result.error || "Senden fehlgeschlagen.");
  return result;
}

// ==========================================================================
// Contact form
// ==========================================================================
$("open-form").addEventListener("click", () => {
  const open = $("contact-form").classList.toggle("visible");
  $("open-form").setAttribute("aria-expanded", String(open));
  if (open) $("cf-email").focus();
});

$("contact-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("cf-error").hidden = true;
  $("cf-success").hidden = true;
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await sendSupportEmail({
      subject: $("cf-subject").value.trim(),
      message: $("cf-message").value.trim(),
      senderName: $("cf-name").value.trim(),
      senderEmail: $("cf-email").value.trim(),
      source: "form",
    });
    $("cf-success").hidden = false;
    event.target.reset();
  } catch (error) {
    $("cf-error").textContent = error.message || "Senden fehlgeschlagen. Bitte versuch es erneut.";
    $("cf-error").hidden = false;
  } finally {
    button.disabled = false;
  }
});

// ==========================================================================
// Haviki chat
// ==========================================================================
const chatDialog = $("chat-dialog");
const chatMessagesEl = $("chat-messages");
let chatHistory = [];
let chatSending = false;

$("open-chat").addEventListener("click", () => chatDialog.showModal());
$("close-chat").addEventListener("click", () => chatDialog.close());

function renderChatMessages() {
  if (chatHistory.length === 0) {
    chatMessagesEl.innerHTML = '<div class="chat-empty">Hallo, ich bin Haviki! Erzähl mir kurz, worum es geht — ich helfe direkt weiter oder bereite eine Nachricht an unser Team vor.</div>';
    return;
  }
  chatMessagesEl.innerHTML = chatHistory.map((message, index) => {
    if (message.emailDraft) {
      return `${message.displayText ? `<div class="chat-msg assistant">${escapeHTML(message.displayText)}</div>` : ""}
        <div class="email-confirm" data-index="${index}">
          <strong>${escapeHTML(message.emailDraft.subject)}</strong>
          <p style="white-space:pre-line;margin:6px 0;">${escapeHTML(message.emailDraft.text)}</p>
          ${message.emailDraft.sent
            ? '<span class="sent-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>Gesendet</span>'
            : '<button type="button" class="primary send-draft-btn" data-index="' + index + '">Jetzt an haviko. senden</button>'}
        </div>`;
    }
    return `<div class="chat-msg ${message.role}">${escapeHTML(message.content)}</div>`;
  }).join("");
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  for (const button of chatMessagesEl.querySelectorAll(".send-draft-btn")) {
    button.addEventListener("click", () => sendDraftedEmail(Number(button.dataset.index)));
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);
}

async function sendDraftedEmail(index) {
  const message = chatHistory[index];
  if (!message?.emailDraft || message.emailDraft.sent) return;
  try {
    await sendSupportEmail({
      subject: message.emailDraft.subject,
      message: message.emailDraft.text,
      senderEmail: $("chat-email").value.trim(),
      source: "chat",
    });
    message.emailDraft.sent = true;
    renderChatMessages();
  } catch (error) {
    alert(error.message || "Senden fehlgeschlagen. Bitte versuch es erneut.");
  }
}

function extractEmailDraft(reply) {
  const match = reply.match(/===EMAIL===\s*Betreff:\s*(.+?)\s*Text:\s*([\s\S]+?)\s*===ENDEMAIL===/i);
  if (!match) return null;
  const before = reply.slice(0, match.index).trim();
  return { before, subject: match[1].trim(), text: match[2].trim() };
}

$("chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (chatSending) return;
  const input = $("chat-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  chatHistory.push({ role: "user", content: text });
  renderChatMessages();
  chatSending = true;
  try {
    const accessToken = await getAnonymousAccessToken();
    const response = await fetch(`${SUPABASE_URL}/functions/v1/haviko-chat`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: chatHistory.map((m) => ({ role: m.role, content: m.emailDraft ? m.displayText : m.content })),
        audience: "staff",
        isSupport: true,
      }),
    });
    const result = await response.json();
    if (!response.ok || result.error) throw new Error(result.error || "Haviki konnte nicht antworten.");
    const draft = extractEmailDraft(result.reply || "");
    if (draft) {
      chatHistory.push({ role: "assistant", displayText: draft.before, emailDraft: { subject: draft.subject, text: draft.text, sent: false } });
    } else {
      chatHistory.push({ role: "assistant", content: result.reply || "…" });
    }
  } catch (error) {
    chatHistory.push({ role: "assistant", content: error.message || "Haviki konnte nicht antworten. Bitte versuche es später erneut." });
  } finally {
    chatSending = false;
    renderChatMessages();
  }
});

