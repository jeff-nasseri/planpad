# Habits

Habit tables turn a date range into weekly tick grids: a row per habit, a checkbox per day.

## What it's for

Habits you want to build stick better when you record them daily and can see the run of ticks grow. The Habits page gives each table its own start and end date, split into the weeks of that range, so ticking a day takes one click and the whole range fits on one screen. A table can be a calendar month, a 30-day challenge, a school term or a year. The dashboard then reads those ticks back to you as completion rates, streaks and a trend across your tables.

## How it works

A habit table has a name and a date range: a start date and an end date, both inclusive and always set together. A table can span from a single day up to 366 days, and the range may cross month and year boundaries. Ranges can overlap, so a year-long reading table can run next to a 30-day challenge.

From the range, the server generates the weekly grids: Monday-to-Sunday weeks, starting from the Monday on or before the start date and running until the week that contains the end date. Days of those weeks that fall outside the range still appear in the first and last week, but are dimmed and cannot be ticked.

Inside a table you add habit items, which become the rows of every weekly grid. A tick is a check record for one habit on one date; ticking again removes it. Checks are only accepted for real calendar dates inside the table's range.

A table without a range (this can only come from older data) keeps its habits as a plain list, with no grids and no ticking, until you give it dates.

## Using it

1. Open Habits from the sidebar. At the top, type a table name (for example "Autumn habits"), pick the START and END dates (pre-filled with the first and last day of the current month) and press Add table. The weekly grids are generated straight away. If you move the start date past the end date, the end date moves along with it and keeps the same span. Submitting without a name shows a reminder instead of creating anything.
2. In the new table's card, type a habit into the "New habit" field (for example "Read 20 pages") and press Add habit. Repeat for each habit; new rows go to the bottom.
3. Tick days by clicking the cell where a habit's row meets a day's column. The cell fills with a check mark at once; clicking again clears it. Today's column is highlighted and weekend columns are tinted.
4. Watch the week header: each weekly grid shows a label such as WEEK 2 - 9 NOV to 15 NOV (only the days inside the range) and a running count such as 12/40, meaning ticked cells out of the week's in-range cells.
5. Rename a table by editing its title in place; the change saves when you leave the field. Change its range with the START and END pickers on the card, which regenerates the grids. A pick that is refused (an end before the start, or a range longer than 366 days) shows an error and the picker goes back to its old value. Delete a habit with the small cross at the end of its row in the first weekly grid, or delete the whole table with the bin button; both ask for confirmation first.
6. Jump in from the Timeline: every month row there has a habits icon that links straight to the Habits page and highlights every table whose range touches that month. See [Timeline](timeline-weeks.md).
7. Check your progress on the [Dashboard](dashboard.md). When a table's range includes today, the Habits card lists each habit with its completion rate so far, a progress bar and a streak counter, plus a TREND row of up to six recent tables with the change against the previous table in points.

## Good to know

- Tables made before date ranges existed tracked one month. They were converted automatically: October 2026 became 1 October to 31 October 2026, and all ticks were kept. Export files made in that era still import, with each month converted the same way.
- Overlapping ranges are allowed. When several tables include today, the dashboard shows the one that started last (the newest one when they start on the same day).
- Shrinking a range does not delete anything: ticks outside it are kept, hidden and not counted, and widening the range again brings them back.
- The server refuses ticks outside the table's range and impossible dates such as 31 February. It also refuses ranges where the end is before the start, that are longer than 366 days, or that fall outside 1970 to 2100.
- Ticks save optimistically: the cell flips immediately, and only reverts if the server rejects the change.
- Completion rates divide by the elapsed days of the range only, so a perfect week early in a long range reads 100%, not 15%. A range that has not started yet has no rate.
- A streak counts consecutive ticked days ending today or yesterday; an unticked today does not break it, because the day is not over yet. Streaks never cross the start or end of the table's range.
- Tables with nothing to measure (no habits, or a range that has not started) are left out of the dashboard trend rather than shown as 0%. The trend change only appears once two or more tables have data.
- Clearing a table's name saves it as "Untitled". Table names are capped at 120 characters and habit titles at 200.
- Deleting a table or a habit also deletes its daily checks, and there is no undo.
- Tables are listed with the latest start date first; tables without dates sit at the end.
- Dates follow the app's UTC convention, matching the rest of PlanPad.

Source: `apps/web/src/app/features/habits` · `/api/habits` (analytics at `/api/habits/analytics`, shown on the dashboard)
