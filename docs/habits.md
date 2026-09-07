# Habits

Habit tables turn one month into weekly tick grids: a row per habit, a checkbox per day.

## What it's for

Habits you want to build stick better when you record them daily and can see the run of ticks grow. The Habits page gives each month its own table of habits, split into the weeks of that month, so ticking a day takes one click and a whole month fits on one screen. The dashboard then reads those ticks back to you as completion rates, streaks and a month-over-month trend.

## How it works

A habit table has a name and, usually, an assigned month (a year plus month pair; the two are always set together). Each month can have at most one table, so "August 2026" always means one specific grid.

From the assigned month, the server generates the weekly grids: Monday-to-Sunday weeks, starting from the Monday on or before the 1st and running until the week that contains the month's last day. Days that fall outside the month still appear in the first and last week but are dimmed and cannot be ticked.

Inside a table you add habit items, which become the rows of every weekly grid. A tick is a check record for one habit on one date; ticking again removes it. Checks are only accepted for real calendar dates inside the table's month.

A table without an assigned month keeps its habits as a plain list, with no grids and no ticking, until you give it a month.

## Using it

1. Open Habits from the sidebar. At the top, type a table name (for example "August habits"), pick its month in the month field (pre-filled with the current month) and press Add table. The weekly grids are generated from the month straight away. Submitting without a name shows a reminder instead of creating anything.
2. In the new table's card, type a habit into the "New habit" field (for example "Read 20 pages") and press Add habit. Repeat for each habit; new rows go to the bottom.
3. Tick days by clicking the cell where a habit's row meets a day's column. The cell fills with a check mark at once; clicking again clears it. Today's column is highlighted and weekend columns are tinted.
4. Watch the week header: each weekly grid shows a WEEK label with its date range and a running count such as 12/40, meaning ticked cells out of the week's in-month cells.
5. Rename a table by editing its title in place; the change saves when you leave the field. Change its month with the month picker on the card, which regenerates the grids. Delete a habit with the small cross at the end of its row in the first weekly grid, or delete the whole table with the bin button; both ask for confirmation first.
6. Jump in from the Timeline: every month row there has a habits icon that links straight to the Habits page and highlights that month's table. See [Timeline](timeline.md).
7. Check your progress on the [Dashboard](dashboard.md). When the current month has a table, the Habits card lists each habit with its completion rate so far, a progress bar and a streak counter, plus a TREND row of up to six recent months with the change against the previous month in points.

## Good to know

- One table per month: assigning a month that already has a table shows an error and the picker snaps back.
- You can create or leave a table with no month. Its habits and any earlier ticks are kept; the grids and checkboxes return when you assign a month again.
- Ticks save optimistically: the cell flips immediately, and only reverts if the server rejects the change.
- The server refuses ticks outside the table's month and impossible dates such as 31 February, so stray data cannot creep into a grid.
- Completion rates for the running month divide by elapsed days only, so a perfect week early in the month reads 100%, not 25%.
- A streak counts consecutive ticked days ending today or yesterday; an unticked today does not break it, because the day is not over yet. Streaks never cross the month boundary of the table.
- Months with nothing to measure return no numbers: a table with no habits, or a month that has not started, is left out of the dashboard trend rather than shown as 0%.
- The trend delta only appears once two or more months have data.
- Clearing a table's name saves it as "Untitled". Table names are capped at 120 characters and habit titles at 200.
- Deleting a table or a habit also deletes its daily checks, and there is no undo.
- Tables are listed newest month first; tables without a month sit at the end.
- Dates follow the app's UTC convention, matching the rest of PlanPad.

Source: `apps/web/src/app/features/habits` · `/api/habits` (analytics at `/api/habits/analytics`, shown on the dashboard)
