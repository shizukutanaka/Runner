jest.mock('../../src/db', () => ({
  all: jest.fn(),
  get: jest.fn(),
  run: jest.fn()
}));
jest.mock('../../src/services/moderationService', () => ({}));
jest.mock('../../src/services/commentService', () => ({}));
jest.mock('../../src/services/silentDepartureDetector', () => ({}));
jest.mock('../../src/services/raidDetector', () => ({}));

const db = require('../../src/db');
const comments = require('../../src/controllers/commentsController');

const invokeGetCommentVisibilityHistory = (query = {}) => new Promise((resolve) => {
  const res = {
    json(body) {
      resolve({ response: body, error: null });
      return this;
    },
    status() {
      return this;
    }
  };
  const next = (error) => resolve({ response: null, error });
  comments.getCommentVisibilityHistory({
    params: { id: 'comment-1' },
    query,
    app: { get: () => null }
  }, res, next);
});

describe('commentsController getCommentVisibilityHistory pagination guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.all.mockImplementation((sql, params, callback) => callback(null, []));
  });

  it.each([
    [{ limit: '-5', offset: '-3' }, 1, 0],
    [{ limit: 'abc', offset: 'xyz' }, 50, 0],
    [{ limit: '999999999' }, 200, 0]
  ])('危険な limit/offset %o を安全値 limit=%i offset=%i にする', async (query, expectedLimit, expectedOffset) => {
    const { response, error } = await invokeGetCommentVisibilityHistory(query);

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(db.all).toHaveBeenCalledTimes(1);
    expect(db.all.mock.calls[0][1]).toEqual(['comment-1', expectedLimit, expectedOffset]);
    expect(response.data.pagination.limit).toBe(expectedLimit);
    expect(response.data.pagination.offset).toBe(expectedOffset);
  });

  it('有効な limit/offset の意味を変えない', async () => {
    const { response, error } = await invokeGetCommentVisibilityHistory({ limit: '25', offset: '7' });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(db.all.mock.calls[0][1]).toEqual(['comment-1', 25, 7]);
    expect(response.data.pagination.limit).toBe(25);
    expect(response.data.pagination.offset).toBe(7);
  });

  it('limit/offset 未指定では従来どおり既定値 50/0 を使う', async () => {
    const { response, error } = await invokeGetCommentVisibilityHistory();

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(db.all.mock.calls[0][1]).toEqual(['comment-1', 50, 0]);
    expect(response.data.pagination.limit).toBe(50);
    expect(response.data.pagination.offset).toBe(0);
  });
});
