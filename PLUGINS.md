# Shishi plugins

A plugin adds a feature to Shishi without changing the core files. It lives in its own folder under `UI/plugins/`, keeps its data in its own part of the workspace file, and can be turned off in **More (…) → Plugins**. Turning a plugin off hides it everywhere and keeps its data.

The Journal (`UI/plugins/journal/`) is the reference plugin.

## Files

```
UI/plugins/<id>/
  manifest.json   native side: menu bar items and Services (optional)
  <id>.js         web side: calls Shishi.register()
  <id>.css        styles (optional)
```

The id uses lowercase letters, digits, and hyphens, starts with a letter, and matches the folder name. To install a plugin, add its folder and list its files in `UI/index.html` after `board.js`:

```html
<link rel="stylesheet" href="plugins/<id>/<id>.css">
<script src="plugins/<id>/<id>.js"></script>
```

`build.py` copies the whole `UI` folder, so no build change is needed. If the plugin adds a Service, also add an `NSServices` entry to `Info.plist` (see below).

## Registering

Wrap the plugin in a function so its names stay private, then register it:

```js
(() => {
  Shishi.register({
    id: 'reading',
    name: 'Reading list',
    version: '1.0',
    description: 'Papers to read, with notes.',
    summary: () => '12 papers',                 // shown in the Plugins sheet
    views: [{id: 'list', label: 'Reading', title: 'Reading list', icon: 'project-list',
             count: () => 12, render: root => { root.innerHTML = '…' }}],
    menu: [{label: 'Add paper', icon: 'plus', shortcut: '⌘R', run: () => {}}],
    keys: [{key: 'r', shift: false, run: () => {}}],      // ⌘R, ignored while a dialog is open
    commands: {add: request => {}},                       // from the menu bar or a Service
    searchTitle: 'Reading',
    search: query => [{id: 'p1', label: 'Paper title', meta: 'Nov 30'}],
    openResult: id => {},
    slots: {projectFooter: project => '<section class="plugin-slot">…</section>', wrapUp: () => ''},
    migrate: state => false,   // change old data in place and return true, once, after loading
    start: () => {},           // after loading, and when the plugin is turned on
  });
})();
```

Every field except `id` and `name` is optional. A plugin that throws is logged and skipped, so it cannot break the task list.

| Slot | Called with | Where it appears |
| --- | --- | --- |
| `views` | the main list element | A sidebar entry under Completed. The view key is `x:<plugin>:<view>`. |
| `menu` | — | The More (…) menu |
| `search` / `openResult` | the lowercase query / a result id | Search (⌘F) |
| `slots.projectFooter` | the project name | Below a project's tasks |
| `slots.wrapUp` | — | The daily wrap-up |

## Data

Read with `Shishi.store(id)` and write with `Shishi.update(id, box => { … })`. The box is `data.plugins[id]` in `Workspace.json`, which the native host saves as-is. `update` returns a promise and redraws the page; pass `true` as a third argument for a quiet save that does not redraw, such as a draft. Read the store fresh each time, because every save replaces the data.

## Host functions

| Function | Purpose |
| --- | --- |
| `Shishi.openLink(url)` | Open an http, https, or mailto link in the default browser. |
| `Shishi.copyText(text)` | Put text on the clipboard. |
| `Shishi.saveFile(name, text)` | Ask where to save a text file. Resolves to the file name, or `null` if cancelled. |
| `Shishi.enabled(id)` | Whether a plugin is on. |
| `Shishi.viewKey(plugin, view)` | The key to pass to `go()` to show a view. |

The core page functions `dialog()`, `closeDialog()`, `toast()`, `action()`, `go()`, `esc()`, and `symbol()` are available too. Pass `{className: 'wide'}` as the third argument to `dialog()` for a wider sheet. Always escape text with `esc()` before putting it in HTML.

## Native side

`manifest.json` adds a menu to the menu bar and names the Services the plugin answers:

```json
{
  "id": "journal",
  "name": "Journal",
  "menu": {"title": "Journal", "items": [
    {"title": "New Journal Entry", "command": "new", "key": "j", "opens": "window"}
  ]},
  "services": ["capture"]
}
```

A menu item sends `{plugin, command}` to the plugin's `commands`. `opens` is `window` (bring Shishi forward), `workspace` (also leave the floating Today list), or `none`. A key already used by Shishi's own menus is ignored. An uppercase key adds Shift. Menus of plugins that are off are hidden.

A Service is declared in `Info.plist` with `NSMessage` set to `pluginService` and `NSUserData` set to `<plugin>/<command>`. Its command receives `{plugin, command, text, app}`, where `app` is the app the text was selected in. Shishi runs it in the background.
