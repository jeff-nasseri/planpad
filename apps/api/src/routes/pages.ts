import { Router } from 'express';
import { z } from 'zod';
import AdmZip from 'adm-zip';
import type { ImportPagesResult, Page, PageNode } from '@planpad/shared';
import { getDb } from '../db/connection';
import { mapPage } from '../db/mappers';
import { requireAuth } from '../auth/middleware';
import { nowIso } from '../util/time';
import { asyncHandler, badRequest, intParam, notFound } from '../util/http';

const createSchema = z.object({
  parentId: z.number().int().nullable().optional(),
  title: z.string().min(1).max(200),
  content: z.string().max(500000).default(''),
  sortOrder: z.number().int().optional(),
});

const updateSchema = z.object({
  parentId: z.number().int().nullable().optional(),
  title: z.string().min(1).max(200).optional(),
  content: z.string().max(500000).optional(),
  sortOrder: z.number().int().optional(),
});

const importSchema = z.object({ zipBase64: z.string().min(1) });

/** A node in a Trilium "format 2" export's !!!meta.json file tree. */
interface TriliumNote {
  noteId?: string;
  title?: string;
  notePosition?: number;
  /** content file (leaf or note with own text), relative to the parent dir. */
  dataFileName?: string;
  /** directory holding this note's children, relative to the parent dir. */
  dirFileName?: string;
  children?: TriliumNote[];
}

function buildTree(pages: Page[]): PageNode[] {
  const byId = new Map<number, PageNode>();
  pages.forEach((p) => byId.set(p.id, { ...p, children: [] }));
  const roots: PageNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId)) byId.get(node.parentId)!.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/**
 * Blank out every node's content in place. The tree only needs titles +
 * structure (and the pre-computed wordCount) to render; shipping the full
 * markdown of hundreds of pages would bloat the payload for nothing — the
 * editor fetches a page's content on demand via GET /pages/:id.
 */
function stripContent(nodes: PageNode[]): PageNode[] {
  for (const n of nodes) {
    n.content = '';
    if (n.children.length) stripContent(n.children);
  }
  return nodes;
}

/** Escape LIKE wildcards so a user's query is matched literally. */
function likeTerm(q: string): string {
  return `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

/** Collect a page id and all of its descendant ids (to block cyclic re-parenting). */
function descendantIds(id: number): Set<number> {
  const db = getDb();
  const result = new Set<number>([id]);
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    const children = db.prepare('SELECT id FROM page WHERE parent_id = ?').all(current) as Array<{ id: number }>;
    for (const c of children) {
      if (!result.has(c.id)) {
        result.add(c.id);
        stack.push(c.id);
      }
    }
  }
  return result;
}

export function pagesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler((_req, res) => {
      const pages = getDb()
        .prepare('SELECT * FROM page ORDER BY sort_order, title, id')
        .all()
        .map(mapPage);
      res.json(stripContent(buildTree(pages)));
    }),
  );

  // Full-text-ish search across title + content. Returns a flat list of matching
  // pages (content stripped) so the client doesn't have to hold every page's
  // markdown in memory just to filter it. Must be registered before "/:id".
  router.get(
    '/search',
    asyncHandler((req, res) => {
      const q = String(req.query.q ?? '').trim().toLowerCase();
      if (!q) {
        res.json([]);
        return;
      }
      const like = likeTerm(q);
      const rows = getDb()
        .prepare(
          `SELECT * FROM page
           WHERE lower(title) LIKE ? ESCAPE '\\' OR lower(content) LIKE ? ESCAPE '\\'
           ORDER BY sort_order, title, id
           LIMIT 100`,
        )
        .all(like, like)
        .map(mapPage)
        .map((p) => ({ ...p, content: '' }));
      res.json(rows);
    }),
  );

  router.get(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const row = getDb().prepare('SELECT * FROM page WHERE id = ?').get(id);
      if (!row) throw notFound('Page');
      res.json(mapPage(row));
    }),
  );

  router.post(
    '/',
    asyncHandler((req, res) => {
      const body = createSchema.parse(req.body);
      const db = getDb();
      if (body.parentId != null) {
        const parent = db.prepare('SELECT id FROM page WHERE id = ?').get(body.parentId);
        if (!parent) throw notFound('Parent page');
      }
      const now = nowIso();
      const nextOrder =
        body.sortOrder ??
        ((db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM page WHERE IFNULL(parent_id, 0) = IFNULL(?, 0)')
          .get(body.parentId ?? null) as { n: number }).n);
      const info = db
        .prepare(
          `INSERT INTO page (parent_id, title, content, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(body.parentId ?? null, body.title, body.content, nextOrder, now, now);
      res.status(201).json(mapPage(db.prepare('SELECT * FROM page WHERE id = ?').get(Number(info.lastInsertRowid))));
    }),
  );

  router.put(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const db = getDb();
      const row: any = db.prepare('SELECT * FROM page WHERE id = ?').get(id);
      if (!row) throw notFound('Page');
      const body = updateSchema.parse(req.body);

      let parentId = row.parent_id;
      if (body.parentId !== undefined) {
        if (body.parentId != null) {
          if (descendantIds(id).has(body.parentId)) {
            throw badRequest('Cannot move a page under itself or one of its descendants');
          }
          const parent = db.prepare('SELECT id FROM page WHERE id = ?').get(body.parentId);
          if (!parent) throw notFound('Parent page');
        }
        parentId = body.parentId;
      }

      db.prepare(
        'UPDATE page SET parent_id = ?, title = ?, content = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      ).run(
        parentId,
        body.title ?? row.title,
        body.content ?? row.content,
        body.sortOrder ?? row.sort_order,
        nowIso(),
        id,
      );
      res.json(mapPage(db.prepare('SELECT * FROM page WHERE id = ?').get(id)));
    }),
  );

  router.delete(
    '/:id',
    asyncHandler((req, res) => {
      const id = intParam(req.params.id);
      const info = getDb().prepare('DELETE FROM page WHERE id = ?').run(id);
      if (info.changes === 0) throw notFound('Page');
      res.status(204).end();
    }),
  );

  // --- Import a Trilium (.zip) export, preserving the note hierarchy ---
  router.post(
    '/import',
    asyncHandler((req, res) => {
      const { zipBase64 } = importSchema.parse(req.body);
      const buffer = Buffer.from(zipBase64, 'base64');
      if (buffer.length === 0) throw badRequest('The uploaded file is empty');
      if (buffer.length > 60 * 1024 * 1024) throw badRequest('Zip too large (max ~60MB)');

      let zip: AdmZip;
      try {
        zip = new AdmZip(buffer);
      } catch {
        throw badRequest('That file is not a valid .zip archive');
      }
      const entries = zip.getEntries();
      if (entries.length > 50000) throw badRequest('Archive has too many entries');
      type Entry = (typeof entries)[number];
      const byName = new Map<string, Entry>();
      for (const e of entries) byName.set(e.entryName, e);

      const metaEntry =
        byName.get('!!!meta.json') ?? entries.find((e) => e.entryName.endsWith('!!!meta.json'));
      if (!metaEntry) throw badRequest('No "!!!meta.json" found — this is not a Trilium export');

      let meta: { files?: TriliumNote[] };
      try {
        meta = JSON.parse(metaEntry.getData().toString('utf8'));
      } catch {
        throw badRequest('Could not read the Trilium metadata (invalid JSON)');
      }
      const roots = Array.isArray(meta.files) ? meta.files : [];
      if (!roots.length) throw badRequest('The Trilium export contains no notes');

      const db = getDb();
      const now = nowIso();
      const insert = db.prepare(
        'INSERT INTO page (parent_id, title, content, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      );

      let imported = 0;
      let totalBytes = 0;
      const MAX_BYTES = 150 * 1024 * 1024;
      const MAX_NOTES = 20000;

      const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
      const readContent = (path: string): string => {
        const e = byName.get(path);
        if (!e) return '';
        const data = e.getData();
        totalBytes += data.length;
        if (totalBytes > MAX_BYTES) throw badRequest('Import content is too large');
        return data.toString('utf8');
      };

      const walk = (note: TriliumNote, parentDir: string, parentId: number | null): void => {
        if (imported >= MAX_NOTES) throw badRequest('Too many notes to import');
        const content = note.dataFileName ? readContent(joinPath(parentDir, note.dataFileName)) : '';
        const title = (note.title ?? '').trim() || 'Untitled';
        const info = insert.run(parentId, title, content, note.notePosition ?? 0, now, now);
        imported++;
        const newId = Number(info.lastInsertRowid);
        if (note.children && note.children.length) {
          // A note's children live under its dirFileName directory.
          const childDir = note.dirFileName ? joinPath(parentDir, note.dirFileName) : parentDir;
          for (const c of note.children) walk(c, childDir, newId);
        }
      };

      const tx = db.transaction(() => {
        for (const root of roots) {
          // Trilium's synthetic "root" note is just a container — import its
          // children as top-level PlanPad pages so the real hierarchy is kept.
          if (root.noteId === 'root') {
            const baseDir = root.dirFileName ?? 'root';
            for (const c of root.children ?? []) walk(c, baseDir, null);
          } else {
            walk(root, '', null);
          }
        }
      });
      tx();

      res.json({ imported } satisfies ImportPagesResult);
    }),
  );

  return router;
}
