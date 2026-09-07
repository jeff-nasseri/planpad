# Costs

Plan a typical month's expenses once, reuse that plan across the year, and record what you actually spend against it.

## What it's for

Most months look alike: rent, groceries, subscriptions. Costs lets you describe that typical month once as a reusable group, map each calendar month to it, and then track reality inside each month. Predicted amounts sit next to recorded spending, so you can see per month and per category where the money went, without a full accounting tool.

## How it works

Every amount is money in one of two currencies, EUR or USD. Amounts are stored to the cent and totals are kept per currency; the app never converts or adds the two together. Where both currencies hold money you see both, for example "€1,234.56 · $40.00".

The building blocks:

- A **cost group** is a named list of monthly costs, for example "Regular months". Each cost has a title, an optional description, an expense amount, a currency and an optional category.
- **Categories** organise costs for reporting. They have at most two levels: top-level categories and one level of subcategories.
- **Monthly planning** maps each calendar month to one group (or none). The mapped group's costs become that month's predicted expenses.
- **Extras** are one-off costs that belong to a single month rather than to the group, for example a repair bill.
- **Actuals** are real purchases recorded under one of the mapped group's costs. A predicted cost like Groceries at €400 can hold many actuals (Potatoes €12.50, Market €38, and so on). An actual always uses the currency its parent cost had when you recorded it, so changing the cost's currency later does not rewrite past records.

A month's predicted total is the mapped group's costs plus its extras. Its actual total is every recorded actual plus the extras, on the reasoning that an extra is money you did spend. The year overview and the month page compute these from the same source, so they always agree.

## Using it

1. Open **Costs** from the navigation. Create a group by typing a name in "New cost group name" and pressing **Add group**.
2. Press **Add cost** on the group's card. The dialog asks for a title, an optional description, the expense, the currency (EUR by default) and an optional category. The group card shows each cost, its per-currency total and the cost count; pencil and bin icons edit or delete, and the group itself can be renamed inline or deleted.
3. Add categories in the **Categories** card on the right. Type a name and press the plus. Each category row is editable in place (it saves when you leave the field), the arrow icon adds a subcategory (created as "New subcategory", ready to rename), and the bin deletes.
4. In the **Monthly planning** card, pick a group for each month from its dropdown. The chevrons switch year, the current month is highlighted, each row shows the month's predicted total, and a "+N" chip counts its extras. Click the month name (or the open icon) to open the month page.
5. On the month page you can change or clear the mapped group at the top. Click a cost to expand its **actuals** panel, then enter what you bought and the amount and press **Add**. A badge such as "€380.00 of €400.00" compares recorded actuals with the prediction and is flagged when you are over. Actuals can be edited and deleted inline.
6. Use **Add extra cost** for one-off spending this month; it opens the same dialog as a group cost.
7. The **Report** card on the right shows the predicted total, the actual so far (recorded actuals plus extras), and a per-category table sorted by biggest spend, with an "Uncategorised" row for costs without a category.

Beyond the Costs pages, the Calendar year view includes a "Monthly costs — predicted vs actual" bar chart: two bars per month, a currency switch when both currencies hold data, and a click on any month opens its cost page. The dashboard's Shortcuts card links to the current month's costs and shows its running total, and each month header on the [Timeline](timeline-weeks.md) carries a payments icon that jumps to the same page.

## Good to know

- Currency is fixed to EUR or USD per amount. Nothing is ever converted; mixed months simply show two totals.
- Only two category levels exist. A category that has subcategories cannot itself become a subcategory, and a category cannot be its own parent.
- Deleting a category also deletes its subcategories, but the costs under them survive and become uncategorised.
- Deleting a group deletes its costs and every actual recorded under them, and months mapped to it lose their mapping. Deleting a single cost likewise deletes its recorded actuals. Both ask for confirmation and cannot be undone.
- Actuals can only be recorded under a cost that belongs to the group currently mapped to the month.
- If you remap a month after recording actuals, the old records are not dropped: they appear in a "recorded under costs not in this month's group" list, still count as spent, and can be deleted there.
- Extras count in both the predicted and the actual totals for their month.
- New costs default to EUR. Titles are limited to 200 characters, descriptions to 2,000, and amounts must be zero or more.
- The planning view accepts years from 1970 to 2100; a month URL outside that range (such as month 13) shows a friendly invalid state.
- The dashboard's "current month" is determined in UTC, matching the rest of the app's dates.
- A category name cleared and left empty is saved as "Untitled".

Source: `apps/web/src/app/features/costs` · `apps/api/src/routes/costs.ts` · `/api/costs`
