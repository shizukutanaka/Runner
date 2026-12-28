const fs = require('fs').promises;
const path = require('path');

jest.mock('../../src/db', () => ({
  all: jest.fn(),
  get: jest.fn()
}));
jest.mock('systeminformation', () => ({}));
jest.mock('../../src/middleware/monitoring', () => ({
  metricsCollector: {
    getMetrics: () => ({ rateLimits: { total: 0, lastTriggeredAt: null, byLimiter: {} } })
  }
}));

const db = require('../../src/db');
const monitoring = require('../../src/controllers/monitoringController');

const logDir = path.resolve(__dirname, '..', '..', 'logs');
const fixturePath = path.join(logDir, 'application-2099-02-02.log');

const validInfo = {
  timestamp: '2099-02-02T00:00:01.000Z',
  level: 'info',
  message: 'guard valid info',
  service: 'monitoring-query-guards-test'
};
const validError = {
  timestamp: '2099-02-02T00:00:02.000Z',
  level: 'error',
  message: 'guard valid error',
  service: 'monitoring-query-guards-test'
};
const invalidTimestamp = {
  timestamp: 'not-a-timestamp',
  level: 'info',
  message: 'guard invalid timestamp',
  service: 'monitoring-query-guards-test'
};

const writeFixture = async (lines) => {
  await fs.mkdir(logDir, { recursive: true });
  await fs.writeFile(fixturePath, `${lines.join('\n')}\n`, 'utf8');
};

const invokeGetLogs = (query = {}) => new Promise((resolve) => {
  const res = {
    json(body) {
      resolve({ response: body, error: null });
      return this;
    }
  };
  const next = (error) => resolve({ response: null, error });
  monitoring.getLogs({ query }, res, next);
});

const invokeGetAlerts = (query = {}) => new Promise((resolve) => {
  const res = {
    json(body) {
      resolve({ response: body, error: null });
      return this;
    }
  };
  const next = (error) => resolve({ response: null, error });
  monitoring.getAlerts({ query }, res, next);
});

describe('monitoringController query interpretation guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.all.mockImplementation((query, params, callback) => callback(null, []));
    db.get.mockImplementation((query, callback) => callback(null, {
      total: 0,
      active: 0,
      acknowledged: 0,
      resolved: 0,
      critical: 0,
      warnings: 0,
      infos: 0
    }));
  });

  afterAll(async () => {
    await fs.rm(fixturePath, { force: true });
  });

  it('getLogs は解釈できない startDate を無言で素通りさせず 400 で拒否する', async () => {
    await writeFixture([JSON.stringify(validInfo)]);

    const { response, error } = await invokeGetLogs({ startDate: 'not-a-date' });

    expect(response).toBeNull();
    expect(error).toMatchObject({ status: 400 });
    expect(error.message).toContain('startDate');
  });

  it('getLogs は解釈できない endDate を無言で素通りさせず 400 で拒否する', async () => {
    await writeFixture([JSON.stringify(validInfo)]);

    const { response, error } = await invokeGetLogs({ endDate: 'not-a-date' });

    expect(response).toBeNull();
    expect(error).toMatchObject({ status: 400 });
    expect(error.message).toContain('endDate');
  });

  it('getLogs は有効な startDate で従来どおりログを絞り込む', async () => {
    await writeFixture([JSON.stringify(validInfo), JSON.stringify(validError)]);

    const { response, error } = await invokeGetLogs({ startDate: '2099-02-02T00:00:02.000Z' });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs).toHaveLength(1);
    expect(response.data.logs[0].message).toBe('guard valid error');
    expect(response.data.stats.total).toBe(1);
  });

  it('getLogs は日付フィルタ有効時に timestamp が NaN のエントリを時刻なしとして除外する', async () => {
    await writeFixture([
      JSON.stringify(validInfo),
      JSON.stringify(invalidTimestamp),
      JSON.stringify(validError)
    ]);

    const { response, error } = await invokeGetLogs({
      startDate: '2099-02-02T00:00:00.000Z',
      endDate: '2099-02-02T23:59:59.999Z'
    });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs.map((log) => log.message).sort()).toEqual([
      'guard valid error',
      'guard valid info'
    ]);
    expect(response.data.stats.total).toBe(2);
  });

  it.each([
    [{ limit: '-5', offset: '-3' }, 1, 0],
    [{ limit: 'abc' }, 50, 0],
    [{ limit: '999999' }, 200, 0],
    [{ limit: '0' }, 1, 0],
    [{ limit: '1e999' }, 50, 0],
    [{ limit: '2abc' }, 50, 0],
    [{ offset: '1e999' }, 50, 0],
    [{ offset: '2abc' }, 50, 0]
  ])('getAlerts は危険な limit/offset %o を安全値 limit=%i offset=%i にする', async (query, expectedLimit, expectedOffset) => {
    const { response, error } = await invokeGetAlerts(query);

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(db.all).toHaveBeenCalledTimes(1);
    const params = db.all.mock.calls[0][1];
    expect(params.slice(-2)).toEqual([expectedLimit, expectedOffset]);
    expect(response.data.pagination.limit).toBe(expectedLimit);
    expect(response.data.pagination.offset).toBe(expectedOffset);
  });

  it('getAlerts は有効な limit/offset の意味を変えない', async () => {
    const { response, error } = await invokeGetAlerts({ limit: '25', offset: '7' });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    const params = db.all.mock.calls[0][1];
    expect(params.slice(-2)).toEqual([25, 7]);
    expect(response.data.pagination.limit).toBe(25);
    expect(response.data.pagination.offset).toBe(7);
  });

  it('getLogs は指数表記の溢れと prefix 文字列を parseInt の途中結果にせず既定値へ倒す', async () => {
    await writeFixture([JSON.stringify(validInfo), JSON.stringify(validError)]);

    for (const [query, expectedLimit, expectedOffset] of [
      [{ limit: '0' }, 1, 0],
      [{ limit: '1e999' }, 100, 0],
      [{ limit: '2abc' }, 100, 0],
      [{ offset: '1e999' }, 100, 0],
      [{ offset: '2abc' }, 100, 0]
    ]) {
      const { response, error } = await invokeGetLogs(query);

      expect(error).toBeNull();
      expect(response.status).toBe(200);
      expect(response.data.pagination.limit).toBe(expectedLimit);
      expect(response.data.pagination.offset).toBe(expectedOffset);
    }
  });

  it('getAlerts は SQLite へ渡す巨大 finite offset を安全整数に制限し、応答の offset は保持する', async () => {
    const hugeOffset = '100000000000000000000';
    const { response, error } = await invokeGetAlerts({ limit: '2', offset: hugeOffset });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    const params = db.all.mock.calls[0][1];
    expect(params.slice(-2)).toEqual([2, Number.MAX_SAFE_INTEGER]);
    expect(response.data.pagination.limit).toBe(2);
    expect(response.data.pagination.offset).toBe(1e20);
  });
});
