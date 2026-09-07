# Goals

Long-range life goals, each drawn as a dot on a single time roadmap, with achieved goals collecting in an Achievements list.

## What it's for

Goals are for the things that take months or years, not this week's tasks. Instead of a plain list, PlanPad puts every goal on one shared time line so you can see how your ambitions spread across the coming years, whether progress is keeping pace with the calendar, and what you have already achieved. Day-to-day repetition lives in [Routines](routines.md) and [Habits](habits.md); a goal is the destination those build towards.

## How it works

A goal has a title, an optional description, a start date, an estimation, a progress percentage, and a colour (amber, sage, rose, sky or violet). You type the estimation as a number of days, weeks, months or years, but it is always stored as a day count (weeks count as 7 days, months as 30, years as 365). The target date is simply the start date plus the estimation, so it is never entered directly; changing either the start date or the estimation moves it.

Progress is a whole number from 0 to 100. The moment a goal reaches 100%, the server stamps it with an achieved timestamp (`completedAt`) and it counts as achieved. That timestamp records when 100% was first reached: later edits leave it alone, and it only clears if you drop progress back below 100. The Achievements list is therefore always exactly the goals sitting at 100%.

Each goal also has a derived status: achieved (100%), overdue (today is past the target date), upcoming (today is before the start date), or in progress.

The roadmap draws one horizontal line from the earliest start date of any goal to the latest target date, and places a coloured dot for each goal on its target date. Axis ticks adapt to the horizon: a short roadmap shows weekly ticks (one per Monday), and longer ones coarsen to months, quarters, years, and eventually one tick per decade. When today falls inside the range, a TODAY marker and vertical line show where you stand.

## Using it

1. Open the Goals page and press **New goal**.
2. Fill in the dialog: a title (required), an optional description, a start date (defaults to today), and an estimation as a number plus a unit. A hint under the estimation shows the resulting target date and its day count as you type.
3. Optionally set a starting progress percentage and pick a colour swatch, then press **Create**.
4. The goal appears as a dot on the roadmap and as a card in the open-goals grid, sorted by soonest target first. The card shows a status chip, the description, a progress bar, and a footer with the date span, the estimation, and a countdown such as "12 days left", "due today" or "3 days overdue".
5. Hover a dot (or focus it with the keyboard) to see its card: title, status, dates, progress bar, and for unfinished goals a line reading "expected N% by today", which is where progress would sit if you moved at a steady pace from start to target. Compare it with the actual percentage to see whether you are ahead or behind.
6. Click a dot to open the same dialog and edit the goal. You can also use the three-dot menu on any card, which adds **Mark achieved** (jumps progress to 100%) and **Delete** (asks for confirmation; deletion cannot be undone).
7. When a goal reaches 100% it leaves the open grid and joins the **Achievements** card below, newest first, showing the achieved date alongside the originally planned date span.

## Good to know

- Estimation ranges from 1 day to 100 years (36,500 days); the dialog warns you and refuses to save beyond that, and the target date must stay before the year 10000.
- When you edit a goal, the estimation is shown in the largest unit that divides the stored day count evenly, so 90 days reappears as 3 months.
- Percentages typed outside 0 to 100 are clamped, and decimals are rounded.
- Titles are capped at 200 characters and descriptions at 10,000.
- Goals whose target dates sit close together stack their dots above the line, up to three high. A denser group collapses into a single larger cluster dot showing the number of goals; its hover card lists up to six of them with their percentages, then "+N more". Clicking a cluster dot only toggles that list, which also makes it usable on touch screens; open one of its goals from the card grid instead.
- Titles along the roadmap take the first free label row (below the line, above it, then a second row of each) and are hidden rather than overprinted when space runs out. The dot itself still carries the goal's name for screen readers, and the hover card always shows it.
- On crowded or long horizons the roadmap widens beyond the page and scrolls horizontally, keeping distinct target dates visibly apart. A footer states the full date range and the goal count.
- Achieved dots carry a check mark, and their hover card shows the achieved date instead of the expected pace.
- The colour you pick tints the goal's dot, card and achievement entry; new goals default to amber.
- With no goals at all, the page shows a single prompt to add your first one.

Source: `apps/web/src/app/features/goals` · `apps/web/src/app/shared/goal-roadmap.*` · `/api/goals`
