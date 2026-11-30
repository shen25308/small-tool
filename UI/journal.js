'use strict';
// Journal entries live beside tasks in Workspace.json under `journal`, and the
// unsaved draft under `journalDraft`. The native host stores unknown workspace
// keys as-is, like `labels`.
const JOURNAL_LIMIT = 50000;
const JOURNAL_PAGE = 60;
let journalDraft = '', journalDraftLoaded = false, journalDraftTimer;
let journalShown = JOURNAL_PAGE, journalSaving = false;
let journalCache = {source:null, list:[]};
const expandedEntries = new Set();
const journalDay = new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric'});
const journalDayWithYear = new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric', year:'numeric'});
const journalTime = new Intl.DateTimeFormat('en-US', {hour:'numeric', minute:'2-digit'});
const journalStamp = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'});

// Newest first. Every save replaces `data`, so the array identity marks a change.
function journalEntries() {
  if (journalCache.source !== data.journal) {
    const rows = [];
    for (const entry of Array.isArray(data.journal) ? data.journal : []) {
      if (!entry || typeof entry.id !== 'string' || typeof entry.text !== 'string') continue;
      const time = Date.parse(entry.created);
      if (!Number.isNaN(time)) rows.push([time, entry]);
    }
    journalCache = {source:data.journal, list:rows.sort((a, b) => b[0] - a[0]).map(row => row[1])};
  }
  return journalCache.list;
}
const journalDayKey = entry => day(new Date(entry.created));

function journalDayLabel(key) {
  if (key === day()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === day(yesterday)) return 'Yesterday';
  const date = new Date(key + 'T12:00:00');
  return (date.getFullYear() === new Date().getFullYear() ? journalDay : journalDayWithYear).format(date);
}

// The draft survives view changes, a closed dialog, and quitting the app.
function loadJournalDraft() {
  if (journalDraftLoaded) return;
  journalDraftLoaded = true;
  if (typeof data.journalDraft === 'string') journalDraft = data.journalDraft;
}
function saveJournalDraft() {
  clearTimeout(journalDraftTimer);
  if (locked || !journalDraftLoaded || (data.journalDraft || '') === journalDraft) return;
  const text = journalDraft;
  // Quiet: nothing on screen depends on the stored draft.
  change(state => {if (text) state.journalDraft = text; else delete state.journalDraft}, true).catch(() => {});
}
function setJournalDraft(text) {
  journalDraft = text;
  clearTimeout(journalDraftTimer);
  journalDraftTimer = setTimeout(saveJournalDraft, 1200);
}

function journalToast(message, label, run) {
  toast(message); clearTimeout(toastTimer);
  const button = document.createElement('button');
  button.className = 'undo'; button.textContent = label;
  button.onclick = () => {$('toast').classList.remove('toast-show'); run()};
  $('toast').append(button);
  toastTimer = setTimeout(() => $('toast').classList.remove('toast-show'), 12000);
}

// Pasted text beyond the limit is cut off by the field, so say when that is close.
function journalCounter(field, node) {
  const length = field.value.length;
  node.hidden = length < JOURNAL_LIMIT * .9;
  node.textContent = length.toLocaleString('en-US') + ' / ' + JOURNAL_LIMIT.toLocaleString('en-US') + (length >= JOURNAL_LIMIT ? ' · Limit reached' : '');
  node.classList.toggle('at-limit', length >= JOURNAL_LIMIT);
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
    '<button type="button" class="journal-more mini-link" data-expand-entry aria-expanded="' + open + '"' + (open ? '' : ' hidden') + '>' + (open ? 'Show less' : 'Show more') + '</button>' +
    '</article>';
}

// Long entries collapse to a few lines. Show the toggle only when text is cut off.
// Read every height before writing, so a long list is laid out once.
function measureJournal() {
  const texts = [...document.querySelectorAll('#journalEntries .journal-entry:not(.expanded) .journal-text')];
  const clipped = texts.map(text => text.scrollHeight > text.clientHeight + 1);
  texts.forEach((text, i) => {text.nextElementSibling.hidden = !clipped[i]});
}

function renderJournalEntries() {
  const all = journalEntries();
  const shown = all.slice(0, journalShown);
  // Finish the last visible day so its heading count stays accurate.
  while (shown.length < all.length && journalDayKey(all[shown.length]) === journalDayKey(shown.at(-1))) shown.push(all[shown.length]);
  const groups = new Map();
  for (const entry of shown) {
    const key = journalDayKey(entry);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const older = all.length - shown.length;
  $('journalEntries').innerHTML = all.length ? [...groups].map(([key, rows]) =>
    '<section class="journal-day"><h2>' + esc(journalDayLabel(key)) + '<span>' + rows.length + '</span></h2>' + rows.map(journalEntry).join('') + '</section>').join('') +
    (older ? '<button type="button" class="secondary journal-older" data-older-entries>Show older entries (' + older.toLocaleString('en-US') + ')</button>' : '') :
    '<div class="empty task-empty">Jot down an idea, an observation, or a reflection. Entries are kept on this Mac with your tasks.</div>';
  measureJournal();
}

function renderJournal() {
  loadJournalDraft();
  // Keep the composer in place so a re-render never interrupts typing.
  if (!$('journalComposer')) {
    $('tasks').innerHTML = '<form id="journalComposer" class="journal-composer"><label class="reader-only" for="journalInput">New journal entry</label>' +
      '<textarea id="journalInput" rows="1" maxlength="' + JOURNAL_LIMIT + '" placeholder="What’s on your mind?"></textarea>' +
      '<div class="journal-composer-actions"><span class="journal-count" id="journalCount" hidden></span><span class="journal-hint">⌘↩ to save</span>' +
      '<button class="primary" id="journalSave">Save entry</button></div><span class="reader-only" role="status" id="journalStatus"></span></form>' +
      '<div id="journalEntries"></div>';
    const input = $('journalInput');
    input.value = journalDraft;
    input.oninput = () => {setJournalDraft(input.value); sizeJournalComposer()};
    input.onblur = saveJournalDraft;
    input.onkeydown = event => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {event.preventDefault(); $('journalComposer').requestSubmit()}
    };
    $('journalComposer').onsubmit = event => {
      event.preventDefault();
      if (journalSaving || !input.value.trim()) return;
      journalSaving = true;
      sizeJournalComposer();
      action(addJournalEntry(input.value).then(() => {
        if (!input.isConnected) return;
        input.value = '';
        input.focus();
        // Announce the save without a visible toast. The new entry appears below.
        $('journalStatus').textContent = '';
        setTimeout(() => {if ($('journalStatus')) $('journalStatus').textContent = 'Entry saved'}, 60);
      }).finally(() => {journalSaving = false; sizeJournalComposer()}));
    };
    requestAnimationFrame(sizeJournalComposer);
  } else syncJournalComposer();
  $('pool').innerHTML = '';
  renderJournalEntries();
}

function syncJournalComposer() {
  const input = $('journalInput');
  if (!input || document.activeElement === input) return;
  input.value = journalDraft;
  sizeJournalComposer();
}

function sizeJournalComposer() {
  const input = $('journalInput');
  if (!input) return;
  $('journalSave').disabled = journalSaving || !input.value.trim();
  journalCounter(input, $('journalCount'));
  input.style.height = '0';
  input.style.height = Math.min(input.scrollHeight, 360) + 'px';
}

async function addJournalEntry(text) {
  text = text.trim();
  if (!text) return;
  const now = new Date().toISOString();
  await change(state => {
    state.journal = Array.isArray(state.journal) ? state.journal : [];
    state.journal.push({id:uuid(), text, created:now});
    delete state.journalDraft;
  });
  journalDraft = '';
  clearTimeout(journalDraftTimer);
}

function removeJournalEntry(entry) {
  return change(state => {state.journal = (Array.isArray(state.journal) ? state.journal : []).filter(item => item?.id !== entry.id)}).then(() => {
    journalToast('Entry deleted', 'Undo', () => action(change(state => {
      state.journal = Array.isArray(state.journal) ? state.journal : [];
      if (!state.journal.some(item => item?.id === entry.id)) state.journal.push(entry);
    }).then(() => toast('Entry restored'))));
  });
}

// `restored` reopens an edit that was closed before it was saved.
function journalForm(entry, restored) {
  loadJournalDraft();
  const isNew = !entry;
  // Return keyboard focus to the entry's Edit button once the list is drawn again.
  const fromList = entry && document.activeElement?.closest?.('[data-edit-entry]');
  const stamp = entry ? '<p class="hint journal-stamp">Written ' + esc(journalStamp.format(new Date(entry.created))) +
    (entry.updated && entry.updated !== entry.created ? ' · Edited ' + esc(journalStamp.format(new Date(entry.updated))) : '') + '</p>' : '';
  dialog(isNew ? 'New journal entry' : 'Journal entry', stamp + '<form id="journalForm"><label>Entry<textarea id="journalField" rows="1" maxlength="' + JOURNAL_LIMIT + '" required placeholder="What’s on your mind?"></textarea></label>' +
    '<div class="journal-count" id="journalFieldCount" hidden></div>' +
    '<div class="actions">' + (isNew ? '<span class="journal-hint">⌘↩ to save</span>' : '<button type="button" class="mini-link" id="removeEntry">Delete entry</button>') +
    '<button type="button" class="secondary" data-close>Cancel</button><button class="primary">Save</button></div></form>');
  const field = $('journalField');
  field.value = restored ?? (isNew ? journalDraft : entry.text);
  let settled = false, busy = false;
  const size = () => {
    journalCounter(field, $('journalFieldCount'));
    field.style.height = '0';
    field.style.height = Math.min(field.scrollHeight + 2, Math.max(180, innerHeight * .55)) + 'px';
  };
  field.oninput = () => {if (isNew) setJournalDraft(field.value); size()};
  field.onkeydown = event => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {event.preventDefault(); $('journalForm').requestSubmit()}
  };
  size();
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
  // Continue a draft at its end. Open a saved entry at its beginning, like a page.
  field.scrollTop = isNew ? field.scrollHeight : 0;
  if (!isNew) $('removeEntry').onclick = () => {
    if (busy) return;
    busy = true;
    action(removeJournalEntry(entry).then(() => {settled = true; closeDialog()}).finally(() => {busy = false}));
  };
  $('journalForm').onsubmit = async event => {
    event.preventDefault();
    const text = field.value.trim();
    if (!text) {toast(isNew ? 'Write something first.' : 'Write something first, or delete the entry.'); field.focus(); return}
    if (busy) return;
    busy = true;
    try {
      const changed = isNew || text !== entry.text;
      if (isNew) await addJournalEntry(text);
      else if (changed) await change(state => {
        const current = (Array.isArray(state.journal) ? state.journal : []).find(item => item?.id === entry.id);
        if (!current) throw Error('This entry no longer exists.');
        current.text = text;
        current.updated = new Date().toISOString();
      });
      settled = true;
      closeDialog();
      if (changed) toast(isNew ? 'Entry saved' : 'Entry updated');
    } catch (error) {toast(error.message)} finally {busy = false}
  };
  // Closing with Escape, Cancel, or the back button must not silently lose writing.
  $('dialog').addEventListener('close', () => {
    if (!field.isConnected) return;
    syncJournalComposer();
    if (fromList && view === 'journal') document.querySelector('.journal-entry[data-entry="' + CSS.escape(entry.id) + '"] [data-edit-entry]')?.focus();
    if (settled) return;
    const text = field.value;
    if (isNew) {
      if (text.trim()) {saveJournalDraft(); toast('Draft kept. Press ⌘J to continue.')}
    } else if (text.trim() !== entry.text) {
      journalToast('Edits discarded', 'Keep editing', () => {
        const current = journalEntries().find(item => item.id === entry.id);
        if (current) journalForm(current, text); else toast('This entry no longer exists.');
      });
    }
  }, {once:true});
}

function journalSnippet(text, query) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = query ? flat.toLocaleLowerCase().indexOf(query) : -1;
  const start = at > 40 ? at - 30 : 0;
  const part = flat.slice(start, start + 110);
  return (start ? '…' : '') + part + (start + 110 < flat.length ? '…' : '');
}

$('tasks').addEventListener('click', event => {
  if (event.target.closest('[data-older-entries]')) {
    const last = [...document.querySelectorAll('#journalEntries .journal-entry')].at(-1)?.dataset.entry;
    journalShown += JOURNAL_PAGE * 2;
    renderJournalEntries();
    // Continue from the first newly shown entry.
    const next = [...document.querySelectorAll('#journalEntries .journal-entry')];
    next[next.findIndex(node => node.dataset.entry === last) + 1]?.querySelector('[data-edit-entry]')?.focus({preventScroll:true});
    return;
  }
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

let journalResize = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(journalResize);
  journalResize = requestAnimationFrame(() => {if (view === 'journal' && $('journalEntries')) measureJournal()});
});

$('newJournal').onclick = () => journalForm();
document.addEventListener('keydown', event => {
  if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'j' && !$('dialog').open) {
    event.preventDefault();
    if (view === 'journal' && $('journalInput')) $('journalInput').focus();
    else journalForm();
  }
});
