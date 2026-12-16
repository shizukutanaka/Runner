const request = require('supertest');
const { randomUUID } = require('crypto');
const app = require('../../src/app');
const db = require('../../src/db');
const { generateToken } = require('../../src/middleware/auth');

const dbRun = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function callback(err) {
    if (err) reject(err);
    else resolve(this);
  });
});

const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => {
    if (err) reject(err);
    else resolve(row);
  });
});

const dbAll = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => {
    if (err) reject(err);
    else resolve(rows);
  });
});

const waitForSchema = async () => {
  const deadline = Date.now() + 55000;
  while (Date.now() < deadline) {
    const row = await dbGet(
      `SELECT COUNT(*) AS count FROM sqlite_master
       WHERE type = 'table' AND name IN (
         'users', 'user_timeouts', 'user_timeout_history', 'comment_visibility_history',
         'comments', 'audit_logs'
       )`
    );
    if (row.count !== 6) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      continue;
    }
    const commentColumns = await dbAll('PRAGMA table_info(comments)');
    if (commentColumns.some((column) => column.name === 'moderation_score')) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Timed out waiting for runner parseInt test schema');
};

describe('runner pagination numeric guards', () => {
  const moderatorToken = generateToken({ id: 'parseint-guard-moderator', role: 'moderator' });
  const adminToken = generateToken({ id: 'parseint-guard-admin', role: 'admin' });
  const userId = `parseint-user-${process.pid}`;
  const platform = `parseint-platform-${process.pid}`;
  const commentId = randomUUID();

  const auth = (req) => req.set('Authorization', `Bearer ${moderatorToken}`);
  const adminAuth = (req) => req.set('Authorization', `Bearer ${adminToken}`);

  beforeAll(async () => {
    await waitForSchema();
    await dbRun(
      'INSERT INTO users (id, platform, username, status) VALUES (?, ?, ?, ?)',
      [userId, 'youtube', `parseint_user_${process.pid}`, 'active']
    );
    for (let index = 0; index < 2; index += 1) {
      await dbRun(
        'INSERT INTO users (id, platform, username, status) VALUES (?, ?, ?, ?)',
        [`${userId}-list-${index}`, 'youtube', `parseint_user_${process.pid}_list_${index}`, 'active']
      );
    }

    for (let index = 0; index < 3; index += 1) {
      const createdAt = `2026-01-0${index + 1}T00:00:00.000Z`;
      const timeoutUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await dbRun(
        `INSERT INTO user_timeout_history
         (user_id, moderator_id, platform, reason, timeout_duration, timeout_until, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, 'parseint-guard-moderator', 'youtube', `history-${index}`, 300, timeoutUntil, 'active', createdAt]
      );
      await dbRun(
        `INSERT INTO user_timeouts
         (user_id, moderator_id, platform, reason, timeout_duration, timeout_until, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, 'parseint-guard-moderator', platform, `active-${index}`, 300, timeoutUntil, 'active', createdAt]
      );
      await dbRun(
        `INSERT INTO comment_visibility_history
         (comment_id, moderator_id, action, old_visibility, new_visibility, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [commentId, 'parseint-guard-moderator', 'set', 'public', 'moderators', `comment-${index}`, createdAt]
      );
      await dbRun(
        `INSERT INTO comments (id, platform, user, content, timestamp, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          `parseint-activity-comment-${process.pid}-${index}`,
          'youtube', userId, `activity-${index}`, createdAt, 'visible'
        ]
      );
    }
  }, 60000);

  describe('GET /api/users/:id/timeout-history', () => {
    it('keeps valid limit/offset unchanged', async () => {
      const res = await auth(request(app).get(`/api/users/${userId}/timeout-history?limit=2&offset=1`));

      expect(res.status).toBe(200);
      expect(res.body.data.history).toHaveLength(2);
      expect(res.body.data.pagination).toEqual({ limit: 2, offset: 1 });
    });

    it.each([
      ['negative values', 'limit=-5&offset=-3', 1, 0, 1],
      ['NaN-producing strings', 'limit=abc&offset=xyz', 20, 0, 3],
      ['an oversized limit', 'limit=999999&offset=0', 200, 0, 3],
      ['decimal values', 'limit=2.9&offset=1.9', 2, 1, 2],
      ['non-finite exponent notation', 'limit=1e999&offset=1e999', 20, 0, 3],
      [
        'a finite offset beyond SQLite integer range',
        'limit=100000000000000000000&offset=100000000000000000000',
        200,
        1e20,
        0
      ]
    ])('normalizes %s under the unified pagination contract', async (
      label,
      query,
      expectedLimit,
      expectedOffset,
      expectedRows
    ) => {
      const res = await auth(request(app).get(`/api/users/${userId}/timeout-history?${query}`));

      expect(res.status).toBe(200);
      expect(res.body.data.history).toHaveLength(expectedRows);
      expect(res.body.data.pagination).toEqual({ limit: expectedLimit, offset: expectedOffset });
    });
  });

  describe('GET /api/users/timeouts/active', () => {
    it('keeps valid limit/offset unchanged', async () => {
      const res = await auth(request(app).get(`/api/users/timeouts/active?platform=${platform}&limit=2&offset=1`));

      expect(res.status).toBe(200);
      expect(res.body.data.timeouts).toHaveLength(2);
      expect(res.body.data.pagination).toEqual({ limit: 2, offset: 1 });
    });

    it.each([
      ['negative values', 'limit=-5&offset=-3', 1, 0, 1],
      ['NaN-producing strings', 'limit=abc&offset=xyz', 50, 0, 3],
      ['an oversized limit', 'limit=999999&offset=0', 200, 0, 3],
      ['decimal values', 'limit=2.9&offset=1.9', 2, 1, 2],
      ['non-finite exponent notation', 'limit=1e999&offset=1e999', 50, 0, 3],
      [
        'a finite offset beyond SQLite integer range',
        'limit=100000000000000000000&offset=100000000000000000000',
        200,
        1e20,
        0
      ]
    ])('normalizes %s under the unified pagination contract', async (
      label,
      query,
      expectedLimit,
      expectedOffset,
      expectedRows
    ) => {
      const res = await auth(request(app).get(`/api/users/timeouts/active?platform=${platform}&${query}`));

      expect(res.status).toBe(200);
      expect(res.body.data.timeouts).toHaveLength(expectedRows);
      expect(res.body.data.pagination).toEqual({ limit: expectedLimit, offset: expectedOffset });
    });
  });

  describe('GET /api/users/:id/channel-activity', () => {
    it('keeps valid limit/offset unchanged', async () => {
      const res = await auth(request(app).get(`/api/users/${userId}/channel-activity?limit=2&offset=1`));

      expect(res.status).toBe(200);
      expect(res.body.data.recentComments).toHaveLength(2);
      expect(res.body.data.pagination).toEqual({ limit: 2, offset: 1, hasMore: true });
    });

    it.each([
      ['negative values', 'limit=-5&offset=-3', 1, 0, 1, true],
      ['NaN-producing strings', 'limit=abc&offset=xyz', 50, 0, 3, false],
      ['an oversized limit', 'limit=999999&offset=0', 200, 0, 3, false],
      ['decimal values', 'limit=2.9&offset=1.9', 2, 1, 2, true],
      ['non-finite exponent notation', 'limit=1e999&offset=1e999', 50, 0, 3, false],
      [
        'a finite offset beyond SQLite integer range',
        'limit=100000000000000000000&offset=100000000000000000000',
        200,
        1e20,
        0,
        false
      ]
    ])('normalizes %s under the unified pagination contract', async (
      label,
      query,
      expectedLimit,
      expectedOffset,
      expectedRows,
      expectedHasMore
    ) => {
      const res = await auth(request(app).get(`/api/users/${userId}/channel-activity?${query}`));

      expect(res.status).toBe(200);
      expect(res.body.data.recentComments).toHaveLength(expectedRows);
      expect(res.body.data.pagination).toEqual({
        limit: expectedLimit,
        offset: expectedOffset,
        hasMore: expectedHasMore
      });
    });
  });

  describe('GET /api/users', () => {
    const userListQuery = `search=parseint_user_${process.pid}`;

    it('keeps valid limit/offset unchanged', async () => {
      const res = await auth(request(app).get(`/api/users?${userListQuery}&limit=2&offset=1`));

      expect(res.status).toBe(200);
      expect(res.body.data.users).toHaveLength(2);
      expect(res.body.data.pagination).toEqual({ limit: 2, offset: 1, hasMore: false });
    });

    it.each([
      ['negative values', 'limit=-5&offset=-3', 1, 0, 1],
      ['NaN-producing strings', 'limit=abc&offset=xyz', 50, 0, 3],
      ['an oversized limit', 'limit=999999&offset=0', 200, 0, 3],
      ['a zero limit', 'limit=0&offset=0', 1, 0, 1],
      ['decimal values', 'limit=2.9&offset=1.9', 2, 1, 2],
      ['non-finite exponent notation', 'limit=1e999&offset=1e999', 50, 0, 3],
      [
        'a finite offset beyond SQLite integer range',
        'limit=100000000000000000000&offset=100000000000000000000',
        200,
        1e20,
        0
      ]
    ])('normalizes %s under the unified pagination contract', async (
      label,
      query,
      expectedLimit,
      expectedOffset,
      expectedRows
    ) => {
      const res = await auth(request(app).get(`/api/users?${userListQuery}&${query}`));

      expect(res.status).toBe(200);
      expect(res.body.data.users).toHaveLength(expectedRows);
      expect(res.body.data.pagination.limit).toBe(expectedLimit);
      expect(res.body.data.pagination.offset).toBe(expectedOffset);
    });
  });

  describe('PUT /api/users/:id duration validation', () => {
    it.each([
      ['zero', 0],
      ['a fractional duration', 1.5],
      ['an unsafe integer', 9007199254740992],
      ['a safe integer beyond the valid Date range', Number.MAX_SAFE_INTEGER]
    ])('rejects %s with 400 instead of reaching Date arithmetic', async (label, duration) => {
      const res = await adminAuth(
        request(app).put(`/api/users/${userId}`).send({ action: 'mute', duration, reason: 'numeric probe' })
      );

      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/comments', () => {
    it('keeps valid limit/offset unchanged through the existing Joi validation', async () => {
      const res = await auth(request(app).get(`/api/comments?search=${userId}&limit=2&offset=1`));

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.pagination).toEqual({ total: 3, limit: 2, offset: 1 });
    });

    it.each([
      ['negative values', 'limit=-5&offset=-3'],
      ['NaN-producing strings', 'limit=abc&offset=xyz'],
      ['an oversized limit', 'limit=999999&offset=0'],
      ['a zero limit', 'limit=0&offset=0']
    ])('rejects %s with 400 before reaching the controller query', async (label, query) => {
      const res = await auth(request(app).get(`/api/comments?search=${userId}&${query}`));

      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/comments/:id/visibility/history', () => {
    it('keeps valid limit/offset unchanged through the existing Joi validation', async () => {
      const res = await auth(request(app).get(`/api/comments/${commentId}/visibility/history?limit=2&offset=1`));

      expect(res.status).toBe(200);
      expect(res.body.data.history).toHaveLength(2);
      expect(res.body.data.pagination).toEqual({ limit: 2, offset: 1, total: 2 });
    });

    it.each([
      ['negative values', 'limit=-5&offset=-3'],
      ['NaN-producing strings', 'limit=abc&offset=xyz'],
      ['an oversized limit', 'limit=999999&offset=0']
    ])('rejects %s with 400 before reaching the controller query', async (label, query) => {
      const res = await auth(request(app).get(`/api/comments/${commentId}/visibility/history?${query}`));

      expect(res.status).toBe(400);
    });
  });
});
