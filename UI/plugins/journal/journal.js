'use strict';
// Journal plugin: dated entries with titles, Markdown, #tags, and project links.
// Filter by month, tag, project, or text; export to Markdown or JSON; save text
// from other apps through the macOS Service "Shishi: Save Selection to Journal".
// Data lives in data.plugins.journal: {entries:[...], draft:{title,text,project}}.
(() => {
  const ID = 'journal';
  const VIEW = Shishi.viewKey(ID, 'entries');
  const LIMIT = 50000, TITLE_LIMIT = 160, PAGE = 60, TAG_CHIPS = 18;
  const md = JournalMarkdown;
  const fmt = {
    day: new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric'}),
    dayYear: new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric', year:'numeric'}),
    time: new Intl.DateTimeFormat('en-US', {hour:'numeric', minute:'2-digit'}),
    stamp: new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'}),
    month: new Intl.DateTimeFormat('en-US', {month:'long', year:'numeric'}),
    short: new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric'}),
    long: new Intl.DateTimeFormat('en-US', {month:'long', day:'numeric', year:'numeric'}),
  };
  const isBox = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const str = value => typeof value === 'string' ? value : '';

  // ---------- Storage ----------
  const box = () => Shishi.store(ID);
  const save = (fn, quiet) => Shishi.update(ID, fn, quiet);
  const listIn = state => Array.isArray(state.entries) ? state.entries : (state.entries = []);
  const setField = (target, key, value) => { if (value) target[key] = value; else delete target[key] };

  // Rendered HTML and tags, per entry, kept until its text changes.
  const parsed = new Map();
  function parse(entry) {
    let item = parsed.get(entry.id);
    if (!item || item.text !== entry.text) {
      const tags = new Map();
      const html = md.render(entry.text, {headingLevel:4, tag:name => {
        const key = name.toLocaleLowerCase();
        if (!tags.has(key)) tags.set(key, name);
        return '<button type="button" class="md-tag" data-journal-tag="' + esc(key) + '" title="Show entries tagged #' + esc(name) + '">#' + esc(name) + '</button>';
      }});
      item = {text:entry.text, html, tags};
      parsed.set(entry.id, item);
    }
    return item;
  }

  // Valid entries, newest first. Every save replaces the array, which resets the cache.
  let cache = {source:undefined, ready:false, list:[]};
  function entries() {
    const source = box().entries;
    if (cache.source !== source || !cache.ready) {
      const rows = [];
      for (const entry of Array.isArray(source) ? source : []) {
        if (!entry || typeof entry.id !== 'string' || typeof entry.text !== 'string') continue;
        const time = Date.parse(entry.created);
        if (!Number.isNaN(time)) rows.push([time, entry]);
      }
      rows.sort((a, b) => b[0] - a[0]);
      cache = {source, ready:true, list:rows.map(row => row[1])};
    }
    return cache.list;
  }
  const dayKey = entry => day(new Date(entry.created));
  const monthKey = entry => dayKey(entry).slice(0, 7);
  function tagCounts() {
    entries();
    if (!cache.tags) {
      const counts = new Map();
      for (const entry of cache.list) for (const [key, name] of parse(entry).tags) {
        const row = counts.get(key) || {key, name, count:0};
        row.count++;
        counts.set(key, row);
      }
      cache.tags = [...counts.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    }
    return cache.tags;
  }
  function counted(keyOf) {
    const counts = new Map();
    for (const entry of entries()) { const key = keyOf(entry); if (key) counts.set(key, (counts.get(key) || 0) + 1) }
    return counts;
  }
  const snippet = (text, query = '') => {
    const flat = text.replace(/[#>*_`~[\]()|-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const at = query ? flat.toLocaleLowerCase().indexOf(query) : -1;
    const start = at > 40 ? at - 30 : 0;
    return (start ? '…' : '') + flat.slice(start, start + 110) + (start + 110 < flat.length ? '…' : '');
  };
  const heading = entry => entry.title || snippet(entry.text) || 'Untitled';
  const haystack = entry => [entry.title, entry.text, entry.project && projectLabel(entry.project), entry.source?.app]
    .filter(Boolean).join('\n').toLocaleLowerCase();

  // ---------- Filters ----------
  const filters = {q:'', month:'', tag:'', project:''};
  let shown = PAGE, allTags = false;
  const filtering = () => !!(filters.q.trim() || filters.month || filters.tag || filters.project);
  function matches(entry) {
    if (filters.month && monthKey(entry) !== filters.month) return false;
    if (filters.project && entry.project !== filters.project) return false;
    if (filters.tag && !parse(entry).tags.has(filters.tag)) return false;
    const q = filters.q.trim().toLocaleLowerCase();
    return !q || haystack(entry).includes(q);
  }
  const visible = () => filtering() ? entries().filter(matches) : entries();
  function setFilters(next) {
    Object.assign(filters, next);
    shown = PAGE;
    if (view !== VIEW) go(VIEW);
    else { renderToolbar(); renderEntries() }
    document.querySelector('main .content').scrollTop = 0;
  }

  // ---------- Draft ----------
  // The unsaved entry (composer and new-entry editor share it) survives quitting.
  let draft = null, draftTimer;
  function loadDraft() {
    if (!draft) {
      const stored = isBox(box().draft) ? box().draft : {};
      draft = {title:str(stored.title), text:str(stored.text), project:str(stored.project)};
    }
    return draft;
  }
  const draftEmpty = value => !value.title.trim() && !value.text.trim();
  function saveDraft() {
    clearTimeout(draftTimer);
    if (!draft || locked) return;
    const stored = isBox(box().draft) ? box().draft : null;
    const empty = draftEmpty(draft);
    if (empty ? !stored : stored && stored.title === draft.title && stored.text === draft.text && str(stored.project) === draft.project) return;
    const value = {...draft};
    // Quiet: nothing on screen depends on the stored copy, so typing is never interrupted.
    save(state => {
      if (empty) delete state.draft;
      else { state.draft = {title:value.title, text:value.text}; setField(state.draft, 'project', value.project) }
    }, true).catch(() => {});
  }
  function setDraft(changes) {
    Object.assign(loadDraft(), changes);
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 1200);
  }

  // ---------- Saving ----------
  async function addEntry(value, source) {
    const entry = {id:uuid(), text:value.text.trim(), created:new Date().toISOString()};
    setField(entry, 'title', value.title?.trim());
    setField(entry, 'project', value.project);
    if (source) entry.source = source;
    await save(state => {
      listIn(state).push(entry);
      if (!source) delete state.draft;
    });
    if (!source) { draft = {title:'', text:'', project:''}; clearTimeout(draftTimer) }
    return entry;
  }
  function removeEntry(entry) {
    return save(state => { state.entries = listIn(state).filter(item => item?.id !== entry.id) }).then(() => {
      actionToast('Entry deleted', 'Undo', () => action(save(state => {
        if (!listIn(state).some(item => item?.id === entry.id)) listIn(state).push(entry);
      }).then(() => toast('Entry restored'))));
    });
  }
  function actionToast(message, label, run) {
    toast(message); clearTimeout(toastTimer);
    const button = document.createElement('button');
    button.className = 'undo'; button.textContent = label;
    button.onclick = () => { $('toast').classList.remove('toast-show'); run() };
    $('toast').append(button);
    toastTimer = setTimeout(() => $('toast').classList.remove('toast-show'), 12000);
  }
  // Tell the person when a new entry is hidden by the filters they set.
  function afterAdd(entry) {
    if (view === VIEW && filtering() && !matches(entry)) actionToast('Entry saved. The current filter hides it.', 'Clear filters', () => setFilters({q:'', month:'', tag:'', project:''}));
  }

  // ---------- Markdown export ----------
  function entryMarkdown(entry, level = 1) {
    const text = level > 1 ? demote(entry.text.trim(), level) : entry.text.trim();
    return entry.title && level === 1 ? '# ' + entry.title + '\n\n' + text : text;
  }
  // Headings inside an entry move below the export's own headings.
  function demote(text, by) {
    let fenced = false;
    return text.split('\n').map(line => {
      if (/^ {0,3}(`{3,}|~{3,})/.test(line)) fenced = !fenced;
      return !fenced && /^ {0,3}#{1,6}[ \t]/.test(line) ? '#'.repeat(by) + line.trimStart() : line;
    }).join('\n').replace(/^#{7,}/gm, '######');
  }
  function toMarkdown(list) {
    const rows = [...list].reverse();
    let out = '# Journal\n\n_Exported from Shishi on ' + fmt.long.format(new Date()) + ' · ' + rows.length + (rows.length === 1 ? ' entry' : ' entries') + '_\n';
    let last = '';
    for (const entry of rows) {
      const created = new Date(entry.created);
      if (dayKey(entry) !== last) { last = dayKey(entry); out += '\n## ' + fmt.dayYear.format(created) + '\n' }
      out += '\n### ' + fmt.time.format(created) + (entry.title ? ' · ' + entry.title : '') + '\n\n';
      const notes = [entry.project && 'Project: ' + projectLabel(entry.project), entry.source?.app && 'From ' + entry.source.app,
        entry.updated && entry.updated !== entry.created && 'Edited ' + fmt.stamp.format(new Date(entry.updated))].filter(Boolean);
      if (notes.length) out += '_' + notes.join(' · ') + '_\n\n';
      out += demote(entry.text.trim(), 3) + '\n';
    }
    return out;
  }
  function toJSON(list) {
    return JSON.stringify({format:'shishi-journal', version:1, exported:new Date().toISOString(),
      entries:[...list].reverse().map(entry => ({id:entry.id, title:entry.title || '', text:entry.text,
        tags:[...parse(entry).tags.values()], project:entry.project || null, created:entry.created,
        updated:entry.updated || null, source:entry.source || null}))}, null, 2) + '\n';
  }
  function exportDialog() {
    const all = entries(), now = visible(), narrowed = filtering() && now.length !== all.length;
    const option = (name, value, label, checked) => '<label class="toggle-label"><input type="radio" name="' + name + '" value="' + value + '"' + (checked ? ' checked' : '') + '>' + label + '</label>';
    dialog('Export journal', all.length ? '<form id="journalExportForm" class="journal-export">' +
      '<fieldset><legend>Entries</legend>' + option('scope', 'all', 'All entries <small>' + all.length + '</small>', !narrowed) +
      (narrowed ? option('scope', 'shown', 'Entries matching the current filter <small>' + now.length + '</small>', true) : '') + '</fieldset>' +
      '<fieldset><legend>Format</legend>' + option('format', 'md', 'Markdown <small>.md · opens in any editor, converts to Word or PDF</small>', true) +
      option('format', 'json', 'JSON <small>.json · complete data, for backup or scripts</small>', false) + '</fieldset>' +
      '<p class="hint">Entries are listed oldest first, grouped by day, with titles, projects, and tags kept in the text.</p>' +
      '<div class="actions"><button type="button" class="secondary" id="journalCopy">Copy</button><button class="primary">Save file…</button></div></form>' :
      '<p class="hint">There is nothing to export yet.</p><div class="actions"><button type="button" class="primary" data-close>Done</button></div>');
    const form = $('journalExportForm');
    if (!form) return;
    const output = () => {
      const list = form.elements.scope.value === 'shown' ? now : all;
      const json = form.elements.format.value === 'json';
      const stem = 'Journal ' + (form.elements.scope.value === 'shown' && filters.month ? filters.month : day());
      return {text:json ? toJSON(list) : toMarkdown(list), name:stem + (json ? '.json' : '.md'), count:list.length};
    };
    $('journalCopy').onclick = () => { const out = output(); action(Shishi.copyText(out.text).then(() => toast('Copied ' + out.count + (out.count === 1 ? ' entry' : ' entries')))) };
    form.onsubmit = event => {
      event.preventDefault();
      const out = output();
      const buttons = [...form.querySelectorAll('button')];
      buttons.forEach(button => { button.disabled = true });
      action(Shishi.saveFile(out.name, out.text).then(name => { if (name) { closeDialog(); toast('Exported to “' + name + '”') } })
        .finally(() => buttons.forEach(button => { button.disabled = false })));
    };
  }

  // ---------- Journal view ----------
  function renderView(root) {
    loadDraft();
    // Keep the composer and filter fields in place so a re-render never interrupts typing.
    if (!$('journalComposer')) {
      root.innerHTML = '<form id="journalComposer" class="journal-composer"><label class="reader-only" for="journalInput">New journal entry</label>' +
        '<textarea id="journalInput" rows="1" maxlength="' + LIMIT + '" placeholder="What’s on your mind?"></textarea>' +
        '<div class="journal-composer-actions"><span class="journal-target" id="journalTarget"></span><span class="journal-count" id="journalCount" hidden></span>' +
        '<span class="journal-hint">⌘↩ to save</span>' +
        '<button type="button" class="secondary" id="journalExpand" title="Add a title, formatting, and a project">Full editor</button>' +
        '<button class="primary" id="journalSave">Save entry</button></div>' +
        '<span class="reader-only" role="status" id="journalStatus"></span></form>' +
        '<div class="journal-filters" role="search"><input id="journalQuery" type="search" placeholder="Search journal" aria-label="Search journal" autocomplete="off">' +
        '<select id="journalMonth" aria-label="Month"></select><select id="journalProjectFilter" aria-label="Project"></select>' +
        '<button type="button" class="secondary" id="journalExport">Export…</button></div>' +
        '<div id="journalTags" class="journal-tags"></div><div id="journalSummary" class="journal-summary"></div><div id="journalEntries"></div>';
      bindComposer();
      $('journalQuery').oninput = () => { filters.q = $('journalQuery').value; shown = PAGE; renderToolbar(); renderEntries() };
      $('journalMonth').onchange = () => setFilters({month:$('journalMonth').value});
      $('journalProjectFilter').onchange = () => setFilters({project:$('journalProjectFilter').value});
      $('journalExport').onclick = exportDialog;
    } else syncComposer();
    renderToolbar();
    renderEntries();
  }

  function bindComposer() {
    const input = $('journalInput');
    input.value = draft.text;
    input.oninput = () => { setDraft({text:input.value}); sizeComposer() };
    input.onblur = saveDraft;
    input.onkeydown = event => editorKeys(event, input, () => $('journalComposer').requestSubmit());
    $('journalExpand').onclick = () => { setDraft({text:input.value}); editor(null) };
    let saving = false;
    $('journalComposer').onsubmit = event => {
      event.preventDefault();
      if (saving || !input.value.trim()) return;
      saving = true;
      $('journalSave').disabled = true;
      const project = filters.project || draft.project;
      action(addEntry({title:draft.title, text:input.value, project}).then(entry => {
        if (input.isConnected) {
          input.value = '';
          input.focus();
          // Announce the save without a toast. The entry appears below.
          $('journalStatus').textContent = '';
          setTimeout(() => { if ($('journalStatus')) $('journalStatus').textContent = 'Entry saved' }, 60);
        }
        afterAdd(entry);
      }).finally(() => { saving = false; sizeComposer() }));
    };
    requestAnimationFrame(sizeComposer);
  }
  function syncComposer() {
    const input = $('journalInput');
    if (!input || document.activeElement === input) return;
    input.value = loadDraft().text;
    sizeComposer();
  }
  function sizeComposer() {
    const input = $('journalInput');
    if (!input) return;
    $('journalSave').disabled = !input.value.trim();
    counter(input, $('journalCount'));
    input.style.height = '0';
    input.style.height = Math.min(input.scrollHeight, 360) + 'px';
  }
  // Pasted text beyond the limit is cut off by the field, so show the count near it.
  function counter(field, node) {
    const length = field.value.length;
    node.hidden = length < LIMIT * .9;
    node.textContent = length.toLocaleString('en-US') + ' / ' + LIMIT.toLocaleString('en-US') + (length >= LIMIT ? ' · Limit reached' : '');
    node.classList.toggle('at-limit', length >= LIMIT);
  }

  function renderToolbar() {
    const all = entries();
    const months = counted(monthKey), projects = counted(entry => entry.project);
    if (filters.month) months.set(filters.month, months.get(filters.month) || 0);
    if (filters.project) projects.set(filters.project, projects.get(filters.project) || 0);
    const monthLabel = key => fmt.month.format(new Date(key + '-15T12:00:00'));
    const select = (node, label, rows, current, name) => {
      node.innerHTML = '<option value="">' + label + '</option>' + rows.map(([key, count]) =>
        '<option value="' + esc(key) + '"' + (key === current ? ' selected' : '') + '>' + esc(name(key)) + ' (' + count + ')</option>').join('');
      node.value = current;
    };
    select($('journalMonth'), 'All months', [...months].sort((a, b) => b[0].localeCompare(a[0])), filters.month, monthLabel);
    select($('journalProjectFilter'), 'All projects', [...projects].sort((a, b) => projectLabel(a[0]).localeCompare(projectLabel(b[0]))), filters.project, projectLabel);
    $('journalProjectFilter').hidden = !projects.size;
    $('journalMonth').hidden = months.size < 2 && !filters.month;
    $('journalExport').disabled = !all.length;
    if (document.activeElement !== $('journalQuery')) $('journalQuery').value = filters.q;
    $('journalQuery').closest('.journal-filters').hidden = !all.length;

    const tags = tagCounts();
    let chips = allTags ? tags : tags.slice(0, TAG_CHIPS);
    if (filters.tag && !chips.some(row => row.key === filters.tag)) chips = [...chips, tags.find(row => row.key === filters.tag) || {key:filters.tag, name:filters.tag, count:0}];
    $('journalTags').innerHTML = tags.length ? '<span class="journal-tags-label">Tags</span>' + chips.map(row =>
      '<button type="button" data-journal-tag="' + esc(row.key) + '" aria-pressed="' + (row.key === filters.tag) + '">#' + esc(row.name) + '<span>' + row.count + '</span></button>').join('') +
      (tags.length > TAG_CHIPS ? '<button type="button" class="mini-link" data-journal-all-tags>' + (allTags ? 'Fewer' : 'All ' + tags.length + ' tags') + '</button>' : '') : '';

    const count = visible().length;
    $('journalSummary').innerHTML = filtering() ? count + ' of ' + all.length + (all.length === 1 ? ' entry' : ' entries') +
      ' <button type="button" class="mini-link" data-journal-clear>Clear filters</button>' : '';
    $('journalTarget').innerHTML = filters.project ? 'Saves to <b>' + esc(projectLabel(filters.project)) + '</b>' : '';
  }

  const expanded = new Set();
  function dayLabel(key) {
    if (key === day()) return 'Today';
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (key === day(yesterday)) return 'Yesterday';
    const date = new Date(key + 'T12:00:00');
    return (date.getFullYear() === new Date().getFullYear() ? fmt.day : fmt.dayYear).format(date);
  }
  function entryHTML(entry) {
    const created = new Date(entry.created), open = expanded.has(entry.id), when = esc(fmt.stamp.format(created));
    const notes = [];
    if (entry.updated && entry.updated !== entry.created) notes.push('<span class="journal-note" title="Edited ' + esc(fmt.stamp.format(new Date(entry.updated))) + '">Edited</span>');
    if (entry.source?.app) notes.push('<span class="journal-note">From ' + esc(entry.source.app) + '</span>');
    return '<article class="journal-entry' + (open ? ' expanded' : '') + '" data-entry="' + esc(entry.id) + '">' +
      '<div class="journal-meta"><time datetime="' + esc(entry.created) + '" title="' + when + '">' + esc(fmt.time.format(created)) + '</time>' + notes.join('') +
      (entry.project ? '<button type="button" class="journal-project" data-journal-filter-project="' + esc(entry.project) + '" title="Show entries for this project">' + esc(projectLabel(entry.project)) + '</button>' : '') +
      '<span class="journal-actions"><button type="button" class="mini-link" data-copy-entry aria-label="Copy entry from ' + when + '">Copy</button>' +
      '<button type="button" class="mini-link" data-edit-entry aria-label="Edit entry from ' + when + '">Edit</button></span></div>' +
      (entry.title ? '<h3 class="journal-title">' + esc(entry.title) + '</h3>' : '') +
      '<div class="journal-body md">' + parse(entry).html + '</div>' +
      '<button type="button" class="journal-more mini-link" data-expand-entry aria-expanded="' + open + '"' + (open ? '' : ' hidden') + '>' + (open ? 'Show less' : 'Show more') + '</button></article>';
  }
  function renderEntries() {
    const all = visible();
    const list = all.slice(0, shown);
    // Finish the last visible day so its heading count stays accurate.
    while (list.length && list.length < all.length && dayKey(all[list.length]) === dayKey(list.at(-1))) list.push(all[list.length]);
    const groups = new Map();
    for (const entry of list) {
      const key = dayKey(entry);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    const older = all.length - list.length;
    $('journalEntries').innerHTML = list.length ? [...groups].map(([key, rows]) =>
      '<section class="journal-day"><h2>' + esc(dayLabel(key)) + '<span>' + rows.length + '</span></h2>' + rows.map(entryHTML).join('') + '</section>').join('') +
      (older ? '<button type="button" class="secondary journal-older" data-older-entries>Show older entries (' + older.toLocaleString('en-US') + ')</button>' : '') :
      filtering() ? '<div class="empty task-empty">No entries match. <button type="button" class="mini-link" data-journal-clear>Clear filters</button></div>' :
      '<div class="empty task-empty">Jot down an idea, an observation, or a reflection. Use Markdown for structure and #tags to group entries. Entries stay on this Mac.</div>';
    measure();
  }
  // Long entries collapse. Show the toggle only where text is cut off.
  // Read every height before writing, so a long list is laid out once.
  function measure() {
    const bodies = [...document.querySelectorAll('#journalEntries .journal-entry:not(.expanded) .journal-body')];
    const clipped = bodies.map(body => body.scrollHeight > body.clientHeight + 1);
    bodies.forEach((body, i) => { body.classList.toggle('clipped', clipped[i]); body.nextElementSibling.hidden = !clipped[i] });
  }
  let resizeFrame = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => { if (view === VIEW && $('journalEntries')) measure() });
  });

  // Bring an entry into view, for search results and project links.
  function reveal(id) {
    Object.assign(filters, {q:'', month:'', tag:'', project:''});
    const index = entries().findIndex(entry => entry.id === id);
    if (index < 0) { toast('This entry no longer exists.'); return }
    shown = Math.max(PAGE, index + 1);
    if (view !== VIEW) go(VIEW); else { renderToolbar(); renderEntries() }
    const node = document.querySelector('.journal-entry[data-entry="' + CSS.escape(id) + '"]');
    if (!node) return;
    node.scrollIntoView({block:'center'});
    node.classList.remove('flash');
    void node.offsetWidth;
    node.classList.add('flash');
    node.querySelector('[data-edit-entry]').focus({preventScroll:true});
  }
  function openView() {
    if (view !== VIEW) go(VIEW);
    if (!$('dialog').open) $('journalInput')?.focus();
  }

  // ---------- Editor ----------
  function openNew() {
    if ($('dialog').open) {
      if ($('journalForm')?.dataset.mode === 'new') $('journalField').focus();
      else toast('Finish or close the open window first.');
      return;
    }
    editor(null);
  }
  const defaultProject = () => projectOfView() || (view === VIEW ? filters.project : '') || '';
  const projectOptions = current => '<option value="">No project</option>' +
    [...new Set([...data.projects, ...(current ? [current] : [])])].map(name =>
      '<option value="' + esc(name) + '"' + (name === current ? ' selected' : '') + '>' + esc(projectLabel(name)) + '</option>').join('');

  const FORMATS = [['bold', '<b>B</b>', 'Bold (⌘B)'], ['italic', '<i>I</i>', 'Italic (⌘I)'], ['heading', 'H', 'Heading'], null,
    ['list', '•', 'Bulleted list'], ['numbered', '1.', 'Numbered list'], ['task', '☐', 'Checklist'], ['quote', '❝', 'Quote'], null,
    ['code', '‹›', 'Code'], ['link', 'Link', 'Link'], ['tag', '#', 'Tag']];
  const HELP = [['**bold**', 'bold'], ['*italic*', 'italic'], ['# Heading', 'heading'], ['- item', 'bulleted list'], ['1. item', 'numbered list'],
    ['- [ ] item', 'checklist'], ['> quote', 'quote'], ['`code`', 'code'], ['[text](https://…)', 'link'], ['#idea', 'tag'],
    ['| a | b |', 'table, with |---|---| on the next line'], ['doi:10.1016/…', 'linked to doi.org; arXiv:2101.01234 too']];

  // `restored` reopens an edit that was closed before it was saved.
  function editor(entry, restored) {
    loadDraft();
    const isNew = !entry;
    const fromList = entry && document.activeElement?.closest?.('[data-edit-entry]');
    const start = restored || (isNew ? {...draft, project:draft.project || defaultProject()} :
      {title:entry.title || '', text:entry.text, project:entry.project || ''});
    const stamp = entry ? '<p class="hint journal-stamp">Written ' + esc(fmt.stamp.format(new Date(entry.created))) +
      (entry.updated && entry.updated !== entry.created ? ' · Edited ' + esc(fmt.stamp.format(new Date(entry.updated))) : '') +
      (entry.source?.app ? ' · From ' + esc(entry.source.app) : '') + '</p>' : '';
    dialog(isNew ? 'New journal entry' : 'Edit entry', stamp +
      '<form id="journalForm" class="journal-form" data-mode="' + (isNew ? 'new' : 'edit') + '">' +
      '<input id="journalTitle" class="journal-title-field" maxlength="' + TITLE_LIMIT + '" placeholder="Title (optional)" aria-label="Title" autocomplete="off">' +
      '<div class="journal-format"><div role="toolbar" aria-label="Formatting">' + FORMATS.map(item => item ? '<button type="button" data-md="' + item[0] +
        '" title="' + esc(item[2]) + '" aria-label="' + esc(item[2].replace(/ \(.*/, '')) + '">' + item[1] + '</button>' : '<span class="journal-format-gap"></span>').join('') +
      '</div><div class="journal-mode" role="group" aria-label="Mode"><button type="button" data-mode="write" aria-pressed="true">Write</button>' +
      '<button type="button" data-mode="preview" aria-pressed="false">Preview</button></div></div>' +
      '<label class="reader-only" for="journalField">Entry</label><textarea id="journalField" maxlength="' + LIMIT + '" placeholder="Write freely. Markdown, #tags, and links work here."></textarea>' +
      '<div id="journalPreview" class="journal-preview md" tabindex="0" aria-label="Preview" hidden></div>' +
      '<div class="journal-editor-meta"><label>Project<select id="journalFieldProject">' + projectOptions(start.project) + '</select></label>' +
      '<div class="journal-detected" id="journalDetected" aria-live="polite"></div><span class="journal-count" id="journalFieldCount" hidden></span></div>' +
      '<details class="journal-help"><summary>Formatting help</summary><dl>' + HELP.map(([code, label]) => '<dt><code>' + esc(code) + '</code></dt><dd>' + esc(label) + '</dd>').join('') + '</dl></details>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="mini-link journal-delete" id="removeEntry">Delete entry</button><button type="button" class="mini-link" id="copyEntry">Copy</button>') +
      '<span class="journal-hint">⌘↩ to save</span><button type="button" class="secondary" data-close>Cancel</button><button class="primary">Save</button></div></form>',
      {className:'wide journal-dialog'});

    const form = $('journalForm'), title = $('journalTitle'), field = $('journalField'), project = $('journalFieldProject'), preview = $('journalPreview');
    title.value = start.title;
    field.value = start.text;
    let settled = false, busy = false, tagTimer;
    const current = () => ({title:title.value, text:field.value, project:project.value});
    // Grow with the text, within a share of the window, so Save stays reachable in the floating list.
    const size = () => {
      counter(field, $('journalFieldCount'));
      const least = innerHeight < 600 ? 110 : 240;
      field.style.height = '0';
      field.style.height = Math.min(Math.max(field.scrollHeight + 2, least), Math.max(least, innerHeight * (innerHeight < 600 ? .34 : .58))) + 'px';
    };
    const detect = () => {
      const tags = [...md.tags(field.value).values()];
      $('journalDetected').innerHTML = tags.length ? 'Tags ' + tags.map(name => '<span class="md-tag">#' + esc(name) + '</span>').join('') :
        '<span class="hint">Type #tag anywhere to group entries.</span>';
    };
    const changed = () => { if (isNew) setDraft(current()); size(); clearTimeout(tagTimer); tagTimer = setTimeout(detect, 250) };
    field.oninput = changed;
    title.oninput = () => { if (isNew) setDraft(current()) };
    project.onchange = () => { if (isNew) setDraft(current()) };
    field.onkeydown = event => editorKeys(event, field, () => form.requestSubmit());
    title.onkeydown = event => {
      if (event.key === 'Enter' && !event.metaKey) { event.preventDefault(); field.focus() }
      else if (event.metaKey && event.key === 'Enter') { event.preventDefault(); form.requestSubmit() }
    };
    form.querySelector('[role=toolbar]').onclick = event => {
      const button = event.target.closest('[data-md]');
      if (button) format(field, button.dataset.md);
    };
    form.querySelector('.journal-mode').onclick = event => {
      const button = event.target.closest('[data-mode]');
      if (!button) return;
      const showing = button.dataset.mode === 'preview';
      if (showing) {
        preview.style.minHeight = field.offsetHeight + 'px';
        preview.innerHTML = field.value.trim() ? md.render(field.value, {headingLevel:3, tag:name => '<span class="md-tag">#' + esc(name) + '</span>'}) :
          '<p class="hint">Nothing to preview yet.</p>';
      }
      field.hidden = showing; preview.hidden = !showing;
      form.querySelectorAll('[data-mode]').forEach(node => node.setAttribute('aria-pressed', String(node === button)));
      form.querySelectorAll('[data-md]').forEach(node => { node.disabled = showing });
      if (!showing) field.focus();
    };
    size(); detect();
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
    // Continue a draft at its end. Open a saved entry at its beginning, like a page.
    field.scrollTop = isNew ? field.scrollHeight : 0;

    if (!isNew) {
      $('removeEntry').onclick = () => {
        if (busy) return;
        busy = true;
        action(removeEntry(entry).then(() => { settled = true; closeDialog() }).finally(() => { busy = false }));
      };
      $('copyEntry').onclick = () => action(copyEntry({...entry, ...valueOf(current())}));
    }
    form.onsubmit = async event => {
      event.preventDefault();
      const next = valueOf(current());
      if (!next.text && !next.title) { toast(isNew ? 'Write something first.' : 'Write something first, or delete the entry.'); field.focus(); return }
      if (busy) return;
      busy = true;
      try {
        let saved;
        const edited = !isNew && (next.text !== entry.text || next.title !== (entry.title || '') || next.project !== (entry.project || ''));
        if (isNew) saved = await addEntry(next);
        else if (edited) await save(state => {
          const target = listIn(state).find(item => item?.id === entry.id);
          if (!target) throw Error('This entry no longer exists.');
          target.text = next.text;
          setField(target, 'title', next.title);
          setField(target, 'project', next.project);
          target.updated = new Date().toISOString();
        });
        settled = true;
        closeDialog();
        if (isNew) { toast('Entry saved'); afterAdd(saved) } else if (edited) toast('Entry updated');
      } catch (error) { toast(error.message) } finally { busy = false }
    };
    // Closing with Escape, Cancel, or the back button must not silently lose writing.
    $('dialog').addEventListener('close', () => {
      if (!field.isConnected) return;
      syncComposer();
      if (fromList && view === VIEW) document.querySelector('.journal-entry[data-entry="' + CSS.escape(entry.id) + '"] [data-edit-entry]')?.focus();
      if (settled) return;
      const value = current();
      if (isNew) {
        if (!draftEmpty(value)) { setDraft(value); saveDraft(); toast('Draft kept. Press ⌘J to continue.') }
      } else {
        const next = valueOf(value);
        if (next.text !== entry.text || next.title !== (entry.title || '') || next.project !== (entry.project || ''))
          actionToast('Edits discarded', 'Keep editing', () => {
            const latest = entries().find(item => item.id === entry.id);
            if (latest) editor(latest, value); else toast('This entry no longer exists.');
          });
      }
    }, {once:true});
  }
  const valueOf = value => ({title:value.title.trim().slice(0, TITLE_LIMIT), text:value.text.trim(), project:value.project || ''});
  const copyEntry = entry => Shishi.copyText(entryMarkdown(entry)).then(() => toast('Copied as Markdown'));

  // Formatting inserts Markdown through the editing system, so ⌘Z undoes it.
  function replace(field, text, selectFrom, selectTo) {
    const start = field.selectionStart;
    field.focus();
    if (!document.execCommand('insertText', false, text)) {
      field.setRangeText(text, start, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input', {bubbles:true}));
    }
    field.setSelectionRange(start + selectFrom, start + selectTo);
  }
  function wrap(field, left, right, placeholder) {
    const {selectionStart:a, selectionEnd:b, value} = field;
    const chosen = value.slice(a, b);
    if (chosen && value.slice(a - left.length, a) === left && value.slice(b, b + right.length) === right) {
      field.setSelectionRange(a - left.length, b + right.length);
      replace(field, chosen, 0, chosen.length);
      return;
    }
    const inner = chosen || placeholder;
    replace(field, left + inner + right, left.length, left.length + inner.length);
  }
  const PREFIX = {heading:/^#{1,6} /, list:/^[-*+] (?!\[[ xX]\] )/, numbered:/^\d+[.)] /, task:/^[-*+] \[[ xX]\] /, quote:/^> ?/};
  function prefixLines(field, kind) {
    const {value, selectionStart:a} = field;
    const b = field.selectionEnd > a && value[field.selectionEnd - 1] === '\n' ? field.selectionEnd - 1 : field.selectionEnd;
    const start = value.lastIndexOf('\n', a - 1) + 1;
    let end = value.indexOf('\n', b);
    if (end < 0) end = value.length;
    const lines = value.slice(start, end).split('\n');
    const filled = lines.filter(line => line.trim());
    const on = filled.length > 0 && filled.every(line => PREFIX[kind].test(line));
    let n = 0;
    const out = lines.map(line => {
      if (!line.trim() && lines.length > 1) return line;
      if (on) return line.replace(PREFIX[kind], '');
      const body = line.replace(/^(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> ?)/, '');
      return ({heading:'## ', list:'- ', numbered:++n + '. ', task:'- [ ] ', quote:'> '})[kind] + body;
    }).join('\n');
    field.setSelectionRange(start, end);
    replace(field, out, out.length, out.length);
  }
  function format(field, kind) {
    const chosen = field.value.slice(field.selectionStart, field.selectionEnd);
    if (kind === 'bold') wrap(field, '**', '**', 'bold text');
    else if (kind === 'italic') wrap(field, '*', '*', 'italic text');
    else if (kind === 'code') chosen.includes('\n') ? replace(field, '```\n' + chosen.replace(/\n$/, '') + '\n```\n', 4, 4 + chosen.replace(/\n$/, '').length) : wrap(field, '`', '`', 'code');
    else if (kind === 'link') {
      if (/^(https?:\/\/|www\.)\S+$/i.test(chosen.trim())) replace(field, '[](' + chosen.trim() + ')', 1, 1);
      else { const label = chosen || 'link text'; replace(field, '[' + label + '](https://)', label.length + 3, label.length + 11) }
    } else if (kind === 'tag') {
      const before = field.value[field.selectionStart - 1];
      const text = (before && !/\s/.test(before) ? ' #' : '#') + chosen.replace(/\s+/g, '-');
      replace(field, text, text.length, text.length);
    } else prefixLines(field, kind);
  }
  function editorKeys(event, field, submit) {
    if (!event.metaKey || event.altKey || event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === 'enter') { event.preventDefault(); submit() }
    else if (key === 'b' && !event.shiftKey) { event.preventDefault(); format(field, 'bold') }
    else if (key === 'i' && !event.shiftKey) { event.preventDefault(); format(field, 'italic') }
  }

  // ---------- Clicks inside entries, slots, and previews ----------
  document.addEventListener('click', event => {
    const target = event.target;
    const link = target.closest('a.md-link');
    if (link) { event.preventDefault(); action(Shishi.openLink(link.href)); return }
    if (!Shishi.enabled(ID)) return;
    if (target.closest('#journalForm,#journalPreview')) return;
    const tagButton = target.closest('[data-journal-tag]');
    if (tagButton) { setFilters({tag:filters.tag === tagButton.dataset.journalTag && view === VIEW ? '' : tagButton.dataset.journalTag}); return }
    const projectButton = target.closest('[data-journal-filter-project]');
    if (projectButton) { setFilters({project:projectButton.dataset.journalFilterProject, q:'', month:'', tag:''}); return }
    if (target.closest('[data-journal-clear]')) { setFilters({q:'', month:'', tag:'', project:''}); return }
    if (target.closest('[data-journal-all-tags]')) { allTags = !allTags; renderToolbar(); return }
    const revealButton = target.closest('[data-journal-reveal]');
    if (revealButton) { closeDialog(); reveal(revealButton.dataset.journalReveal); return }
    if (target.closest('[data-journal-reflect]')) { closeDialog(); setDraft({title:loadDraft().title || 'Reflection, ' + fmt.long.format(new Date())}); editor(null); return }
    if (target.closest('[data-older-entries]')) {
      const last = [...document.querySelectorAll('#journalEntries .journal-entry')].at(-1)?.dataset.entry;
      shown += PAGE * 2;
      renderEntries();
      const nodes = [...document.querySelectorAll('#journalEntries .journal-entry')];
      nodes[nodes.findIndex(node => node.dataset.entry === last) + 1]?.querySelector('[data-edit-entry]')?.focus({preventScroll:true});
      return;
    }
    const node = target.closest('.journal-entry');
    const entry = node && entries().find(item => item.id === node.dataset.entry);
    if (!entry) return;
    if (target.closest('[data-expand-entry]')) {
      if (expanded.has(entry.id)) expanded.delete(entry.id); else expanded.add(entry.id);
      renderEntries();
      document.querySelector('.journal-entry[data-entry="' + CSS.escape(entry.id) + '"] [data-expand-entry]')?.focus();
    } else if (target.closest('[data-copy-entry]')) action(copyEntry(entry));
    else if (target.closest('[data-edit-entry]')) editor(entry);
    // Clicking the text itself does nothing, so words can be double-clicked and copied.
  });
  // Middle-clicks and ⌘-clicks on links must not navigate the app's page.
  document.addEventListener('auxclick', event => { if (event.target.closest('a.md-link')) event.preventDefault() });

  // ---------- Text from other apps ----------
  function capture(request) {
    const text = String(request.text || '').trim().slice(0, LIMIT);
    if (!text) return;
    const source = {app:String(request.app || '').slice(0, 80) || 'another app'};
    action(addEntry({title:'', text, project:''}, source).then(() => toast('Saved to Journal from ' + source.app)));
  }

  Shishi.register({
    id:ID,
    name:'Journal',
    version:'2.0',
    description:'Dated entries with titles, Markdown, #tags, and project links. Filter by month, tag, or project, export to Markdown or JSON, and save selected text from other apps.',
    summary() {
      const n = entries().length, t = tagCounts().length;
      return n ? n + (n === 1 ? ' entry' : ' entries') + (t ? ' · ' + t + (t === 1 ? ' tag' : ' tags') : '') : 'No entries yet';
    },
    // Entries from the first journal (top-level `journal` and `journalDraft`) move here once.
    migrate(state) {
      if (!Array.isArray(state.journal) && !('journalDraft' in state)) return false;
      if (!isBox(state.plugins)) state.plugins = {};
      if (!isBox(state.plugins.journal)) state.plugins.journal = {};
      const target = state.plugins.journal;
      if (Array.isArray(state.journal)) {
        const known = new Set(listIn(target).map(entry => entry?.id));
        for (const entry of state.journal) if (entry && !known.has(entry.id)) target.entries.push(entry);
      }
      if (typeof state.journalDraft === 'string' && state.journalDraft.trim() && !isBox(target.draft)) target.draft = {title:'', text:state.journalDraft};
      delete state.journal;
      delete state.journalDraft;
      return true;
    },
    views:[{id:'entries', label:'Journal', title:'Journal', icon:'journal-icon', count:() => entries().length, render:renderView}],
    menu:[
      {label:'New journal entry', icon:'journal-icon', shortcut:'⌘J', run:openNew},
      {label:'Export journal…', icon:'journal-export-icon', run:exportDialog},
    ],
    keys:[{key:'j', run:openNew}, {key:'j', shift:true, run:openView}],
    commands:{new:openNew, open:openView, export:exportDialog, capture},
    searchTitle:'Journal',
    search(query) {
      const q = query.trim().toLocaleLowerCase();
      if (!q) return [];
      return entries().filter(entry => haystack(entry).includes(q)).slice(0, 30).map(entry => ({
        id:entry.id, meta:fmt.short.format(new Date(entry.created)),
        label:entry.title ? entry.title + ' — ' + snippet(entry.text, q) : snippet(entry.text, q),
      }));
    },
    openResult(id) { closeDialog(); reveal(id) },
    slots:{
      projectFooter(project) {
        const related = entries().filter(entry => entry.project === project);
        if (!related.length) return '';
        return '<section class="plugin-slot journal-related"><div class="plugin-slot-head"><h2>' + symbol('journal-icon') + 'Journal<span class="group-count">' + related.length + '</span></h2>' +
          '<button type="button" class="mini-link" data-journal-filter-project="' + esc(project) + '">' + (related.length > 3 ? 'Show all ' + related.length : 'Open in Journal') + '</button></div>' +
          related.slice(0, 3).map(entry => '<button type="button" class="journal-related-row" data-journal-reveal="' + esc(entry.id) + '"><time>' +
            esc(fmt.short.format(new Date(entry.created))) + '</time><span>' + esc(heading(entry)) + '</span></button>').join('') + '</section>';
      },
      wrapUp() {
        const today = entries().filter(entry => dayKey(entry) === day());
        return '<h3>Journal <span>' + today.length + '</span></h3>' +
          (today.length ? '<ul>' + today.map(entry => '<li>' + esc(heading(entry)) + '</li>').join('') + '</ul>' : '<p class="hint">No entries today.</p>') +
          '<button type="button" class="mini-link journal-reflect" data-journal-reflect>Write a reflection</button>';
      },
    },
  });
})();
