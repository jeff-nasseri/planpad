import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { authRouter } from './routes/auth';
import { backlogRouter } from './routes/backlog';
import { burnoutRouter } from './routes/burnout';
import { calendarRouter } from './routes/calendar';
import { costsRouter } from './routes/costs';
import { funRouter } from './routes/fun';
import { goalsRouter } from './routes/goals';
import { habitsRouter } from './routes/habits';
import { dashboardRouter } from './routes/dashboard';
import { ideasRouter } from './routes/ideas';
import { notesRouter } from './routes/notes';
import { pagesRouter } from './routes/pages';
import { prefsRouter } from './routes/prefs';
import { profileRouter } from './routes/profile';
import { remindersRouter } from './routes/reminders';
import { routinesRouter } from './routes/routines';
import { securityRouter } from './routes/security';
import { settingsRouter } from './routes/settings';
import { tablesRouter } from './routes/tables';
import { weeksRouter } from './routes/weeks';
import { serveStatic } from './static';
import { HttpError } from './util/http';

export function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '50mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  app.use('/api/auth', authRouter());
  app.use('/api/profile', profileRouter());
  app.use('/api/routines', routinesRouter());
  app.use('/api/weeks', weeksRouter());
  app.use('/api/backlog', backlogRouter());
  app.use('/api/ideas', ideasRouter());
  app.use('/api/notes', notesRouter());
  app.use('/api/pages', pagesRouter());
  app.use('/api/reminders', remindersRouter());
  app.use('/api/burnout', burnoutRouter());
  app.use('/api/fun', funRouter());
  app.use('/api/calendar', calendarRouter());
  app.use('/api/costs', costsRouter());
  app.use('/api/habits', habitsRouter());
  app.use('/api/goals', goalsRouter());
  app.use('/api/prefs', prefsRouter());
  app.use('/api/tables', tablesRouter());
  app.use('/api/dashboard', dashboardRouter());
  app.use('/api/security', securityRouter());
  app.use('/api/settings', settingsRouter());

  // Unknown API route → JSON 404 (never fall through to the SPA).
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Production static hosting of the Angular app + SPA fallback.
  serveStatic(app);

  // Central error handler.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, details: err.details });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: err.flatten() });
    }
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
