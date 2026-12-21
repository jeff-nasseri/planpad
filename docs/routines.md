# Routines

Routine tables let you design reusable weekly schedules, item by item, and view each one as a drag-editable week calendar.

## What it's for

A routine table describes a recurring week: which actions you do, on which days, and at what times. It is a schema, not a log. You build the schedule once on the Routines page, then assign it to individual weeks in the Timeline, where completion is ticked off week by week. That split means you can refine the schedule without touching history, and keep several alternative schedules (a work week, a holiday week) side by side.

## How it works

A table holds items and categories. Each item is one scheduled slot: a title, an optional time label (such as "Morning"), a day of the week, and an optional start and end time in HH:MM. The page groups items that share a title, time label and category into a single row, so "Gym" on Monday and Tuesday appears once with two day chips even though it is stored as two rows. Because every day is its own row, the same action can run at different times on different days, and one day can hold the same action twice.

Categories belong to a single table. Each has a name and a colour, and its items render under a coloured section heading; items without a category sit at the top of the table. The category colour also colours the item's block on the week timeline.

Done or not-done state is never stored on the table. When you assign a table to a week in the Timeline, each week keeps its own per-item checks, so editing the schema never rewrites what you already completed. See [Timeline weeks](timeline-weeks.md).

## Using it

1. Type a name into the field at the top of the Routines page and press "Add table".
2. Press "Add item" on the table. In the dialog, give the item a title, optionally a time label, and pick a category if the table has any.
3. Toggle the day pills (Monday to Sunday) to choose the days. Each selected day gets its own slot row with a start and end time. A newly toggled day copies the first slot's times, and the copy button on any row stamps its times onto every slot. The plus button adds a second slot on the same day, for a morning and evening pass of the same action.
4. Press "Add" to save. Each slot becomes one item row in the table.
5. To change an action, use the pencil icon on its row. The dialog reopens with every day and time; toggling a day off removes its slots (they are restored untouched if you toggle it back before saving), and saving updates, adds and deletes exactly the rows that changed.
6. Use the copy icon on a row to clone the whole action, with all its days, into another table, or choose "Duplicate here" to copy it in place. The copy icon in the table header duplicates the entire table, items and categories included, as "Name (copy)".
7. Press "Add category" to create a category, rename it inline in its heading, and use the palette icon to pick a colour.
8. Press the timeline icon in a table's header to open the week timeline: days as columns, time flowing downward, one block per timed slot, coloured by its category. Drag a block to move it (dragging sideways moves it to another day), or drag its top or bottom edge to change just the start or end. Every drop saves immediately, and only that day's row changes.
   On the timeline you can also add and delete items without leaving it. Click an empty spot to add an item there: the dialog opens with that day and time filled in, and you can file the item under an existing category or pick **+ New category** to create one (name and colour) on the spot. Right-click a block for its menu: **Copy** remembers the block (see below), **Edit item** opens the same dialog as the Routines page for the whole action (title, time label, category, and the times for each day it runs), and the delete options remove just that day's slot, or every slot of the action when it repeats on other days.
   To copy a block into a new slot, click it to select it (it gets an outline) and press **Ctrl+C** (**Cmd+C** on a Mac), or choose **Copy** in its right-click menu. Then move the pointer over the day and time you want and press **Ctrl+V**, or right-click an empty slot and choose **Paste**. The pasted block is a new, independent item with the same title, time label, category and length, starting in the half-hour slot under the pointer; paste again for more copies. A line under the grid shows what is copied. The copy is kept while you switch between routines, so you can paste a block into a different routine's timeline too (the category is matched by name there, and left empty when the other routine has no category of that name). The right-click menu of an empty slot also has **New item here**.
9. Reorder tables by dragging the handle at the left of a header, rename with the pencil icon, collapse a table with the chevron, and search or re-sort the list with the toolbar above the tables.

## Good to know

- Times snap to 15 minutes on the timeline, and a block cannot shrink below 15 minutes. Clicking an empty spot picks a half-hour slot and suggests one hour; you can adjust the times in the dialog.
- Deleting a slot also removes the check-offs already recorded for it in past weeks, so the timeline asks for confirmation first. Right-click deletion only removes that routine item; the category and the other days stay.
- A pasted block that would run past midnight is moved up to the latest 15-minute start that fits, and pasting does nothing while a drag is in progress or when the pointer is not over a day column. The shortcuts only work while the timeline itself has focus (click a block or the grid first), never while you are typing in a dialog.
- An item with a start time but no end time is open-ended: the timeline draws it one hour tall, and moving it keeps it open-ended. Only dragging its bottom edge fixes an end time.
- Items with no start time cannot be plotted; the timeline lists their titles under the grid instead.
- The timeline's visible window follows your items, padded by an hour each side and at least six hours tall; an empty table shows 06:00 to 22:00.
- Overlapping blocks share the day column side by side rather than covering each other.
- The API rejects an end time that is not after the start time, and the dialog flags the offending day before you can save.
- Deleting a category keeps its items; they return to the top of the table. Deleting a table deletes its items and cannot be undone.
- Cloning an action to another table drops its category, because categories belong to one table. Duplicating within the same table keeps it.
- The table list order, the search box and the sort menu only change what you see; drag-reordering works when the sort is "Custom order" and the search box is empty.
- Collapsed or expanded state is remembered per device, not on the server.
- A day chip or column for Saturday or Sunday is tinted differently so weekends stand out.

Source: `apps/web/src/app/features/routines` · `apps/web/src/app/shared/routine-timeline.ts` · `/api/routines`
