# Pages and the sticky note

Nested markdown pages for notes, references and docs, plus a floating sticky note that keeps one page in view wherever you go.

## What it's for

Most of PlanPad is organised around weeks, but plenty of writing is not: reference notes, project docs, checklists you keep for years. Pages give you a free-form, nested space for that kind of material, independent of the [timeline](timeline-weeks.md). The sticky note complements it by pinning any single page into a small window that stays on screen while you move between dashboard sections, so you can keep a scratchpad or reference open while you work.

## How it works

A page has a title, markdown content and an optional parent page. Parents can nest to any depth, so a page with sub-pages behaves like a folder while still holding its own content. The server returns the whole tree with titles, structure and per-page word counts only; the markdown of a page is fetched when you open it, so a large collection stays fast. Deleting a page deletes its whole subtree in the database.

Siblings keep a manual order: a new page or subpage is added at the end of its group, and imported notes keep the position they had in Trilium. Folder icons in the tree switch between closed and open as you collapse and expand them.

The sticky note is not a separate kind of content. It is a normal page rendered in a floating window that lives in the app shell, outside the routed content, which is why it survives navigation. Its geometry, docked state, open state and pinned page are remembered per browser in local storage, so it comes back exactly where you left it after a reload.

## Using it

1. Open Pages from the sidebar and press New page. A page called Untitled is created and opened in the editor pane on the right.
2. Type a title in the title field and write markdown in the editor below. The editor has two tabs: Write, a plain textarea, and Preview, a live rendering of what you typed.
3. Press Save to store both title and content. The tree refreshes so renamed pages and updated word counts show up straight away.
4. Hover a row in the tree on the left and press the plus icon to add a subpage under it. The parent becomes a folder: it gets a chevron to expand or collapse (collapsed by default) and a badge showing how many direct children it holds.
5. Select a page that has sub-pages and the editor pane shows a folder overview above the editor: direct items, sub-folders, pages, all descendants and a total word count, followed by a clickable list of its contents.
6. Reorganise by dragging: drop any row onto another row to move it under that page, or drop it onto the "Drop here to move to top level" strip above the tree to make it a top-level page.
7. Search with the box above the tree. The tree is replaced by a flat list of pages whose title or content matches your query; clear the box to get the tree back.
8. To bring in an existing Trilium notebook, export it from Trilium as a .zip and press Import .zip. PlanPad reads the export's metadata and recreates every note as a page, keeping the original hierarchy and order. A toast reports how many pages were imported.
9. To pin a page, open it and press Sticky, or press the pin icon in the top bar and pick a page from the dropdown inside the note. The dropdown lists every page, indented to show nesting.
10. Move the note by dragging its header, and resize it from its corner. The dock button snaps it to the right edge as a side panel, where the dashboard content shifts over to make room and you resize by dragging the panel's left edge. The same button floats it again.
11. Press the pencil icon to edit the page directly inside the note. The body becomes a textarea; Ctrl+S (or Cmd+S) saves, Escape cancels, and there are Save and Cancel buttons in the footer. Changes are saved straight to the page itself.
12. The header also has a refresh button to reload the content, a link that opens the pinned page in Pages, and a close button. Closing keeps the pinned page remembered; the pin icon in the top bar reopens it.

## Good to know

- Deleting a page asks for confirmation and removes all of its sub-pages too. There is no undo.
- A page title can be up to 200 characters and content up to 500,000 characters. A blank title is saved as Untitled.
- Search matches title and content case-insensitively, waits briefly while you type, and returns at most 100 results.
- Moving a page under itself or one of its own descendants is blocked, both in the UI and by the server, so you cannot create a loop.
- The Trilium import expects a standard Trilium .zip export containing a `!!!meta.json` file. Trilium's synthetic root note is skipped so its children arrive as top-level pages. Limits: a zip of about 60 MB, up to 20,000 notes and 150 MB of content. The import runs as a single transaction, so a failed import leaves nothing behind.
- Imported pages are added alongside whatever you already have; importing twice creates duplicates.
- Re-pinning a page that is already in the sticky note reloads its content, which is handy after editing it elsewhere.
- The floating note clamps to the viewport (width 260 to 900 px), so it can never be restored off screen after a monitor change. Docked width tops out at 720 px.
- If the pinned page is deleted, the note falls back to the page picker. On a network error it keeps the pinned page and the refresh button retries.
- An empty pinned page shows a hint to press the pencil and write something in place.
- Switching the sticky note to a different page discards any unsaved draft; it belongs to the old page.
- Shrinking the browser window nudges a floating note back inside the viewport rather than letting it disappear.
- The search box only appears once you have at least one page; with none, the tree pane offers a "Create your first page" button instead.
- Sticky note position and the pinned page are per browser, not synced through the server.

Source: `apps/web/src/app/features/pages` · `apps/web/src/app/shared/sticky-note.ts` · `apps/web/src/app/core/sticky-note.service.ts` · `/api/pages`
