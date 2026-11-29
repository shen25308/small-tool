'use strict';
// Journal entries live beside tasks in Workspace.json under `journal`.
// The native host stores unknown workspace keys as-is, like `labels`.
const JOURNAL_LIMIT = 10000;
let journalDraft = '';
const expandedEntries = new Set();
const journalDay = new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric'});
const journalDayWithYear = new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric', year:'numeric'});
const journalTime = new Intl.DateTimeFormat('en-US', {hour:'numeric', minute:'2-digit'});
const journalStamp = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'});

function journalEntries() {
  return (Array.isArray(data.journal) ? data.journal : [])
    .filter(entry => entry && typeof entry.id === 'string' && typeof entry.text === 'string' && !Number.isNaN(Date.parse(entry.created)))
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
}

function journalDayLabel(key) {
  if (key === day()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === day(yesterday)) return 'Yesterday';
  const date = new Date(key + 'T12:00:00');
  return (date.getFullYear() === new Date().getFullYear() ? journalDay : journalDayWithYear).format(date);
}

function journalEntry(entry) {
  const created = new Date(entry.created);
  const edited = entry.updated && entry.updated !== entry.created ?
    '<span class="journal-edited" title="Edited ' + esc(journalStamp.format(new Date(entry.updated))) + '">Edited</span>' : '';
  const open = expandedEntries.has(entry.id);
  return '<article class="journal-entry' + (open ? ' expanded' : '') + '" data-entry="' + esc(entry.id) + '">' +
    '<div class="journal-meta"><time datetime="' + esc(entry.created) + '">' + esc(journalTime.format(created)) + '</time>' + edited +
    '<button type="button" class="journal-edit mini-link" data-edit-entry aria-label="Edit entry from ' + esc(journalStamp.format(created)) + '">Edit</button></div>' +
    '<div class="journal-text">' + esc(entry.text) + '</div>' +
    '<button type="button" class="journal-more mini-link" data-expand-entry aria-expanded="' + open + '" hidden>' + (open ? 'Show less' : 'Show more') + '</button>' +
    '</article>';
}

function renderJournalEntries() {
  const entries = journalEntries();
  const groups = new Map();
  for (const entry of entries) {
    const key = day(new Date(entry.created));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const root = $('journalEntries');
  root.innerHTML = entries.length ? [...groups].map(([key, rows]) =>
    '<section class="journal-day"><h2>' + esc(journalDayLabel(key)) + '<span>' + rows.length + '</span></h2>' + rows.map(journalEntry).join('') + '</section>').join('') :
    '<div class="empty task-empty">Jot down an idea, an observation, or a reflection. Entries are kept on this Mac with your tasks.</div>';
  // Long entries collapse to a few lines. Show the toggle only when text is cut off.
  for (const text of root.querySelectorAll('.journal-text')) {
    const entry = text.closest('.journal-entry');
    text.nextElementSibling.hidden = !entry.classList.contains('expanded') && text.scrollHeight <= text.clientHeight + 1;
  }
}

function renderJournal() {
  // Keep the composer in place so a re-render never interrupts typing.
  if (!$('journalComposer')) {
    $('tasks').innerHTML = '<form id="journalComposer" class="journal-composer"><label class="reader-only" for="journalInput">New journal entry</label>' +
      '<textarea id="journalInput" rows="3" maxlength="' + JOURNAL_LIMIT + '" placeholder="What’s on your mind?"></textarea>' +
      '<div class="journal-composer-actions"><span class="journal-hint">⌘↩ to save</span><button class="primary" id="journalSave">Save entry</button></div></form>' +
      '<div id="journalEntries" aria-live="polite"></div>';
    const input = $('journalInput');
    input.value = journalDraft;
    const sync = () => {
      journalDraft = input.value;
      $('journalSave').disabled = !input.value.trim();
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight + 2, 360) + 'px';
    };
    input.oninput = sync;
    input.onkeydown = event => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {event.preventDefault(); $('journalComposer').requestSubmit()}
    };
    $('journalComposer').onsubmit = event => {
      event.preventDefault();
      const button = $('journalSave');
      if (button.disabled) return;
      button.disabled = true;
      action(addJournalEntry(input.value).then(saved => {
        if (!saved) return;
        input.value = '';
        sync();
        input.focus();
      }).finally(() => {if (button.isConnected) button.disabled = !input.value.trim()}));
    };
    requestAnimationFrame(sync);
  } else if (document.activeElement !== $('journalInput')) {
    $('journalInput').value = journalDraft;
    $('journalSave').disabled = !journalDraft.trim();
  }
  $('pool').innerHTML = '';
  renderJournalEntries();
}

async function addJournalEntry(text) {
  text = text.trim();
  if (!text) return false;
  const now = new Date().toISOString();
  await change(state => {
    state.journal = Array.isArray(state.journal) ? state.journal : [];
    state.journal.push({id:uuid(), text, created:now});
  });
  journalDraft = '';
  return true;
}

function removeJournalEntry(entry) {
  return change(state => {state.journal = (state.journal || []).filter(item => item.id !== entry.id)}).then(() => {
    toast('Entry deleted'); clearTimeout(toastTimer);
    const undo = document.createElement('button');
    undo.className = 'undo'; undo.textContent = 'Undo';
    undo.onclick = () => action(change(state => {
      state.journal = Array.isArray(state.journal) ? state.journal : [];
      if (!state.journal.some(item => item.id === entry.id)) state.journal.push(entry);
    }).then(() => toast('Entry restored')));
    $('toast').append(undo);
    toastTimer = setTimeout(() => $('toast').classList.remove('toast-show'), 12000);
  });
}

function journalForm(entry) {
  const isNew = !entry;
  const created = entry ? new Date(entry.created) : null;
  const stamp = entry ? '<p class="hint journal-stamp">Written ' + esc(journalStamp.format(created)) +
    (entry.updated && entry.updated !== entry.created ? ' · Edited ' + esc(journalStamp.format(new Date(entry.updated))) : '') + '</p>' : '';
  dialog(isNew ? 'New journal entry' : 'Journal entry', stamp + '<form id="journalForm"><label>Entry<textarea id="journalField" rows="9" maxlength="' + JOURNAL_LIMIT + '" required placeholder="What’s on your mind?"></textarea></label>' +
    '<div class="actions">' + (isNew ? '<span class="journal-hint">⌘↩ to save</span>' : '<button type="button" class="mini-link" id="removeEntry">Delete entry</button>') +
    '<button type="button" class="secondary" data-close>Cancel</button><button class="primary">Save</button></div></form>');
  const field = $('journalField');
  field.value = isNew ? journalDraft : entry.text;
  // A new entry shares the composer draft, so closing the dialog does not lose it.
  if (isNew) field.oninput = () => {journalDraft = field.value};
  field.onkeydown = event => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {event.preventDefault(); $('journalForm').requestSubmit()}
  };
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
  if (!isNew) $('removeEntry').onclick = () => action(removeJournalEntry(entry).then(closeDialog));
  $('journalForm').onsubmit = async event => {
    event.preventDefault();
    const text = field.value.trim();
    if (!text) return;
    try {
      if (isNew) await addJournalEntry(text);
      else if (text !== entry.text) await change(state => {
        const current = (state.journal || []).find(item => item.id === entry.id);
        if (!current) throw Error('This entry no longer exists.');
        current.text = text;
        current.updated = new Date().toISOString();
      });
      closeDialog();
      toast(isNew ? 'Entry saved' : 'Entry updated');
    } catch (error) {toast(error.message)}
  };
}

function journalSnippet(text, query) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = query ? flat.toLocaleLowerCase().indexOf(query) : -1;
  const start = at > 40 ? at - 30 : 0;
  const part = flat.slice(start, start + 110);
  return (start ? '…' : '') + part + (start + 110 < flat.length ? '…' : '');
}

$('tasks').addEventListener('click', event => {
  const entry = event.target.closest('.journal-entry');
  if (!entry) return;
  const record = journalEntries().find(item => item.id === entry.dataset.entry);
  if (!record) return;
  if (event.target.closest('[data-expand-entry]')) {
    if (expandedEntries.has(record.id)) expandedEntries.delete(record.id);
    else expandedEntries.add(record.id);
    renderJournalEntries();
    document.querySelector('.journal-entry[data-entry="' + CSS.escape(record.id) + '"] [data-expand-entry]')?.focus();
    return;
  }
  // Clicking the text opens it for editing, but selecting text to copy does not.
  if (event.target.closest('[data-edit-entry]') || (event.target.closest('.journal-text') && getSelection().isCollapsed)) journalForm(record);
});

$('newJournal').onclick = () => journalForm();
document.addEventListener('keydown', event => {
  if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'j' && !$('dialog').open) {
    event.preventDefault();
    if (view === 'journal' && $('journalInput')) $('journalInput').focus();
    else journalForm();
  }
});
