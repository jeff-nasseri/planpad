# Calendar

A read-only, year-at-a-glance view of how consistently you complete your routines, plus a monthly picture of predicted versus actual spending.

## What it's for

Week views tell you what to do today; the Calendar tells you how the year is going. It condenses every day of a year into a GitHub-style activity heatmap so streaks and gaps are visible at a glance, backs that up with a daily progress chart, and puts a predicted-versus-actual cost chart alongside so you can review money and habits in one place. Nothing on this page edits data. It only reads what you have built elsewhere.

## How it works

The heatmap is driven by your [routines](routines.md) and [weeks](timeline-weeks.md). For each day of the chosen year, the server finds the week that covers that date, looks at the routine table assigned to that week, and counts how many routine items are scheduled on that weekday and how many you marked done. Each day therefore has a completion rate between 0 and 1, or none at all when the day falls outside any generated week or its week has no routine assigned. The page also sums these counts per month and for the whole year.

Only items you marked done count as completed. Denied items are recorded in the day detail but never count as progress.

The cost chart reuses the Costs feature's yearly summary: each month's predicted total (the cost group mapped to that month plus any extra costs) next to its actual total (recorded spending plus extras). Totals are kept per currency (EUR and USD) and amounts are never converted between currencies, so the chart shows one currency at a time.

## Using it

1. Open **Calendar** in the sidebar. The current year loads by default.
2. Read the summary line above the heatmap, for example "2026, 84% of routine items completed". The legend runs from LESS to MORE: hollow cells have no completed items, and cells shade towards amber as the day's completion rate rises. Weekend cells carry a faint outline. Hover any cell for a tooltip with the date and its done/total count.
3. Click a day to drill in. A **Day detail** panel opens below the heatmap with the full date, a summary such as "3 done · 1 denied · 5 items", Done and Denied progress bars, and the list of routine items scheduled on that weekday, each with its check state and time. Click the close button (or pick another day) to move on.
4. Scroll to **Daily progress**. Each amber bar is the number of routine items you completed on one day; the sage line is a trailing 7-day average, so one bad day does not hide the trend. Hover a day's column for its exact count. A sub-line shows the year's total completed items.
5. Scroll to **Monthly costs, predicted vs actual**. Amber bars are predicted, sage bars are actual. When more than one currency holds data in the year, pill buttons in the legend switch between them. Hover a month for both figures; click a month to open that month's cost detail page.
6. Use the arrows either side of the year in the page header to move between years. Both charts and the heatmap reload, and any selected day is cleared.

## Good to know

- The page always renders a full calendar year, January to December, and defaults to the current year. There is no limit on how far back or forward you can navigate.
- Heatmap shading reflects the share of that day's items completed, while the daily chart plots raw counts, so a day with one item done out of one can be brighter than a day with five out of ten.
- Days with no scheduled routine items stay hollow and their tooltip shows 0/0. Clicking one still opens the detail panel, which reports that nothing is scheduled.
- The cost chart picks EUR by default and falls back to the first currency that actually holds data. The currency switch only appears when both currencies have money recorded in the year.
- If no month of the year has costs, the cost card explains that you need to map a month to a cost group on the Costs page, and links there.
- The heatmap and both charts scroll horizontally on narrow screens rather than squashing.
- A compact version of the same heatmap appears on the dashboard; it is the same data and the same click-to-inspect behaviour.
- The year view is computed from your weeks and checks on every load, so it always matches what you tick off during the week.

Source: `apps/web/src/app/features/calendar` · `apps/web/src/app/shared/year-heatmap.ts` · `/api/calendar` (with `/api/costs/months/:year` and `/api/weeks/:id` for the charts and drill-down)
