# Shishi

Shishi keeps a narrow Today list beside your editor. Expand it to see the workspace, with projects and tags in the sidebar and a mountain cover over the task list. Drag tasks from a project into Today. AI replies arrive separately in a quiet inbox, so you can finish typing before reading them.

[Download the English macOS preview](https://github.com/shen25308/small-tool/releases/tag/v1.6.0) · [Data and permissions](Release/data-and-permissions.md)

![Shishi workspace showing Today and project lists with sample tasks](Previews/workspace.png)

[Floating Today list](Previews/today.png) · [Tag picker](Previews/tags.png) · [Deadline editor](Previews/deadline.png) · [Small result panel](Previews/result-panel.png) · [Expanded result](Previews/result-expanded.png) · [Dark inbox](Previews/inbox-dark.png)

## Run on a Mac

Version 1.6 requires an Apple Silicon Mac running macOS 26 or later. Download the ZIP from the release, extract it, and open **Shishi.app**. The preview uses local ad-hoc signing and has not been notarized by Apple. The ZIP includes the offline model, inference engine, Python runtime, and third-party notices.

If you are upgrading, Shishi keeps the same local workspace, inbox, and connection preferences. If an MCP client or Grok task was configured with the previous app’s absolute path, copy its configuration again after opening Shishi.app.

The design reference for the Today board is [Youniverse’s work task list demo](https://v.douyin.com/qhlq-TKt314/). The English previews above show sample tasks in the running Mac app.

## Plan your day

Use the window title bar to switch between the floating Today list and the full workspace, or pin the small list. Both views show Today followed by collapsible project groups. The square checkbox completes or reopens a task. Click a priority or tag to change it in place. Click the deadline control on a task to set a local date and optional time. A due, unfinished task creates one quiet inbox reminder when Shishi is running or reopens. Scheduling a task for Today and setting its deadline are independent.

Choose a project or tag in the sidebar to filter tasks. Use the magnifying glass to search task titles, project names, or tags. **Wrap up** shows what you finished and what is still open today.

## Keep a journal

The Journal is a plugin. Choose **Journal** in the sidebar to write down ideas, observations, reading notes, and longer essays. Type in the box at the top and press **Save entry** or ⌘↩. Choose **Full editor** for a title, a formatting toolbar, a preview, and a project. Entries appear newest first, grouped by day.

- **Formatting.** Entries use Markdown: headings, bold and italic, lists and checklists, quotes, code, tables, and links. Bare web addresses, DOIs (`doi:10.1016/…`), and arXiv IDs (`arXiv:2101.01234`) become links that open in your browser. ⌘B and ⌘I format the selection. **Formatting help** in the editor lists the syntax.
- **Tags, projects, and months.** Type `#idea` anywhere in an entry to tag it; Chinese tags such as `#晶界` work too. Choose a tag, a project, or a month above the list, or search the journal. A project's page lists its latest journal entries, and the daily wrap-up shows today's entries.
- **Reading and editing.** Text in an entry can be selected and copied, including by double-clicking a word. Use **Edit** or **Copy** beside the time. Long entries collapse; **Show more** expands them. Deleting offers **Undo**, and closing an unsaved edit offers **Keep editing**.
- **Export.** Choose **Export…** to save all entries, or the ones matching the current filter, as Markdown (readable in any editor and convertible to Word or PDF) or as JSON. **Copy** puts the same text on the clipboard.
- **From anywhere.** Press ⌘J or choose **Journal → New Journal Entry** in the menu bar, including from the floating Today list. Unsaved text is kept as a draft, even after you quit Shishi. In another app, select text and choose **Services → Shishi: Save Selection to Journal**; the entry records which app it came from. You can give the Service a shortcut in System Settings → Keyboard → Keyboard Shortcuts → Services.

Entries are saved on this Mac in the same workspace file as your tasks. To hide the Journal, turn it off in **More (…) → Plugins**; its entries are kept. To build your own plugin, see [PLUGINS.md](PLUGINS.md).

## Read a result beside your editor

Choose **More (…) → Show result panel** in the mountain cover and drag it beside your document. The result panel and inbox start with collapsed previews. **More → Latest result** opens the latest receipt inside the workspace. Click the preview or focus it and press Space to expand it. Shishi selects sentences from the saved reply, including changes, checks, unresolved work, and file names. Use the original-reply control to read the stored text.

If a new result arrives while you are reading, a control offers to show the latest result. You can finish reading first. Use the back control to return to the summary, the workspace, or your editor. Escape goes up one level in settings. Some replies saved by earlier versions of Shishi contain only the first 4,000 characters. The interface follows the Mac's light or dark appearance. Personal tasks, project names, emails, and AI replies keep their original language.

## Connect a source

Open **Inbox** and choose **Manage connectors**.

- **Codex.** Enable the local Codex connection to read completion events and the final reply from saved sessions on this Mac. If Shishi is closed when a turn ends, it can catch up after reopening while Codex retains the corresponding records. Disconnect to stop future reads. Existing receipts remain available.
- **Gmail and Outlook.** Authorize a desktop OAuth client with the provider and choose one sender or all new mail. Cards show the subject, sender, and arrival time and can open the original message. Mail goes quietly into the inbox by default. Enable the floating-window option to see new mail beside your editor. Sync starts at first connection. Tokens are stored in macOS Keychain. Disconnecting offers to remove that account's local mail cards. This preview needs a registered Google desktop OAuth client or Microsoft Entra client ID. You can revoke access in your provider account.
- **GitHub Actions.** Enter a public repository as `owner/repo` and optionally specify a workflow. Completed runs show the conclusion, branch, and run number. The connector polls the public REST API about every five minutes and respects rate limits.
- **Grok Bot.** Copy the setup instructions from Connectors and include them in a task. Grok manages permission to run its local delivery command. The terminal client has a separate [Grok Build stop hook](GrokBuild/README.md).
- **Other MCP clients.** Copy the local stdio configuration from Connectors and ask the client to call `deliver_result` on completion with a stable event ID. The optional HTTP transport uses a loopback address and a bearer token. A cloud client requires a reachable HTTPS endpoint. [Grok custom connectors](https://docs.x.ai/grok/connectors/custom-mcp-tunneling)

## Turn messages into tasks

Choose **More (…) → Capture tasks from a message**, then paste a chat or meeting note. The bundled Qwen model extracts candidate tasks locally. Compare each suggestion with its source, edit its title, tag, or project, and choose which tasks to add. Drag a task into **Today** or use its Today action. The floating Today list can stay above other windows.

## Build from source

Install the macOS Swift command-line tools and Python 3. Extract the release ZIP first. From this repository, run the following command with the path to that extracted app. The build copies its pinned model, native inference engine, Python runtime, and licenses, then compiles the app from the Swift and UI sources here.

```sh
python3 build.py --assets /path/to/Shishi.app --output build/Shishi.app
```

If you keep the extracted app next to the source folder, `python3 build.py` uses it by default. To inspect a build, run `python3 Release/verify-release.py build/Shishi.app`. The report distinguishes bundle integrity from Developer ID distribution readiness. A publisher can provide mail OAuth client registrations in `Contents/Resources/Mail/provider-config.json` before signing.

[Distribution and notarization guide](Release/distribution.md) · [Historical 1.3.1 release check](Release/checks-1.3.1.json)
