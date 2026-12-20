# Reminders and wellbeing

Four small pages for looking after yourself: Reminders for things you must not forget, Burnout and Fun for daily 0-10 self-tracking, and Health for your medicine, workout and diet tables.

## What it's for

A planner is only useful if the urgent things surface on their own, so Reminders carries a severity level that follows you around the app: the sidebar shows a pulsing dot while anything is open, and a critical reminder greets you the moment you log in. Burnout and Fun are the two halves of a daily mood ledger: one records how drained you feel and why, the other records what you enjoyed and how much. Health gives the practical side a home, with free-form tables for supplements, training sessions and meals.

## How it works

A reminder is a title, an optional description and a level: critical, medium or low. It is either open or done, and it never fires at a time; it simply sits on the list until you mark it done or delete it. The server keeps a summary of open reminders by level, and the app reads that summary to drive two signals:

- The sidebar Reminders item shows a small pulsing dot coloured by the highest open severity (red for critical, orange for medium, green for low). The dot disappears when nothing is open.
- Once per visit, just after you enter the app, an alert pops up if any critical reminders are open ("You have 2 critical reminders") with a View button that jumps to the Reminders page.

A burnout entry belongs to a date and records a level from 0 (low) to 10 (high), a colour (red, orange or green, which tints the card), a description of how it felt, a reason for what triggered it, and any number of contributing factors picked from four fixed tiles: Smoke weed, Pictures, Toxic thoughts and Toxic dreaming.

A fun entry is the lighter mirror: a date, a 0-10 level and a description of what you enjoyed. No colour, reason or factors.

Health is three sub-sections, Medicine, Workout and Diet, each holding any number of Table View tables: user-defined grids with custom columns, markdown cells and optional row colours. Related tables can be filed under collapsible "entries" (for example one entry per training split) and reordered by drag and drop. Entries nest: a "month" entry can hold one sub-entry per session, each with its own tables, and collapsing an entry hides everything inside it. An entry can also be linked to entries of the other sections, so a diet plan and the workout plan it goes with point at each other.

## Using it

1. Open Reminders from the sidebar and press New reminder. Give it a title (required), an optional description, and pick a level with the Critical, Medium or Low toggle; Medium is preselected. The list shows Open reminders first, ordered critical, then medium, then low, newest first within a level, with Done reminders in their own section below.
2. On a reminder card, use Mark done to move it to the Done section (the sidebar dot updates at once), Reopen to bring it back, the pencil to edit, or the bin to delete after a confirmation.
3. Open Burnout and press New entry. The date is pre-filled with today. Drag the level slider (it starts at 5), pick a colour swatch (orange is preselected), and fill in the description ("How it felt") and reason ("What triggered it") if you want them. Tap any of the four factor tiles to toggle them on or off, then press Add.
4. Burnout entries appear as cards, newest date first: the date and level on top, a progress bar for the level, then the description, a labelled Reason line and a row of factor chips with icons. Edit and delete from the icons on each card.
5. Open Fun and press New entry. Same pattern, smaller form: date, level slider and a "What did you enjoy?" description. Cards show the date, the n/10 level with a bar, and the text.
6. Open Health and pick a tab: Medicine, Workout or Diet. Press New table to create one; it arrives with starter columns suited to the tab (Medicine: Supplement, Dose, When, Notes; Workout: Exercise, Sets, Reps, Intensity; Diet: Meal, Food, Amount, Notes) and one empty row. Rename it, reshape the columns and type straight into the cells; edits save on their own.
7. Press New entry to create a collapsible group, name it in place, then use its Add table menu to file ungrouped tables under it. Drag tables to reorder them inside an entry, use the exit icon to send one back to the top level, the copy icon to clone a whole entry with all its tables, or the bin to delete the entry; its tables are kept and return to the top level.
8. Entries can hold other entries. Press the folder-plus icon on an entry to add a sub-entry inside it (for example a month entry with one sub-entry per session), and file tables under the sub-entries as in step 7. Collapsing the outer entry hides all of its sub-entries and tables, and its header still says what it holds ("3 sub-entries · 12 tables"). The move icon reorders an entry among its siblings (Move up, Move down) or moves it into another entry of the same tab, or back to the top level. Cloning an entry copies its sub-entries and all their tables.
9. Press the link icon on an entry to link it to an entry in another tab, for example a Diet entry to the Workout entry it is meant for. The link shows as a chip under the entry's header on both sides. Click a chip to jump to the other entry: the page switches tab, opens any collapsed entry above it, scrolls to it and highlights it for a moment. The cross icon on a chip removes the link from both sides.

## Good to know

- Reminders have no dates or notifications; severity is the whole scheduling model. If something must happen on a day, put it on the calendar and keep the reminder as the nag.
- The critical alert shows once per app entry and stays up for about nine seconds; refresh the page or log in again to see it again.
- Deleting anything on these pages asks for confirmation and cannot be undone. Deleting a Health entry is the exception that keeps its contents: its tables return to the top level, its sub-entries move up one level and only its links to other tabs are removed.
- Reminder titles are capped at 200 characters; descriptions, burnout text and fun text at 10,000.
- Burnout and Fun load 24 entries at a time; a Load more button appears while older entries remain. Both lists sort by date, newest first.
- Two entries can share a date: nothing stops you logging burnout twice for the same day, so you can record a morning and an evening reading.
- The burnout colour is independent of the level; it is your own quick verdict on the day and only affects the card tint.
- The four burnout factors are a fixed list in the code, not editable in the UI.
- Health tables autosave as you type, debounced per table, so a burst of edits becomes one save about half a second after you stop.
- A table lives in at most one Health entry; filing it under a second entry pulls it out of the first. Limits per table: 50 columns, 2,000 rows, 20,000 characters per cell.
- Cloning a table or entry copies columns, rows and row colours into an independent "(copy)"; later edits do not flow between the original and the copy. A cloned entry is not linked to anything: links are not copied, so a copied plan starts unlinked.
- Entries nest inside entries of the same tab only. The server refuses an entry inside itself or one of its own sub-entries, and a link between two entries of the same tab. Links are stored once per pair and read from both sides.
- Health entries and links are part of the JSON export and import (`table_group.parent_id` and the `table_group_link` table); exports made before this feature import as flat, unlinked entries.

Source: `apps/web/src/app/features/{reminders,burnout,fun,health}` · `apps/api/src/routes/{reminders,burnout,fun,tables}.ts` · `/api/reminders`, `/api/reminders/summary`, `/api/burnout`, `/api/fun`, `/api/tables`, `/api/tables/groups`
