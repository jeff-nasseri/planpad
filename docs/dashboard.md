# Dashboard

The Dashboard is PlanPad's home page: a single view of your time, your routine progress and your spending.

## What it's for

Everything else in PlanPad lives on its own page, so the Dashboard exists to answer the daily questions in one glance: how far into life you are, how well you are keeping your routine, what your habits look like this month, and what this month is costing. It also gives you one-click routes into the current week and the current cost month, so you rarely need the navigation menu for day-to-day use.

## How it works

The page loads three things from the API when it opens: the dashboard statistics, the current year's calendar of routine activity, and the habit analytics for recent months.

The dashboard statistics carry your profile date of birth, counts of weeks, routines, backlog cards, ideas, pages and notes, the overall routine completion across every week, the id of the week that covers today, and the cost totals for the current month. Overall completion is calculated by summing, over all weeks, the routine items each week's assigned routine contains and the items you have ticked as done in that week.

Loading the dashboard has one quiet side effect: if the week covering today has no routine assigned yet, the server inherits the routine from the most recent earlier week that had one, on the idea that a routine is something you keep doing week after week.

The age counter runs entirely in your browser. A one-second timer keeps the current time fresh, and the age is recomputed from your date of birth on every tick, so the seconds column counts up live.

## Using it

1. Open PlanPad. After signing in you land on the Dashboard, greeted by name with "Good morning", "Good afternoon" or "Good evening" depending on the hour.
2. Read the "Live age" card. It shows the date of birth from your profile ("BORN 1990-01-01" style) and your age broken into years, months, days, hours, minutes and seconds. The seconds value pulses once per second. If the date is wrong, change it on the [Settings](settings.md) page.
3. Look at "Life in years" next to it. It draws 100 small cells, one per year of a hundred-year life. Years you have lived are filled amber, the current year is partially filled in proportion to how far through it you are, and the rest are hollow. A line above states the exact figure, for example "34.5 of 100 years lived · 35%".
4. Check "Overall routine completion". The percentage and progress bar cover every generated week, and a note below tells you how many weeks exist.
5. Use the "Shortcuts" card. "Current week" opens this week's planning page when a week covering today exists; when none does, it opens the [Timeline](timeline.md) instead, labelled "NO WEEK YET". "Current month costs" and the total tile beside it both open the current month on the [Costs](costs.md) page; the tile shows the month's spending as euro and dollar totals.
6. Review the "Habits" card. It names the habit table whose date range includes today (the most recently started one when several do) and lists each habit with its current streak, a progress bar and a completion percentage. Below, a TREND row shows the completion rate of up to the last six habit tables, oldest first and labelled by start date ("1 NOV 26 64%", with the table's name and range in the tooltip), with the change against the previous table in points. "Open habits" takes you to the full [Habits](habits.md) page.
7. Scan the "Activity overview". It is a GitHub-style heatmap of the current year, one square per day, shaded amber by that day's routine completion. Hover a square for its date and done count, or click it to see a summary line ("Saturday, 21 June 2026 · 3/5 routine items · 60%") with an "Open week" button when the day belongs to a generated week.
8. Finish with the "At a glance" tiles. Each is a counter that doubles as a link: Weeks and Notes open the Timeline, Routines opens [Routines](routines.md), To do and Done open the Backlog, and Ideas and Pages open their own sections.

There is also a "Current week" button in the page header, next to the headline, whenever a current week exists.

## Good to know

- The age and life-grid cards only appear once your profile has a date of birth loaded; the current year's fill is approximated as months plus days divided by thirty, over twelve.
- Overall completion shows 0% until at least one week has routine items to count.
- The current cost month is determined in UTC, matching the rest of the app's date handling.
- A month with no spending shows its total as €0.00; otherwise only the currencies you actually spent in appear.
- Habit streaks of three days or more are highlighted. A habit's rate counts done days against the days of the table's range that have elapsed so far, not the whole range.
- The Habits card shows a hint instead of rows when the running table has no habits, and tells you to create a table in Habits when no table's range includes today.
- Heatmap squares with no routine data stay hollow; the deeper the amber, the higher that day's completion rate.
- The heatmap always shows the calendar year you are currently in, and scrolls sideways on narrow screens.
- The habit and activity cards are optional: if their data fails to load, the rest of the Dashboard still renders.
- The page shows "Loading…" until the statistics arrive; if that request fails you get an error notification instead.

Source: `apps/web/src/app/features/dashboard` · `/api/dashboard`, `/api/calendar`, `/api/habits/analytics`
