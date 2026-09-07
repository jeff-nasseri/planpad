# Backlog and Ideas
Two lightweight capture spaces: a To do / Done kanban for concrete tasks, and an Ideas board for things you might do one day.

## What it's for
Not everything belongs on a week plan. The Backlog holds concrete cards you intend to do at some point, arranged on a simple two-column board so finishing something is a single drag. The Ideas board sits one step earlier in the funnel: it parks sparks that are not commitments yet, together with a note on why each one seems worth doing, so they do not get lost or clutter your task list.

## How it works
A backlog card has a title, an optional description and an optional date. When you give a card a date, the server looks up the week whose range contains that date and links the card to it automatically; the card then shows a Week chip next to its date. Cards live in one of two statuses, todo or done, and each new card starts in To do at the bottom of the column.

An idea has a title, a description, a "why it's a good idea" rationale and an optional proposed date. Ideas are independent of weeks. Each idea is in one of three lifecycle states: active (the default for new ideas), completed or archived. Completed ideas show a DONE badge, archived ones an ARCHIVED badge, and the default view hides archived ideas entirely so the board stays focused.

Both features store their data in the local SQLite database and are only available after you sign in.

## Using it

### Backlog
1. Open the Backlog page and press New card. Enter a title (required), an optional description and an optional date, then press Create. The dialog notes that the date links the card to a week automatically.
2. The card appears in the To do column. Drag it by the handle on its left edge: drop it in the Done column to mark it done, or drag it back to reopen it. A toast confirms each move.
3. Use the search box to filter cards by title or description; both columns filter at once and the count chip in each column header updates to show how many cards match.
4. Pick an order from the select next to the search box: Newest (default), Oldest, Title A-Z or Date. The Date order sorts by the card's own date, with undated cards last.
5. Open a card's three-dot menu to Edit or Delete it. Deleting asks for confirmation and cannot be undone.

### Ideas
1. Open the Ideas page and press New idea (or Add your first idea on the empty board). Fill in the title (required), a description, the "Why I think it's a good idea" field and an optional proposed date, then press Create.
2. The idea appears as a card showing its description, its rationale under a "Why it's a good idea" heading, the proposed date if set, and an ADDED line with the date you created it.
3. Use each card's three-dot menu to move it through its lifecycle: Mark completed, Reopen (back to active) or Archive. The menu only offers the states the idea is not already in, plus Edit and Delete.
4. Filter the board with the state select: "Active + completed" (the default), "Active only", "Completed only" or "Archived", which shows how many archived ideas exist so they stay discoverable.
5. Search filters across the title, description and rationale together, and the order select offers Newest (default), Oldest, Title A-Z and Proposed date (ideas without one sort last).
6. Long boards render 24 cards at a time; press "Show more" to reveal the next 24. While a search is active, every match is shown at once.

## Good to know
- Reordering cards within a Backlog column is visual only: the server saves a card's position when it is created or moved between columns, so a hand-arranged order inside one column resets when you reload the page.
- Dragging a card between columns saves immediately. If the save fails, the board reloads from the server so what you see stays truthful.
- The week link is recomputed every time you create or edit a card's date. If no planned week covers the date, the card simply has no Week chip; see [Timeline and weeks](timeline-weeks.md) for how weeks are created.
- Card and idea titles are limited to 200 characters; descriptions and the idea rationale to 10,000. Dates must be picked as calendar dates (YYYY-MM-DD).
- Clearing a card's date in the edit dialog removes both the date and its week link.
- Idea state changes apply optimistically: the card updates at once and reverts (with a reload) only if the server rejects the change.
- Archiving is reversible: an archived idea keeps all its content and can be reopened or marked completed from the Archived filter view.
- Changing the Ideas search, filter or order collapses the board back to the first page of 24 cards.
- The ideas API accepts `limit` (capped at 500) and `offset` query parameters, but the web app loads the full list and pages it in the browser.
- Deleting a card or an idea is permanent; both actions ask for confirmation first.

Source: `apps/web/src/app/features/backlog` · `apps/web/src/app/features/ideas` · `/api/backlog` · `/api/ideas`
