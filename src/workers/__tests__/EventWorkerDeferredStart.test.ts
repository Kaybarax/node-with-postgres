import { initializeApplication, shutdownApplication } from '../../app';
import { config } from '../../config';
import { db } from '../../database/connection';

jest.mock('../../database/connection', () => ({
  db: {
    initialize: jest.fn().mockResolvedValue(undefined),
    query: jest.fn(),
    // Minimal transaction mock used by EventQueueRepository / worker loop
    transaction: jest.fn().mockImplementation(async (cb: any) => {
      const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
      return cb(client);
    }),
    close: jest.fn().mockResolvedValue(undefined),
  },
}));

// Speed up tests
jest.setTimeout(5000);

describe('Event worker deferred start', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('defers start until schema_migrations exists', async () => {
    const queries: string[] = [];
    (db.query as jest.Mock).mockImplementation(async (sql: string) => {
      queries.push(sql);
      if (sql.includes('SELECT 1 FROM schema_migrations')) {
        if (queries.filter(q => q.includes('schema_migrations')).length < 3) {
          throw new Error('relation "schema_migrations" does not exist');
        }
      }
      return { rows: [{ health_check: 1 }] };
    });

    const ctx = await initializeApplication(config);

    // Poll until we reach at least 3 attempts (initial + 2 retries) or timeout
    const start = Date.now();
    let attempts = 0;
    while (Date.now() - start < 7000) {
      // safety timeout 7s
      attempts = queries.filter(q => q.includes('schema_migrations')).length;
      if (attempts >= 3) break;
      await new Promise(r => setTimeout(r, 250));
    }

    expect(attempts).toBeGreaterThanOrEqual(3);
    expect(ctx.eventWorker.isWorkerRunning()).toBe(true);

    await shutdownApplication(ctx);
  });
});
