// Runner ページネーション残存欠陥の回帰テスト。
// SQLite では LIMIT -1 が無制限になるため、コントローラ側で下限へ正規化する。
const db = require('../../src/db');
const commentsController = require('../../src/controllers/commentsController');
const settingsController = require('../../src/controllers/settingsController');

const dbRun = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function callback(err) {
    if (err) reject(err); else resolve({ lastID: this.lastID, changes: this.changes });
  });
});

const invokeController = (handler, req) => new Promise((resolve) => {
  const res = {
    _statusCode: 200,
    status(code) {
      this._statusCode = code;
      return this;
    },
    json(body) {
      resolve({ httpStatus: this._statusCode, body, error: null });
      return this;
    }
  };
  const next = (error) => resolve({ httpStatus: error?.status || 500, body: null, error });
  Promise.resolve(handler(req, res, next)).catch((error) => next({ status: 500, message: error.message }));
});

describe('pagination residual normalization with real test DB', () => {
  const suffix = `${Date.now()}_${process.env.JEST_WORKER_ID || '1'}`;
  const platform = `patrol_pagination_${suffix}`;
  const commentId = `patrol_comment_${suffix}`;

  beforeAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));

    for (let index = 1; index <= 5; index += 1) {
      await dbRun(
        'INSERT INTO comments (id, platform, user, content, timestamp, status) VALUES (?, ?, ?, ?, ?, ?)',
        [`${platform}_${index}`, platform, 'patrol-user', `comment ${index}`, `2026-01-01 00:00:0${index}`, 'visible']
      );
    }

    await dbRun(
      'INSERT INTO comments (id, platform, user, content, timestamp, status) VALUES (?, ?, ?, ?, ?, ?)',
      [commentId, 'youtube', 'patrol-editor', 'before edit', '2026-01-01 00:01:00', 'visible']
    );
    for (let index = 1; index <= 4; index += 1) {
      await dbRun(
        'INSERT INTO comment_edit_history (comment_id, previous_content, edited_at, editor_id) VALUES (?, ?, ?, ?)',
        [commentId, `previous ${index}`, `2026-01-01 00:02:0${index}`, 'patrol-moderator']
      );
    }
  });

  it('getComments は limit=-1 を全件返却にせず下限へ正規化する', async () => {
    const result = await invokeController(commentsController.getComments, {
      query: { platform, limit: '-1', offset: '0' },
      params: {},
      app: { get: () => null }
    });

    expect(result.error).toBeNull();
    expect(result.body.status).toBe(200);
    expect(result.body.data.pagination.total).toBe(5);
    expect(result.body.data.pagination.limit).toBe(1);
    expect(result.body.data.items).toHaveLength(1);
  });

  it('getComments は有効な limit=2 の意味を変えない', async () => {
    const result = await invokeController(commentsController.getComments, {
      query: { platform, limit: '2', offset: '0' },
      params: {},
      app: { get: () => null }
    });

    expect(result.error).toBeNull();
    expect(result.body.status).toBe(200);
    expect(result.body.data.pagination.limit).toBe(2);
    expect(result.body.data.items).toHaveLength(2);
  });

  it('getCommentEditHistory は limit=-1 を全件返却にせず下限へ正規化する', async () => {
    const result = await invokeController(settingsController.getCommentEditHistory, {
      params: { commentId },
      query: { limit: '-1', offset: '0' }
    });

    expect(result.error).toBeNull();
    expect(result.body.status).toBe(200);
    expect(result.body.data).toHaveLength(1);
  });

  it('getCommentEditHistory は limit=abc を500にせず既定値として返す', async () => {
    const result = await invokeController(settingsController.getCommentEditHistory, {
      params: { commentId },
      query: { limit: 'abc', offset: '0' }
    });

    expect(result.error).toBeNull();
    expect(result.body.status).toBe(200);
    expect(result.body.data).toHaveLength(4);
  });

  it('getCommentEditHistory は有効な limit=2 の意味を変えない', async () => {
    const result = await invokeController(settingsController.getCommentEditHistory, {
      params: { commentId },
      query: { limit: '2', offset: '0' }
    });

    expect(result.error).toBeNull();
    expect(result.body.status).toBe(200);
    expect(result.body.data).toHaveLength(2);
  });
});
