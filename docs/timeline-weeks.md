# Timeline and weeks

The Timeline turns a date range into a stack of Monday-to-Sunday weeks and gives each week its own page for routine checks, one-off tasks and notes.

## What it's for

PlanPad plans in weeks rather than single days. The Timeline is the entry point: it lays every week out under its year and month so you can see at a glance how complete each stretch of time is. Each week then acts as a container that a [routine](routines.md) is stamped onto, so the same weekly schedule becomes a fresh checklist every seven days without you rebuilding it.

## How it works

A week is a fixed Monday-to-Sunday range stored with its year, month and week-of-month number. All three come from the week's Monday, so a week that straddles a month boundary is filed under the month its Monday falls in, and the week-of-month counter is simply the nth Monday-starting week within that month.

Weeks are created by a generator: you give it a start and end date and it inserts one week for every Monday-to-Sunday span the range touches. A range that starts mid-week is expanded back to that week's Monday. Start dates are unique, so running the generator again over an overlapping range keeps the weeks you already have and only fills in the gaps.

Each week can point at one routine table. The routine's items become the week's checklist, and every tick you make is recorded against that week and item pair, not against the routine itself. The completion report divides ticked items by the routine's total item count, and those per-week rates roll up into the month and year percentages on the Timeline.

## Using it

1. Open **Timeline** from the sidebar. If you have no weeks yet, an empty state points you to the generator.
2. In the **Generate weeks** card, pick a start and end date (the form defaults to today through 31 December of the current year) and press **Generate**. A toast tells you how many weeks the timeline now covers.
3. Expand a year, then a month. Each level shows a progress bar and percentage; a week with nothing to complete shows a dash instead. Month headers also carry shortcut icons to that month's [costs](costs.md) and [habits](habits.md).
4. Each week row shows its number, its dates, a chip naming the assigned routine (or "No routine") and its own completion bar. Click the week title or the open icon to go to the week page.
5. On the week page, choose a routine in the **Routine** card. Picking **None** removes it again.
6. The **Checklist** card groups the routine's items by day, Monday to Sunday, with weekend days styled differently. Days with no items are hidden. Each day header shows a done count such as 3/5 and a chevron that folds the day away.
7. Within a day, items without a category come first, followed by each routine category under its coloured heading. Every row has two controls: a tick for "I did this" and a cross for "I didn't do this". Clicking an already active control puts the item back to pending. Rows also show the item's time range or label.
8. Watch the **Report** card update as you tick: it shows the week's percentage, a progress bar and the total and done item counts. The timeline icon in the checklist header opens a drag-editable weekly timeline view of the assigned routine.
9. Add one-off work in **Extra tasks**: pick a day, type a title and press Enter or the add button. Tasks group by day and tick off independently of the routine.
10. Under **Open Notes**, press **Add note**, pick a date inside the week, give it a title and write the body in Markdown. Saved notes list in date order with rendered Markdown, and each has edit and delete actions.

Backlog cards join in automatically: when you give a card on the [Backlog](backlog.md) board a date, the server finds the week whose range contains that date and links the card to it, shown as a "Week" chip on the card. Changing the card's date re-resolves the link.

## Good to know

- Weeks always run Monday to Sunday. You cannot generate a differently shaped week.
- One generate call covers at most 600 weeks, roughly ten years.
- Generating is safe to repeat. Existing weeks, their ticks and their notes are never touched.
- Only "done" ticks count towards completion. "Didn't do" and pending both count as not done.
- A week without a routine, or with an empty routine, reports no rate at all rather than 0%, and it is left out of the month and year averages.
- Switching a week's routine hides the old ticks but does not delete them. Switch back and they reappear.
- Extra tasks never affect the completion report. Only routine items are counted.
- A note's date must fall inside its week; both the date picker and the server enforce this. Note bodies can hold up to 200,000 characters.
- Deleting a week (bin icon on the Timeline, with confirmation) also removes its ticks, extra tasks and notes. Linked backlog cards survive but lose their week link.
- The folded or expanded state of checklist days is remembered per browser, not in the database.
- Week boundaries are computed in UTC on the server, so they do not shift with the server's timezone.

Source: `apps/web/src/app/features/timeline` · `apps/web/src/app/features/week-detail` · `/api/weeks` · `/api/notes`
