const fs = require('fs').promises;
const path = require('path');

jest.mock('../../src/db', () => ({}));
jest.mock('systeminformation', () => ({}));
jest.mock('../../src/middleware/monitoring', () => ({
  metricsCollector: {
    getMetrics: () => ({ rateLimits: { total: 0, lastTriggeredAt: null, byLimiter: {} } })
  }
}));

const monitoring = require('../../src/controllers/monitoringController');

const logDir = path.resolve(__dirname, '..', '..', 'logs');
const fixturePath = path.join(logDir, 'application-2099-01-01.log');

const validInfo = {
  timestamp: '2099-01-01T00:00:01.000Z',
  level: 'info',
  message: 'valid info',
  service: 'monitoring-logs-test'
};
const validError = {
  timestamp: '2099-01-01T00:00:02.000Z',
  level: 'error',
  message: 'valid error',
  service: 'monitoring-logs-test'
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

describe('monitoringController getLogs log-line shape guard', () => {
  afterAll(async () => {
    await fs.rm(fixturePath, { force: true });
  });

  it('null JSON 行があっても 200 で正常エントリだけ返す', async () => {
    await writeFixture([JSON.stringify(validInfo), 'null', JSON.stringify(validError)]);

    const { response, error } = await invokeGetLogs();

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs).toHaveLength(2);
    expect(response.data.logs.map((log) => log.message).sort()).toEqual([
      'valid error',
      'valid info'
    ]);
    expect(response.data.stats).toEqual({ total: 2, errors: 1, warnings: 0, infos: 1, debugs: 0 });
  });

  it('数値・文字列・配列・true の JSON 行は stats にも logs にも数えない', async () => {
    await writeFixture([
      '1',
      JSON.stringify('string entry'),
      JSON.stringify([1, 2, 3]),
      'true',
      JSON.stringify(validInfo)
    ]);

    const { response, error } = await invokeGetLogs();

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs).toHaveLength(1);
    expect(response.data.logs[0]).toEqual({
      timestamp: validInfo.timestamp,
      level: 'info',
      message: validInfo.message,
      source: validInfo.service
    });
    expect(response.data.stats).toEqual({ total: 1, errors: 0, warnings: 0, infos: 1, debugs: 0 });
  });

  it('非JSON行は従来どおり skip し info/error の stats を維持する', async () => {
    await writeFixture([
      JSON.stringify(validInfo),
      'this is not json',
      JSON.stringify(validError)
    ]);

    const { response, error } = await invokeGetLogs();

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs).toHaveLength(2);
    expect(response.data.stats).toEqual({ total: 2, errors: 1, warnings: 0, infos: 1, debugs: 0 });
  });

  it('負値の limit は下限1へクランプされ、正常エントリと stats が返る', async () => {
    await writeFixture([JSON.stringify(validInfo), JSON.stringify(validError)]);

    const { response, error } = await invokeGetLogs({ limit: '-5' });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs).toHaveLength(1);
    expect(response.data.stats).toEqual({ total: 2, errors: 1, warnings: 0, infos: 1, debugs: 0 });
    expect(response.data.pagination.limit).toBeGreaterThanOrEqual(1);
  });

  it('limit=0 も下限1へクランプされる', async () => {
    await writeFixture([JSON.stringify(validInfo), JSON.stringify(validError)]);

    const { response, error } = await invokeGetLogs({ limit: '0' });

    expect(error).toBeNull();
    expect(response.status).toBe(200);
    expect(response.data.logs).toHaveLength(1);
    expect(response.data.stats.total).toBe(2);
    expect(response.data.pagination.limit).toBe(1);
  });
});
