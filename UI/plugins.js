'use strict';
// Plugin host. A plugin lives in UI/plugins/<id>/, is listed in index.html, and
// calls Shishi.register(). It keeps its data in data.plugins[<id>] and adds views,
// menu items, search results, shortcuts, slots, and native commands. See PLUGINS.md.
const Shishi = (() => {
  const registry = new Map();
  const ID = /^[a-z][a-z0-9-]{1,31}$/;
  const isBox = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const disabledIds = () => Array.isArray(data.disabledPlugins) ? data.disabledPlugins : [];

  function register(plugin) {
    if (!plugin || !ID.test(plugin.id || '') || registry.has(plugin.id)) {
      console.error('Shishi ignored a plugin with a missing, invalid, or duplicate id.', plugin?.id);
      return;
    }
    registry.set(plugin.id, plugin);
  }
  const installed = () => [...registry.values()];
  const enabled = id => registry.has(id) && !disabledIds().includes(id);
  const active = () => installed().filter(plugin => enabled(plugin.id));

  // A plugin's storage box. Read it fresh: every save replaces `data`.
  const store = id => isBox(data.plugins) && isBox(data.plugins[id]) ? data.plugins[id] : {};
  function update(id, fn, quiet = false) {
    return change(state => {
      if (!isBox(state.plugins)) state.plugins = {};
      if (!isBox(state.plugins[id])) state.plugins[id] = {};
      fn(state.plugins[id], state);
    }, quiet);
  }

  // One plugin failing must not take the task list down with it.
  function safely(plugin, label, run, fallback) {
    try { return run() } catch (error) { console.error('Plugin ' + plugin.id + ' failed in ' + label + '.', error); return fallback }
  }

  const viewKey = (pluginId, viewId) => 'x:' + pluginId + ':' + viewId;
  const views = () => active().flatMap(plugin => (plugin.views || []).map(item => ({...item, plugin, key:viewKey(plugin.id, item.id)})));
  const view = key => views().find(item => item.key === key) || null;
  const navHTML = () => views().map(item => navButton(item.key, item.label, safely(item.plugin, 'count', () => item.count?.() || '', ''), item.icon)).join('');
  const renderView = (item, root) => safely(item.plugin, 'render', () => item.render(root), null);
  const slot = (name, ...args) => active().map(plugin => typeof plugin.slots?.[name] === 'function' ?
    safely(plugin, name, () => plugin.slots[name](...args) || '', '') : '').join('');

  function menuHTML() {
    return active().flatMap(plugin => (plugin.menu || []).map((item, index) =>
      '<button type="button" data-plugin-menu="' + esc(plugin.id) + '" data-index="' + index + '"' +
      (item.shortcut ? ' title="' + esc(item.label + ' (' + item.shortcut + ')') + '"' : '') + '>' +
      symbol(item.icon || 'plugin-icon') + esc(item.label) + '</button>')).join('');
  }
  function runMenu(button) {
    const plugin = registry.get(button.dataset.pluginMenu);
    const item = plugin?.menu?.[Number(button.dataset.index)];
    if (item && enabled(plugin.id)) safely(plugin, 'menu', () => item.run(), null);
  }

  const searchNames = () => active().filter(plugin => plugin.search).map(plugin => (plugin.searchTitle || plugin.name).toLocaleLowerCase());
  function search(query) {
    return active().map(plugin => {
      if (typeof plugin.search !== 'function') return '';
      const rows = safely(plugin, 'search', () => plugin.search(query) || [], []);
      return rows.length ? '<h3>' + esc(plugin.searchTitle || plugin.name) + '</h3>' + rows.map(row =>
        '<button type="button" data-plugin-result="' + esc(plugin.id) + '" data-result="' + esc(row.id) + '">' +
        (row.meta ? '<span class="search-result-priority">' + esc(row.meta) + '</span>' : '') + '<span>' + esc(row.label) + '</span></button>').join('') : '';
    }).join('');
  }
  function openResult(button) {
    const plugin = registry.get(button.dataset.pluginResult);
    if (plugin && enabled(plugin.id)) safely(plugin, 'search result', () => plugin.openResult?.(button.dataset.result), null);
  }

  // ⌘-shortcuts declared by plugins. The native menu shows the same keys;
  // handling them here also covers the floating list and the browser preview.
  document.addEventListener('keydown', event => {
    if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat) return;
    for (const plugin of active()) for (const key of plugin.keys || []) {
      if (event.key.toLowerCase() !== key.key || !!event.shiftKey !== !!key.shift) continue;
      event.preventDefault();
      if (!$('dialog').open || key.inDialog) safely(plugin, 'shortcut', () => key.run(), null);
      return;
    }
  });

  // Commands from the macOS menu bar or a Service, sent by the native host.
  window.pluginCommand = request => {
    const plugin = registry.get(request?.plugin);
    if (!plugin) { toast('This plugin is not installed.'); return }
    if (!enabled(plugin.id)) { toast('Turn on ' + plugin.name + ' in More (…) → Plugins to use this.'); return }
    const run = plugin.commands?.[request.command];
    if (typeof run !== 'function') { toast(plugin.name + ' cannot do that.'); return }
    safely(plugin, 'command ' + request.command, () => run(request), null);
  };

  // Tell the native host which plugins are on, so it can hide their menus and Services.
  const report = () => native('pluginState', {enabled:active().map(plugin => plugin.id), installed:installed().map(plugin => plugin.id)}).catch(() => {});

  // Called once after the workspace loads, before the first render.
  async function start() {
    const migrating = installed().filter(plugin => typeof plugin.migrate === 'function' &&
      safely(plugin, 'migrate', () => plugin.migrate(structuredClone(data)), false));
    if (migrating.length && !locked) {
      try { await change(state => { for (const plugin of migrating) plugin.migrate(state) }, true) }
      catch (error) { toast(error.message) }
    }
    for (const plugin of active()) safely(plugin, 'start', () => plugin.start?.(), null);
    report();
  }

  function manage() {
    const rows = installed().map(plugin => {
      const summary = safely(plugin, 'summary', () => plugin.summary?.() || '', '');
      return '<section class="plugin-row"><div class="plugin-about"><h3>' + esc(plugin.name) +
        (plugin.version ? '<small>' + esc(plugin.version) + '</small>' : '') + '</h3>' +
        '<p>' + esc(plugin.description || '') + '</p>' + (summary ? '<p class="plugin-data">' + esc(summary) + '</p>' : '') + '</div>' +
        '<input type="checkbox" class="plugin-switch" role="switch" data-plugin-toggle="' + esc(plugin.id) + '"' +
        (enabled(plugin.id) ? ' checked' : '') + ' aria-label="' + esc(plugin.name) + '"></section>';
    }).join('');
    dialog('Plugins', '<p class="hint">Plugins add features to Shishi. Turning one off hides it everywhere and keeps its data on this Mac.</p>' +
      '<div class="plugin-list">' + (rows || '<p class="hint">No plugins are installed.</p>') + '</div>' +
      '<div class="actions"><button type="button" class="primary" data-close>Done</button></div>');
    $('dialogBody').querySelector('.plugin-list').onchange = event => {
      const box = event.target.closest('[data-plugin-toggle]');
      if (!box) return;
      const id = box.dataset.pluginToggle, on = box.checked;
      box.disabled = true;
      action(change(state => {
        const off = new Set(Array.isArray(state.disabledPlugins) ? state.disabledPlugins : []);
        if (on) off.delete(id); else off.add(id);
        if (off.size) state.disabledPlugins = [...off]; else delete state.disabledPlugins;
      }).then(() => {
        report();
        if (on) safely(registry.get(id), 'start', () => registry.get(id).start?.(), null);
        toast(registry.get(id).name + (on ? ' is on' : ' is off'));
      }).catch(error => { box.checked = !on; throw error }).finally(() => { box.disabled = false }));
    };
  }

  $('boardMenu').addEventListener('beforetoggle', event => { if (event.newState === 'open') $('pluginMenu').innerHTML = menuHTML() });
  $('pluginMenu').addEventListener('click', event => { const button = event.target.closest('[data-plugin-menu]'); if (button) runMenu(button) });
  $('managePlugins').onclick = manage;

  // Native capabilities plugins may use. Links open in the default browser, never
  // inside Shishi. saveFile asks where to save and resolves to the file name, or
  // null when the person cancels.
  const openLink = url => native('openLink', {url});
  const copyText = text => native('copyText', {text});
  const saveFile = (name, text) => native('saveFile', {name, text});

  return {register, installed, enabled, store, update, view, viewKey, navHTML, renderView, slot,
    search, searchNames, openResult, start, manage, openLink, copyText, saveFile};
})();
