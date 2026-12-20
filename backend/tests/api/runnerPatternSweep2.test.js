const request = require('supertest');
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

const waitForSchema = async () => {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const row = await dbGet(
      `SELECT COUNT(*) AS count FROM sqlite_master
       WHERE type = 'table' AND name IN ('users', 'user_settings', 'comments', 'notifications')`
    );
    if (row.count === 4) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for runner pattern sweep schema');
};

const createAuthHeader = (payload) => ({
  Authorization: `Bearer ${generateToken(payload)}`
});

describe('runner pattern sweep 2 regressions', () => {
  const suffix = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const settingsUserId = '88888888-8888-4888-8888-888888888888';
  const settingsAuth = () => createAuthHeader({ id: settingsUserId, role: 'admin' });
  const settingsRoute = (path = '') => `/api/settings/user/${settingsUserId}${path}`;

  beforeAll(async () => {
    await waitForSchema();
    const { defaultSettings } = require('../../src/controllers/settingsController');
    await dbRun(
      'INSERT OR REPLACE INTO user_settings (user_id, settings, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
      [settingsUserId, JSON.stringify(defaultSettings)]
    );
  }, 15000);

  describe('settings validation symmetry', () => {
    it('rejects an invalid generic moderation value instead of storing an unimportable shape', async () => {
      const res = await request(app)
        .put(settingsRoute())
        .send({ moderation: { commentMaxLength: null } })
        .set(settingsAuth());

      expect(res.status).toBe(400);

      const row = await dbGet('SELECT settings FROM user_settings WHERE user_id = ?', [settingsUserId]);
      expect(JSON.parse(row.settings).moderation).toBeUndefined();
    });

    it('accepts autoDeleteTime=0 because the route contract defines 0 as disabling automatic deletion', async () => {
      const res = await request(app)
        .put(settingsRoute('/auto-delete-time'))
        .send({ hours: 0 })
        .set(settingsAuth());

      expect(res.status).toBe(200);
      expect(res.body.data.autoDelete).toMatchObject({ enabled: false, hours: 0 });
    });

    it('rejects an out-of-range nested slow-mode interval at the HTTP boundary', async () => {
      const res = await request(app)
        .put(settingsRoute('/slow-mode'))
        .send({
          enabled: true,
          platformSpecific: {
            youtube: { enabled: true, intervalSeconds: 301 }
          }
        })
        .set(settingsAuth());

      expect(res.status).toBe(400);
    });

    it('rejects an API key expiration that cannot be represented as a valid Date', async () => {
      const res = await request(app)
        .put(settingsRoute('/api-keys'))
        .send({
          action: 'create',
          keyName: `unrepresentable-${suffix}`,
          permissions: ['read'],
          expiresIn: Number.MAX_SAFE_INTEGER
        })
        .set(settingsAuth());

      expect(res.status).toBe(400);
    });
  });

  describe('notification numeric inputs', () => {
    const notificationUserId = `pattern-notification-user-${suffix}`;
    const notificationAuth = () => createAuthHeader({ id: notificationUserId, role: 'user' });

    beforeAll(async () => {
      for (let index = 0; index < 3; index += 1) {
        await dbRun(
          `INSERT INTO notifications (user_id, title, message, type, level, read, created_at)
           VALUES (?, ?, ?, 'system', 'info', 0, datetime('now'))`,
          [notificationUserId, `pattern-${index}`, `pattern-message-${index}`]
        );
      }
      await dbRun(
        'INSERT INTO users (id, platform, username, status) VALUES (?, ?, ?, ?)',
        [notificationUserId, 'youtube', notificationUserId, 'active']
      );
    });

    it('normalizes dangerous pagination under the unified bounded contract', async () => {
      const res = await request(app)
        .get('/api/notifications?limit=-5&offset=-3')
        .set(notificationAuth());

      expect(res.status).toBe(200);
      expect(res.body.limit).toBe(1);
      expect(res.body.offset).toBe(0);
      expect(res.body.notifications).toHaveLength(1);
    });

    it('keeps an explicit zero sound volume instead of turning it into the default', async () => {
      const update = await request(app)
        .put(`/api/notifications/users/${notificationUserId}/settings`)
        .send({ soundVolume: 0 })
        .set(notificationAuth());
      expect(update.status).toBe(200);

      const res = await request(app)
        .get(`/api/notifications/users/${notificationUserId}/settings`)
        .set(notificationAuth());

      expect(res.status).toBe(200);
      expect(res.body.data.soundVolume).toBe(0);
    });
  });

  describe('ingested YouTube comment listing', () => {
    const youtubeAuth = () => createAuthHeader({ id: `pattern-youtube-${suffix}`, role: 'moderator' });

    beforeAll(async () => {
      for (let index = 0; index < 2; index += 1) {
        await dbRun(
          'INSERT INTO comments (id, platform, user, content, timestamp, status) VALUES (?, ?, ?, ?, ?, ?)',
          [
            `pattern-youtube-comment-${suffix}-${index}`,
            'youtube',
            `pattern-youtube-user-${suffix}`,
            `pattern youtube ${index}`,
            new Date(Date.now() + index).toISOString(),
            'visible'
          ]
        );
      }
    });

    it('does not let a negative limit become an unbounded SQLite query', async () => {
      const res = await request(app)
        .get('/api/youtube/channels/pattern-channel/comments?limit=-5')
        .set(youtubeAuth());

      expect(res.status).toBe(200);
      expect(res.body.comments).toHaveLength(1);
    });
  });
});
