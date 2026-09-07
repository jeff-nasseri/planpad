import { Router } from 'express';
import { z } from 'zod';
import type {
  CostGroup,
  CostMonthSummary,
  CostReport,
  Currency,
  CurrencyTotals,
  MonthCostDetail,
  MonthGroupItem,
  OrphanActual,
} from '@planpad/shared';
import { getDb } from '../db/connection';
import { requireAuth } from '../auth/middleware';
import { mapCostActual, mapCostCategory, mapCostGroup, mapCostItem, mapMonthCost } from '../db/mappers';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const currencySchema = z.enum(['EUR', 'USD']);

const categorySchema = z.object({
  name: z.string().min(1).max(120),
  parentId: z.number().int().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

const groupSchema = z.object({ name: z.string().min(1).max(120) });

const itemSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).default(''),
  expense: z.number().finite().min(0).max(1e9),
  currency: currencySchema.default('EUR'),
  categoryId: z.number().int().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

const monthCostSchema = itemSchema.omit({ sortOrder: true });

const actualSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).default(''),
  expense: z.number().finite().min(0).max(1e9),
});

const assignSchema = z.object({ costGroupId: z.number().int().nullable() });

/** Money is stored to the cent. */
const cents = (v: number): number => Math.round(v * 100) / 100;

function yearParam(raw: string): number {
  const y = intParam(raw, 'year');
  if (y < 1970 || y > 2100) throw badRequest('Year out of range');
  return y;
}

function monthParam(raw: string): number {
  const m = intParam(raw, 'month');
  if (m < 1 || m > 12) throw badRequest('Month must be 1-12');
  return m;
}

/** 400 unless the category exists (any level). */
function assertCategory(categoryId: number | null | undefined): void {
  if (categoryId == null) return;
  if (!getDb().prepare('SELECT id FROM cost_category WHERE id = ?').get(categoryId)) {
    throw badRequest('Cost category does not exist');
  }
}

/**
 * 400 unless the parent is a valid nesting target: an existing TOP-LEVEL
 * category (only two levels), and not the category itself.
 */
function assertValidParent(parentId: number | null | undefined, selfId?: number): void {
  if (parentId == null) return;
  if (selfId !== undefined && parentId === selfId) throw badRequest('A category cannot be its own parent');
  const parent: any = getDb().prepare('SELECT id, parent_id FROM cost_category WHERE id = ?').get(parentId);
  if (!parent) throw badRequest('Parent category does not exist');
  if (parent.parent_id != null) throw badRequest('Only one level of subcategories is supported');
}

function loadGroup(id: number): CostGroup {
  const db = getDb();
  const row = db.prepare('SELECT * FROM cost_group WHERE id = ?').get(id);
  if (!row) throw notFound('Cost group');
  const items = db
    .prepare('SELECT * FROM cost_item WHERE cost_group_id = ? ORDER BY sort_order, id')
    .all(id)
    .map(mapCostItem);
  return { ...mapCostGroup(row), items };
}

interface CostRow {
  category_id: number | null;
  expense: number;
  currency: Currency;
}

/** Totals per currency + per category (sorted biggest first). */
function buildReport(rows: CostRow[]): CostReport {
  const db = getDb();
  const cats = new Map<number, any>(
    (db.prepare('SELECT * FROM cost_category').all() as any[]).map((c) => [c.id, c]),
  );
  const displayName = (id: number | null): string => {
    if (id == null) return 'Uncategorised';
    const c = cats.get(id);
    if (!c) return 'Uncategorised';
    if (c.parent_id != null) {
      const p = cats.get(c.parent_id);
      return p ? `${p.name} / ${c.name}` : c.name;
    }
    return c.name;
  };

  const totals: CurrencyTotals = { EUR: 0, USD: 0 };
  const byCat = new Map<number, { categoryId: number | null; totals: CurrencyTotals; count: number }>();
  for (const row of rows) {
    totals[row.currency] += row.expense;
    const catId = row.category_id != null && cats.has(row.category_id) ? row.category_id : null;
    const key = catId ?? -1;
    let bucket = byCat.get(key);
    if (!bucket) {
      bucket = { categoryId: catId, totals: { EUR: 0, USD: 0 }, count: 0 };
      byCat.set(key, bucket);
    }
    bucket.totals[row.currency] += row.expense;
    bucket.count++;
  }

  const byCategory = [...byCat.values()]
    .map((b) => ({
      categoryId: b.categoryId,
      name: displayName(b.categoryId),
      totals: { EUR: cents(b.totals.EUR), USD: cents(b.totals.USD) },
      count: b.count,
    }))
    .sort((a, b) => b.totals.EUR + b.totals.USD - (a.totals.EUR + a.totals.USD));

  return {
    totals: { EUR: cents(totals.EUR), USD: cents(totals.USD) },
    byCategory,
    itemCount: rows.length,
  };
}

/**
 * Real tracked spending of one month, per currency: every actual recorded that
 * month (including any left behind by a remap) plus the month's one-off extras.
 * Each row carries its own currency; nothing is converted.
 */
function monthActualTotals(year: number, month: number): CurrencyTotals {
  const db = getDb();
  const totals: CurrencyTotals = { EUR: 0, USD: 0 };
  const add = (rows: Array<{ currency: Currency; expense: number }>) => {
    for (const row of rows) {
      if (row.currency === 'EUR' || row.currency === 'USD') totals[row.currency] += row.expense;
    }
  };
  add(
    db.prepare('SELECT currency, expense FROM cost_actual WHERE year = ? AND month = ?').all(year, month) as Array<{
      currency: Currency;
      expense: number;
    }>,
  );
  add(
    db.prepare('SELECT currency, expense FROM month_cost WHERE year = ? AND month = ?').all(year, month) as Array<{
      currency: Currency;
      expense: number;
    }>,
  );
  return { EUR: cents(totals.EUR), USD: cents(totals.USD) };
}

/** All cost rows of one month: the mapped group's items + that month's extras. */
function monthRows(year: number, month: number): { groupId: number | null; rows: CostRow[] } {
  const db = getDb();
  const plan: any = db
    .prepare('SELECT cost_group_id FROM month_plan WHERE year = ? AND month = ?')
    .get(year, month);
  const groupId: number | null = plan?.cost_group_id ?? null;
  const rows: CostRow[] = [];
  if (groupId != null) {
    rows.push(
      ...(db
        .prepare('SELECT category_id, expense, currency FROM cost_item WHERE cost_group_id = ?')
        .all(groupId) as CostRow[]),
    );
  }
  rows.push(
    ...(db
      .prepare('SELECT category_id, expense, currency FROM month_cost WHERE year = ? AND month = ?')
      .all(year, month) as CostRow[]),
  );
  return { groupId, rows };
}

export function costsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  // --- Categories (flat list; the client builds the two-level tree) ---

  router.get(
    '/categories',
    asyncHandler((_req, res) => {
      const rows = getDb()
        .prepare('SELECT * FROM cost_category ORDER BY sort_order, id')
        .all()
        .map(mapCostCategory);
      res.json(rows);
    }),
  );

  router.post(
    '/categories',
    asyncHandler((req, res) => {
      const body = categorySchema.parse(req.body);
      assertValidParent(body.parentId);
      const db = getDb();
      const nextOrder =
        body.sortOrder ??
        ((db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM cost_category').get() as { n: number }).n);
      const info = db
        .prepare('INSERT INTO cost_category (parent_id, name, sort_order, created_at) VALUES (?, ?, ?, ?)')
        .run(body.parentId ?? null, body.name, nextOrder, nowIso());
      res
        .status(201)
        .json(mapCostCategory(db.prepare('SELECT * FROM cost_category WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/categories/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM cost_category WHERE id = ?').get(id);
      if (!row) throw notFound('Cost category');
      const body = categorySchema.partial().parse(req.body);
      const parentId = body.parentId === undefined ? row.parent_id : body.parentId;
      assertValidParent(parentId, id);
      if (parentId != null) {
        const hasChildren = db.prepare('SELECT id FROM cost_category WHERE parent_id = ? LIMIT 1').get(id);
        if (hasChildren) throw badRequest('A category with subcategories cannot become a subcategory');
      }
      db.prepare('UPDATE cost_category SET parent_id = ?, name = ?, sort_order = ? WHERE id = ?').run(
        parentId,
        body.name ?? row.name,
        body.sortOrder ?? row.sort_order,
        id,
      );
      res.json(mapCostCategory(db.prepare('SELECT * FROM cost_category WHERE id = ?').get(id)));
    }),
  );

  // Deleting a category deletes its subcategories; costs keep existing and
  // simply become uncategorised (FK ON DELETE SET NULL).
  router.delete(
    '/categories/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM cost_category WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Cost category');
      res.status(204).end();
    }),
  );

  // --- Groups of monthly costs ---

  router.get(
    '/groups',
    asyncHandler((_req, res) => {
      const db = getDb();
      const groups = db.prepare('SELECT * FROM cost_group ORDER BY created_at, id').all() as any[];
      res.json(groups.map((g) => loadGroup(g.id)));
    }),
  );

  router.post(
    '/groups',
    asyncHandler((req, res) => {
      const { name } = groupSchema.parse(req.body);
      const info = getDb()
        .prepare('INSERT INTO cost_group (name, created_at) VALUES (?, ?)')
        .run(name, nowIso());
      res.status(201).json(loadGroup(Number(info.lastInsertRowid)));
    }),
  );

  router.put(
    '/groups/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const { name } = groupSchema.parse(req.body);
      const info = getDb().prepare('UPDATE cost_group SET name = ? WHERE id = ?').run(name, id);
      if (info.changes === 0) throw notFound('Cost group');
      res.json(loadGroup(id));
    }),
  );

  router.delete(
    '/groups/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM cost_group WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Cost group');
      res.status(204).end();
    }),
  );

  // --- Items within a group ---

  router.post(
    '/groups/:id/items',
    asyncHandler((req, res) => {
      const groupId = intParam(req.params.id);
      const db = getDb();
      if (!db.prepare('SELECT id FROM cost_group WHERE id = ?').get(groupId)) throw notFound('Cost group');
      const body = itemSchema.parse(req.body);
      assertCategory(body.categoryId);
      const nextOrder =
        body.sortOrder ??
        ((
          db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM cost_item WHERE cost_group_id = ?')
            .get(groupId) as { n: number }
        ).n);
      const info = db
        .prepare(
          `INSERT INTO cost_item (cost_group_id, category_id, title, description, expense, currency, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          groupId,
          body.categoryId ?? null,
          body.title,
          body.description,
          cents(body.expense),
          body.currency,
          nextOrder,
          nowIso(),
        );
      res
        .status(201)
        .json(mapCostItem(db.prepare('SELECT * FROM cost_item WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/groups/:id/items/:itemId',
    asyncHandler((req, res) => {
      const groupId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const db = getDb();
      const row: any = db
        .prepare('SELECT * FROM cost_item WHERE id = ? AND cost_group_id = ?')
        .get(itemId, groupId);
      if (!row) throw notFound('Cost item');
      const body = itemSchema.partial().parse(req.body);
      if (body.categoryId !== undefined) assertCategory(body.categoryId);
      db.prepare(
        `UPDATE cost_item
            SET category_id = ?, title = ?, description = ?, expense = ?, currency = ?, sort_order = ?
          WHERE id = ?`,
      ).run(
        body.categoryId === undefined ? row.category_id : body.categoryId,
        body.title ?? row.title,
        body.description ?? row.description,
        body.expense === undefined ? row.expense : cents(body.expense),
        body.currency ?? row.currency,
        body.sortOrder ?? row.sort_order,
        itemId,
      );
      res.json(mapCostItem(db.prepare('SELECT * FROM cost_item WHERE id = ?').get(itemId)));
    }),
  );

  router.delete(
    '/groups/:id/items/:itemId',
    asyncHandler((req, res) => {
      const groupId = intParam(req.params.id);
      const itemId = intParam(req.params.itemId, 'itemId');
      const info = getDb()
        .prepare('DELETE FROM cost_item WHERE id = ? AND cost_group_id = ?')
        .run(itemId, groupId);
      if (info.changes === 0) throw notFound('Cost item');
      res.status(204).end();
    }),
  );

  // --- Monthly planning ---

  // The 12 months of one year, each with its mapped group + combined totals.
  router.get(
    '/months/:year',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const db = getDb();
      const result: CostMonthSummary[] = [];
      for (let month = 1; month <= 12; month++) {
        const { groupId, rows } = monthRows(year, month);
        const report = buildReport(rows);
        const groupName = groupId
          ? (((db.prepare('SELECT name FROM cost_group WHERE id = ?').get(groupId) as any)?.name as string) ?? null)
          : null;
        const extraCount = (
          db.prepare('SELECT COUNT(*) AS n FROM month_cost WHERE year = ? AND month = ?').get(year, month) as {
            n: number;
          }
        ).n;
        result.push({
          year,
          month,
          costGroupId: groupId,
          groupName,
          totals: report.totals,
          actualTotals: monthActualTotals(year, month),
          extraCount,
        });
      }
      res.json(result);
    }),
  );

  router.get(
    '/months/:year/:month',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const db = getDb();
      const { groupId, rows } = monthRows(year, month);
      const items = groupId
        ? db
            .prepare('SELECT * FROM cost_item WHERE cost_group_id = ? ORDER BY sort_order, id')
            .all(groupId)
            .map(mapCostItem)
        : [];
      // This month's recorded actuals, grouped under their parent cost.
      const actualRows = db
        .prepare('SELECT * FROM cost_actual WHERE year = ? AND month = ? ORDER BY created_at, id')
        .all(year, month)
        .map(mapCostActual);
      const actualsByItem = new Map<number, typeof actualRows>();
      for (const actual of actualRows) {
        const bucket = actualsByItem.get(actual.costItemId);
        if (bucket) bucket.push(actual);
        else actualsByItem.set(actual.costItemId, [actual]);
      }
      const groupItems: MonthGroupItem[] = items.map((item) => {
        const actuals = actualsByItem.get(item.id) ?? [];
        const totals: CurrencyTotals = { EUR: 0, USD: 0 };
        for (const actual of actuals) totals[actual.currency] += actual.expense;
        return {
          ...item,
          actuals,
          actualTotals: { EUR: cents(totals.EUR), USD: cents(totals.USD) },
        };
      });
      const extras = db
        .prepare('SELECT * FROM month_cost WHERE year = ? AND month = ? ORDER BY created_at, id')
        .all(year, month)
        .map(mapMonthCost);
      // Actuals recorded here under a cost the mapped group no longer holds
      // (e.g. the month was remapped): surfaced instead of silently dropped.
      const itemIds = new Set(items.map((i) => i.id));
      const orphanActuals: OrphanActual[] = actualRows
        .filter((a) => !itemIds.has(a.costItemId))
        .map((a) => ({
          ...a,
          costTitle:
            ((db.prepare('SELECT title FROM cost_item WHERE id = ?').get(a.costItemId) as any)?.title as string) ??
            'Removed cost',
        }));

      // Same source as the year overview, so the two views can never disagree.
      const actualTotals = monthActualTotals(year, month);
      const groupName = groupId
        ? (((db.prepare('SELECT name FROM cost_group WHERE id = ?').get(groupId) as any)?.name as string) ?? null)
        : null;
      const detail: MonthCostDetail = {
        year,
        month,
        costGroupId: groupId,
        groupName,
        groupItems,
        extras,
        orphanActuals,
        report: buildReport(rows),
        actualTotals,
      };
      res.json(detail);
    }),
  );

  // Map / unmap a month to a cost group (upsert).
  router.put(
    '/months/:year/:month/group',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const { costGroupId } = assignSchema.parse(req.body);
      const db = getDb();
      if (costGroupId !== null && !db.prepare('SELECT id FROM cost_group WHERE id = ?').get(costGroupId)) {
        throw notFound('Cost group');
      }
      db.prepare(
        `INSERT INTO month_plan (year, month, cost_group_id, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(year, month) DO UPDATE SET cost_group_id = excluded.cost_group_id`,
      ).run(year, month, costGroupId, nowIso());
      res.json({ year, month, costGroupId });
    }),
  );

  // --- Actuals: real spent amounts under one group cost, per month ---

  router.post(
    '/months/:year/:month/items/:itemId/actuals',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const itemId = intParam(req.params.itemId, 'itemId');
      const body = actualSchema.parse(req.body);
      const db = getDb();
      // The cost must be part of the group mapped to this month.
      const plan: any = db
        .prepare('SELECT cost_group_id FROM month_plan WHERE year = ? AND month = ?')
        .get(year, month);
      const item: any = db.prepare('SELECT * FROM cost_item WHERE id = ?').get(itemId);
      if (!item) throw notFound('Cost item');
      if (plan?.cost_group_id == null || plan.cost_group_id !== item.cost_group_id) {
        throw badRequest("Cost is not part of the group mapped to this month");
      }
      // Snapshot the parent's currency: an actual records money already spent,
      // so re-denominating the cost later must not rewrite past records.
      const info = db
        .prepare(
          `INSERT INTO cost_actual (year, month, cost_item_id, title, description, expense, currency, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(year, month, itemId, body.title, body.description, cents(body.expense), item.currency, nowIso());
      res
        .status(201)
        .json(mapCostActual(db.prepare('SELECT * FROM cost_actual WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/months/:year/:month/items/:itemId/actuals/:actualId',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const itemId = intParam(req.params.itemId, 'itemId');
      const actualId = intParam(req.params.actualId, 'actualId');
      const db = getDb();
      const row: any = db
        .prepare('SELECT * FROM cost_actual WHERE id = ? AND year = ? AND month = ? AND cost_item_id = ?')
        .get(actualId, year, month, itemId);
      if (!row) throw notFound('Actual cost');
      const body = actualSchema.partial().parse(req.body);
      db.prepare('UPDATE cost_actual SET title = ?, description = ?, expense = ? WHERE id = ?').run(
        body.title ?? row.title,
        body.description ?? row.description,
        body.expense === undefined ? row.expense : cents(body.expense),
        actualId,
      );
      res.json(mapCostActual(db.prepare('SELECT * FROM cost_actual WHERE id = ?').get(actualId)));
    }),
  );

  router.delete(
    '/months/:year/:month/items/:itemId/actuals/:actualId',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const itemId = intParam(req.params.itemId, 'itemId');
      const actualId = intParam(req.params.actualId, 'actualId');
      const info = getDb()
        .prepare('DELETE FROM cost_actual WHERE id = ? AND year = ? AND month = ? AND cost_item_id = ?')
        .run(actualId, year, month, itemId);
      if (info.changes === 0) throw notFound('Actual cost');
      res.status(204).end();
    }),
  );

  // --- Extra one-off costs of a month ---

  router.post(
    '/months/:year/:month/extras',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const body = monthCostSchema.parse(req.body);
      assertCategory(body.categoryId);
      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO month_cost (year, month, category_id, title, description, expense, currency, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(year, month, body.categoryId ?? null, body.title, body.description, cents(body.expense), body.currency, nowIso());
      res
        .status(201)
        .json(mapMonthCost(db.prepare('SELECT * FROM month_cost WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/months/:year/:month/extras/:id',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db
        .prepare('SELECT * FROM month_cost WHERE id = ? AND year = ? AND month = ?')
        .get(id, year, month);
      if (!row) throw notFound('Extra cost');
      const body = monthCostSchema.partial().parse(req.body);
      if (body.categoryId !== undefined) assertCategory(body.categoryId);
      db.prepare(
        `UPDATE month_cost
            SET category_id = ?, title = ?, description = ?, expense = ?, currency = ?
          WHERE id = ?`,
      ).run(
        body.categoryId === undefined ? row.category_id : body.categoryId,
        body.title ?? row.title,
        body.description ?? row.description,
        body.expense === undefined ? row.expense : cents(body.expense),
        body.currency ?? row.currency,
        id,
      );
      res.json(mapMonthCost(db.prepare('SELECT * FROM month_cost WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/months/:year/:month/extras/:id',
    asyncHandler((req, res) => {
      const year = yearParam(req.params.year);
      const month = monthParam(req.params.month);
      const id = intParam(req.params.id);
      const info = getDb()
        .prepare('DELETE FROM month_cost WHERE id = ? AND year = ? AND month = ?')
        .run(id, year, month);
      if (info.changes === 0) throw notFound('Extra cost');
      res.status(204).end();
    }),
  );

  return router;
}

/** Current-month totals for the dashboard (group + extras, per currency). */
export function currentMonthCostTotals(today: Date): { year: number; month: number; totals: CurrencyTotals } {
  // UTC, matching every other date in the app (nowIso, week boundaries).
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  const { rows } = monthRows(year, month);
  const totals: CurrencyTotals = { EUR: 0, USD: 0 };
  for (const row of rows) totals[row.currency] += row.expense;
  return { year, month, totals: { EUR: cents(totals.EUR), USD: cents(totals.USD) } };
}
