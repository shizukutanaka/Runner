// 設定API自動テスト（正常系・異常系）
const request = require('supertest');
const app = require('../../src/app');
const { generateToken } = require('../../src/middleware/auth');

const createAuthHeader = (payload) => ({
  Authorization: `Bearer ${generateToken(payload)}`
});

const adminAuth = () => createAuthHeader({ id: 'admin-tester', role: 'admin' });
const userAuth = () => createAuthHeader({ id: 'user-tester', role: 'user' });
const baseUrl = '/api/settings';
// 正常系で使用するユーザーIDはUUID形式（プロジェクト設計: ユーザーID = uuidv4）
const testUserId = '11111111-1111-4111-8111-111111111111';
const userRoute = (suffix = '') => `${baseUrl}/user/${testUserId}${suffix}`;

describe('Settings API', () => {
  beforeAll(async () => {
    // データベース初期化完了を待つ（他のテストファイルと同じ規約）
    await new Promise((resolve) => setTimeout(resolve, 1000));
    // 正常系ユーザーの設定レコードを作成（アプリでは登録時に作られる）
    const db = require('../../src/db');
    const defaultSettings = require('../../src/controllers/settingsController').defaultSettings;
    await new Promise((resolve) => {
      db.run(
        'INSERT OR REPLACE INTO user_settings (user_id, settings, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        [testUserId, JSON.stringify(defaultSettings)],
        () => resolve()
      );
    });
  });

  describe('GET /api/settings/user/:userId', () => {
    it('正常系: ユーザー設定取得', async () => {
      const res = await request(app)
        .get(userRoute())
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data).toBeDefined();
      expect(typeof res.body.data).toBe('object');
    });

    describe('PUT /api/settings/user/:userId/auto-translation', () => {
      it('正常系: 最小入力で自動翻訳設定更新', async () => {
        const res = await request(app)
          .put(userRoute('/auto-translation'))
          .send({ enabled: true })
          .set(adminAuth())
          .expect(200);

        expect(res.body.status).toBe(200);
        expect(res.body.data.autoTranslation.enabled).toBe(true);
        expect(res.body.data.autoTranslation.provider).toBe('google');
        expect(res.body.data.autoTranslation.usageLimitPerHour).toBe(120);
      });

      it('正常系: 追加パラメータ反映', async () => {
        const payload = {
          enabled: true,
          targetLanguage: 'en',
          sourceLanguage: 'ja',
          provider: 'azure',
          usageLimitPerHour: 60,
          fallbackLanguages: ['ja', 'ko'],
          notifyOnFailure: true
        };

        const res = await request(app)
          .put(userRoute('/auto-translation'))
          .send(payload)
          .set(adminAuth())
          .expect(200);

        expect(res.body.status).toBe(200);
        expect(res.body.data.autoTranslation).toMatchObject({
          enabled: true,
          targetLanguage: 'en',
          sourceLanguage: 'ja',
          provider: 'azure',
          usageLimitPerHour: 60,
          fallbackLanguages: ['ja', 'ko'],
          notifyOnFailure: true
        });
      });

      it('異常系: 不正なプロバイダ', async () => {
        const res = await request(app)
          .put(userRoute('/auto-translation'))
          .send({ enabled: true, provider: 'invalid' })
          .set(adminAuth())
          .expect(400);

        expect(res.body.message).toMatch(/provider|無効|invalid/i);
      });

      it('異常系: フォールバック言語数超過', async () => {
        const res = await request(app)
          .put(userRoute('/auto-translation'))
          .send({
            enabled: true,
            fallbackLanguages: ['ja', 'en', 'zh', 'ko', 'es', 'fr']
          })
          .set(adminAuth())
          .expect(400);

        expect(res.body.message).toMatch(/fallback|最大|5/);
      });

      it('異常系: フォールバック言語の不正値', async () => {
        const res = await request(app)
          .put(userRoute('/auto-translation'))
          .send({
            enabled: true,
            fallbackLanguages: ['ja', 'xx']
          })
          .set(adminAuth())
          .expect(400);

        expect(res.body.message).toMatch(/fallback|無効|invalid/i);
      });

      it('異常系: 利用上限の範囲外', async () => {
        const res = await request(app)
          .put(userRoute('/auto-translation'))
          .send({ enabled: true, usageLimitPerHour: 2000 })
          .set(adminAuth())
          .expect(400);

        expect(res.body.message).toMatch(/usageLimitPerHour|最大|1000/);
      });
    });

    it('異常系: 存在しないユーザー', async () => {
      const fakeUserId = '99999999-9999-4999-8999-999999999999';

      const res = await request(app)
        .get(`${baseUrl}/user/${fakeUserId}`)
        .set(adminAuth())
        .expect(404);

      expect(res.body.message).toMatch(/not found|見つからない|存在しない/);
    });

    it('異常系: 不正なユーザーID形式', async () => {
      const res = await request(app)
        .get(`${baseUrl}/user/invalid-user-id`)
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/id|形式|format/);
    });
  });

  describe('PUT /api/settings/user/:userId', () => {
    it('正常系: 設定更新成功', async () => {
      const updateData = {
        theme: 'dark',
        notifications: {
          enabled: true,
          email: false,
          push: true
        }
      };

      const res = await request(app)
        .put(userRoute())
        .send(updateData)
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.theme).toBe('dark');
      expect(res.body.data.notifications.enabled).toBe(true);
    });

    it('異常系: 空の更新データ', async () => {
      const res = await request(app)
        .put(userRoute())
        .send({})
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/empty|空|data/);
    });

    it('異常系: 不正なテーマ値', async () => {
      const res = await request(app)
        .put(userRoute())
        .send({ theme: 'invalid_theme' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/theme|無効|invalid/);
    });
  });

  describe('PUT /api/settings/user/:userId/theme', () => {
    it('正常系: テーマ設定更新', async () => {
      const res = await request(app)
        .put(userRoute('/theme'))
        .send({ theme: 'dark' })
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.theme).toBe('dark');
    });

    it('異常系: テーマなし', async () => {
      const res = await request(app)
        .put(userRoute('/theme'))
        .send({})
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/theme|必須|required/);
    });

    it('異常系: 不正なテーマ値', async () => {
      const res = await request(app)
        .put(userRoute('/theme'))
        .send({ theme: 'rainbow_theme' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/theme|無効|invalid/);
    });
  });

  // E-51: `settingsController.setDisplay` と `validation/settings.setDisplay` は
  // どちらも完成していたが、routes/settings.js に登録されておらず、
  // 兄弟の30近いエンドポイント（theme・layout・notifications等）と違って
  // PUTしても404にしかならなかった。死蔵エクスポート検査（deadExports.test.js）が
  // 「同名の別の死蔵コードが互いを参照ありと誤認する」穴を塞いだことで見つかった
  describe('PUT /api/settings/user/:userId/display', () => {
    it('正常系: 表示設定更新（未指定項目は既定値で補完される）', async () => {
      const res = await request(app)
        .put(userRoute('/display'))
        .send({ fontSize: 'large', density: 'compact' })
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.display.fontSize).toBe('large');
      expect(res.body.data.display.density).toBe('compact');
      // 未指定のフィールドはハンドラの既定値で埋まる（値が捏造ではなく仕様どおりであることの確認）
      expect(res.body.data.display.showAvatars).toBe(true);
      expect(res.body.data.display.autoPlayMedia).toBe(false);
    });

    it('異常系: 不正なフォントサイズ', async () => {
      const res = await request(app)
        .put(userRoute('/display'))
        .send({ fontSize: 'gigantic' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/フォントサイズ|fontSize|無効|invalid/);
    });

    it('異常系: 不正な表示密度', async () => {
      const res = await request(app)
        .put(userRoute('/display'))
        .send({ density: 'ultra' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/表示密度|density|無効|invalid/);
    });
  });

  describe('PUT /api/settings/user/:userId/notifications', () => {
    it('正常系: 通知設定更新', async () => {
      const notificationSettings = {
        enabled: false,
        email: true,
        push: false,
        sound: true
      };

      const res = await request(app)
        .put(userRoute('/notifications'))
        .send(notificationSettings)
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      // setNotificationsはupdateUserSetting()経由で{notifications:{...}}の形で返す
      expect(res.body.data.notifications.enabled).toBe(false);
    });

    it('異常系: 必須フィールド欠如', async () => {
      const res = await request(app)
        .put(userRoute('/notifications'))
        .send({ email: true })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/enabled|必須|required/);
    });

    it('異常系: 不正なboolean値', async () => {
      const res = await request(app)
        .put(userRoute('/notifications'))
        .send({ enabled: 'not_boolean' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/boolean|型|type/);
    });
  });

  describe('PUT /api/settings/user/:userId/default-language', () => {
    it('正常系: 言語設定更新', async () => {
      const res = await request(app)
        .put(userRoute('/default-language'))
        .send({ language: 'en' })
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      // updateUserSetting(userId, 'default_language', ...) の返却キー名に合わせる
      expect(res.body.data.default_language).toBe('en');
    });

    it('異常系: 言語なし', async () => {
      const res = await request(app)
        .put(userRoute('/default-language'))
        .send({})
        .set(adminAuth())
        .expect(400);
      expect(res.body.message).toMatch(/language|必須|required/);
    });

    it('異常系: サポートされていない言語', async () => {
      const res = await request(app)
        .put(userRoute('/default-language'))
        .send({ language: 'klingon' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/language|サポート|supported/);
    });
  });

  describe('PUT /api/settings/user/:userId/timezone', () => {
    it('正常系: タイムゾーン設定更新', async () => {
      const res = await request(app)
        .put(userRoute('/timezone'))
        .send({ timezone: 'America/New_York' })
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.timezone).toBe('America/New_York');
    });

    it('異常系: タイムゾーンなし', async () => {
      const res = await request(app)
        .put(userRoute('/timezone'))
        .send({})
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/timezone|必須|required/);
    });

    it('異常系: 不正なタイムゾーン', async () => {
      const res = await request(app)
        .put(userRoute('/timezone'))
        .send({ timezone: 'Invalid/Timezone' })
        .set(adminAuth())
        .expect(400);

      // controllerがcatchブロックからnext({status,message})する汎用エラーのため
      // errorHandler経由の{error:{message}}封筒になる（validate()ミドルウェアの400とは異なる）
      expect(res.body.error.message).toMatch(/timezone|無効|invalid/i);
    });
  });

  describe('PUT /api/settings/user/:userId/ui-custom', () => {
    it('正常系: UIカスタマイズ設定更新', async () => {
      const uiSettings = {
        primaryColor: '#ff0000',
        secondaryColor: '#00ff00',
        fontFamily: 'Arial',
        borderRadius: 8
      };

      const res = await request(app)
        .put(userRoute('/ui-custom'))
        .send(uiSettings)
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      // updateNestedSetting(userId, 'uiCustomization', null, {colors:{primary,...},...}) の実際の構造に合わせる
      expect(res.body.data.uiCustomization.colors.primary).toBe('#ff0000');
    });

    it('異常系: 不正なカラーコード', async () => {
      const res = await request(app)
        .put(userRoute('/ui-custom'))
        .send({ primaryColor: 'red' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/color|カラー|format/i);
    });

    it('異常系: カスタムCSSが長すぎる', async () => {
      const longCSS = 'a'.repeat(10001);
      const res = await request(app)
        .put(userRoute('/ui-custom'))
        .send({ customCSS: longCSS })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/length|文字数|長さ/);
    });
  });

  describe('PUT /api/settings/user/:userId/auto-backup', () => {
    it('正常系: 自動バックアップ設定更新', async () => {
      const backupSettings = {
        enabled: true,
        frequency: 'weekly',
        time: '02:00',
        maxBackups: 30
      };

      const res = await request(app)
        .put(userRoute('/auto-backup'))
        .send(backupSettings)
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      // updateNestedSetting(userId, 'backup', null, backupSettings) の実際の構造に合わせる
      expect(res.body.data.backup.enabled).toBe(true);
    });

    it('異常系: 必須フィールド欠如', async () => {
      const res = await request(app)
        .put(userRoute('/auto-backup'))
        .send({ frequency: 'daily' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/enabled|必須|required/);
    });

    it('異常系: 不正な頻度値', async () => {
      const res = await request(app)
        .put(userRoute('/auto-backup'))
        .send({ enabled: true, frequency: 'yearly' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/frequency|無効|invalid/);
    });

    it('異常系: 不正な時間形式', async () => {
      const res = await request(app)
        .put(userRoute('/auto-backup'))
        .send({ enabled: true, time: '25:00' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/time|時間|format/);
    });
  });

  describe('PUT /api/settings/user/:userId/external-integration', () => {
    it('正常系: 外部連携設定更新', async () => {
      const integrationData = {
        service: 'slack',
        action: 'connect',
        credentials: { token: 'test-token' }
      };

      const res = await request(app)
        .put(userRoute('/external-integration'))
        .send(integrationData)
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
    });

    it('異常系: 必須フィールド欠如', async () => {
      const res = await request(app)
        .put(userRoute('/external-integration'))
        .send({ service: 'discord' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/action|必須|required/);
    });

    it('異常系: 不正なサービス名', async () => {
      const res = await request(app)
        .put(userRoute('/external-integration'))
        .send({ service: 'unknown_service', action: 'connect' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/service|無効|invalid/);
    });

    it('異常系: 不正なアクション', async () => {
      const res = await request(app)
        .put(userRoute('/external-integration'))
        .send({ service: 'slack', action: 'invalid_action' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/action|無効|invalid/);
    });
  });

  describe('PUT /api/settings/user/:userId/api-keys', () => {
    it('正常系: APIキー作成', async () => {
      const res = await request(app)
        .put(userRoute('/api-keys'))
        .send({ action: 'create', keyName: 'test-key' })
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      // updateNestedSetting(userId, 'apiKeys', <生成されたキー>, keyData) は
      // 生成された実際のキー値を子キーとして使うため、そのキー名は事前にわからない
      const generatedKeys = Object.keys(res.body.data.apiKeys || {});
      expect(generatedKeys.length).toBe(1);
      expect(res.body.data.apiKeys[generatedKeys[0]].key).toBeDefined();
      expect(res.body.data.apiKeys[generatedKeys[0]].name).toBe('test-key');
    });

    it('正常系: APIキー一覧取得', async () => {
      const res = await request(app)
        .put(userRoute('/api-keys'))
        .send({ action: 'list' })
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(Array.isArray(res.body.data.apiKeys)).toBe(true);
    });

    it('異常系: 必須フィールド欠如', async () => {
      const res = await request(app)
        .put(userRoute('/api-keys'))
        .send({ keyName: 'test-key' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/action|必須|required/);
    });

    it('異常系: 不正なアクション', async () => {
      const res = await request(app)
        .put(userRoute('/api-keys'))
        .send({ action: 'invalid_action' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/action|無効|invalid/);
    });
  });

  describe('GET /api/settings/export', () => {
    it('正常系: 設定エクスポート', async () => {
      const res = await request(app)
        .get('/api/settings/export')
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.meta).toBeDefined();
      expect(res.body.data.settings).toBeDefined();
    });

    it('正常系: import → export → import は認証した利用者本人の設定で閉じる', async () => {
      const roundtripUserId = '77777777-7777-4777-8777-777777777777';
      const roundtripAuth = () => createAuthHeader({ id: roundtripUserId, role: 'admin' });
      const portableSettings = {
        theme: 'dark',
        commentMaxLength: 321,
        pinLimit: 7,
        notifications: { enabled: false, email: true },
        apiKeys: {
          '0123456789abcdef': {
            name: 'roundtrip-key',
            permissions: ['read'],
            createdAt: '2026-01-02T03:04:05.000Z',
            lastUsed: null,
            expiresAt: null,
            isActive: true
          }
        },
        roundtripMarker: 'export-self-roundtrip'
      };

      await request(app)
        .post('/api/settings/import')
        .send({ settings: portableSettings, merge: false })
        .set(roundtripAuth())
        .expect(200);

      const firstExport = await request(app)
        .get('/api/settings/export?includeSensitive=true')
        .set(roundtripAuth())
        .expect(200);

      expect(firstExport.body.data.meta.userId).toBe(roundtripUserId);
      const exportedSettings = firstExport.body.data.settings;
      expect(exportedSettings.theme).toBe('dark');
      expect(exportedSettings.commentMaxLength).toBe(321);
      expect(exportedSettings.pinLimit).toBe(7);
      expect(exportedSettings.roundtripMarker).toBe('export-self-roundtrip');
      expect(exportedSettings.apiKeys['0123456789abcdef'].name).toBe('roundtrip-key');

      await request(app)
        .post('/api/settings/import')
        .send({
          settings: {
            theme: 'light',
            commentMaxLength: 100,
            pinLimit: 1,
            roundtripMarker: 'mutated'
          },
          merge: false
        })
        .set(roundtripAuth())
        .expect(200);

      await request(app)
        .post('/api/settings/import')
        .send({ settings: exportedSettings, merge: false })
        .set(roundtripAuth())
        .expect(200);

      const secondExport = await request(app)
        .get('/api/settings/export?includeSensitive=true')
        .set(roundtripAuth())
        .expect(200);

      const withoutUpdatedAt = (settings) => {
        const copy = { ...settings };
        delete copy.updatedAt;
        return copy;
      };
      expect(secondExport.body.data.meta.userId).toBe(roundtripUserId);
      expect(withoutUpdatedAt(secondExport.body.data.settings)).toEqual(withoutUpdatedAt(exportedSettings));
    });

    it('正常系: 機密情報含むエクスポート', async () => {
      const res = await request(app)
        .get('/api/settings/export?includeSensitive=true')
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
    });

    it('異常系: 不正なフォーマット', async () => {
      const res = await request(app)
        .get('/api/settings/export?format=invalid')
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/format|無効|invalid/);
    });
  });

  describe('POST /api/settings/import', () => {
    const importUserId = '33333333-3333-4333-8333-333333333333';
    const importAuth = () => createAuthHeader({ id: importUserId, role: 'admin' });
    const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
      const db = require('../../src/db');
      db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
    });

    it('正常系: 設定インポートは認証した利用者本人へ保存される', async () => {
      const importData = {
        theme: 'dark',
        commentMaxLength: 500,
        pinLimit: 10,
        notifications: { enabled: true }
      };

      const res = await request(app)
        .post('/api/settings/import')
        .send({ settings: importData, merge: true })
        .set(importAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.imported).toBe(true);

      const row = await dbGet(
        'SELECT user_id, settings FROM user_settings WHERE user_id = ?',
        [importUserId]
      );
      expect(row).toBeDefined();
      const saved = JSON.parse(row.settings);
      expect(saved.theme).toBe('dark');
      expect(saved.commentMaxLength).toBe(500);
      expect(saved.pinLimit).toBe(10);

      const nullOwnerRow = await dbGet('SELECT user_id FROM user_settings WHERE user_id IS NULL');
      expect(nullOwnerRow).toBeUndefined();
    });

    it('正常系: エクスポート形の設定を再インポートできる', async () => {
      const roundtripUserId = '55555555-5555-4555-8555-555555555555';
      const roundtripAuth = () => createAuthHeader({ id: roundtripUserId, role: 'admin' });
      const { defaultSettings } = require('../../src/controllers/settingsController');
      const exportedShape = {
        ...JSON.parse(JSON.stringify(defaultSettings)),
        apiKeys: {
          '0123456789abcdef': {
            name: 'portable-key',
            permissions: ['read'],
            createdAt: new Date().toISOString(),
            lastUsed: null,
            expiresAt: null,
            isActive: true
          }
        },
        backup: {
          enabled: true,
          frequency: 'weekly',
          time: '02:00',
          maxBackups: 30
        },
        integrations: {
          slack: {
            isConnected: false,
            connectedAt: null,
            lastSynced: null,
            credentials: null,
            settings: {}
          }
        },
        admin: { email: 'admin@example.com' },
        uiCustomization: {
          colors: { primary: '#2563eb' },
          borderRadius: { sm: '0.25rem', md: '0.375rem' },
          boxShadow: { sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)' },
          customCSS: '',
          layout: { maxWidth: '1280px' }
        }
      };

      await request(app)
        .post('/api/settings/import')
        .send({ settings: exportedShape, merge: false })
        .set(roundtripAuth())
        .expect(200);

      const row = await dbGet(
        'SELECT settings FROM user_settings WHERE user_id = ?',
        [roundtripUserId]
      );
      expect(row).toBeDefined();
      const saved = JSON.parse(row.settings);
      expect(saved.theme).toBe(exportedShape.theme);
      expect(saved.apiKeys['0123456789abcdef'].permissions).toEqual(['read']);
      expect(saved.backup.frequency).toBe('weekly');
      expect(saved.integrations.slack.isConnected).toBe(false);
      expect(saved.admin.email).toBe('admin@example.com');
      expect(saved.uiCustomization.customCSS).toBe('');
    });

    it('異常系: 通常保存で不正な項目はインポートでも保存しない', async () => {
      const invalidUserId = '44444444-4444-4444-8444-444444444444';
      const invalidAuth = () => createAuthHeader({ id: invalidUserId, role: 'admin' });
      const beforeNullRow = await dbGet('SELECT settings FROM user_settings WHERE user_id IS NULL');

      await request(app)
        .post('/api/settings/import')
        .send({
          settings: {
            theme: 'not-a-real-theme',
            commentMaxLength: -5,
            pinLimit: 999999,
            adminEmail: 'not-an-email',
            individualAIThresholds: {
              comment1: { threshold: 2 }
            }
          },
          merge: false
        })
        .set(invalidAuth())
        .expect(400);

      const invalidUserRow = await dbGet(
        'SELECT user_id FROM user_settings WHERE user_id = ?',
        [invalidUserId]
      );
      expect(invalidUserRow).toBeUndefined();

      const afterNullRow = await dbGet('SELECT settings FROM user_settings WHERE user_id IS NULL');
      expect(afterNullRow?.settings).toBe(beforeNullRow?.settings);
    });

    it('異常系: 未認証のインポートは拒否する', async () => {
      const res = await request(app)
        .post('/api/settings/import')
        .send({ settings: { theme: 'light' }, merge: true })
        .expect(401);

      expect(res.body.error).toMatch(/token|required/i);
    });

    it('異常系: 設定データなし', async () => {
      const res = await request(app)
        .post('/api/settings/import')
        .send({})
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/settings|必須|required/);
    });

    it('異常系: 不正な設定形式', async () => {
      const res = await request(app)
        .post('/api/settings/import')
        .send({ settings: 'invalid_settings' })
        .set(adminAuth())
        .expect(400);

      // Joiのデフォルトメッセージは「型」を指摘する形式（"settings" must be of type object）
      expect(res.body.message).toMatch(/format|形式|invalid|object|type/i);
    });
  });

  describe('PUT /api/settings/user/:userId/admin-email', () => {
    // 実際のルートは/user/:userIdスコープであり、bareパス/api/settings/admin-emailは存在しない
    it('正常系: 管理者メール設定更新', async () => {
      const res = await request(app)
        .put(userRoute('/admin-email'))
        .send({ adminEmail: 'admin@example.com' }) // スキーマのフィールド名はadminEmail
        .set(adminAuth())
        .expect(200);

      expect(res.body.status).toBe(200);
    });

    it('異常系: メールアドレスなし', async () => {
      const res = await request(app)
        .put(userRoute('/admin-email'))
        .send({})
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/email|必須|required/i);
    });

    it('異常系: 不正なメール形式', async () => {
      const res = await request(app)
        .put(userRoute('/admin-email'))
        .send({ adminEmail: 'invalid-email' })
        .set(adminAuth())
        .expect(400);

      expect(res.body.message).toMatch(/email|形式|format/i);
    });
  });

  describe('GET /api/settings/version', () => {
    it('正常系: バージョン情報取得', async () => {
      const res = await request(app)
        .get('/api/settings/version')
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.version).toBeDefined();
      expect(res.body.data.name).toBeDefined();
    });
  });

  describe('GET /api/settings/terms', () => {
    it('正常系: 利用規約取得', async () => {
      const res = await request(app)
        .get('/api/settings/terms')
        .expect(200);

      expect(res.body.status).toBe(200);
      expect(res.body.data.title).toBeDefined();
      // getTermsの実際の構造は content ではなく sections 配列
      expect(res.body.data.sections).toBeDefined();
    });
  });

  describe('GET /api/settings/help', () => {
    it('正常系: ヘルプ取得', async () => {
      const res = await request(app)
        .get('/api/settings/help')
        .expect(200);

      expect(res.body.status).toBe(200);
      // getHelpの実際の構造は categories ではなく content 配列（routes/settings.jsに未マウントだったため新規マウント）
      expect(res.body.data.content).toBeDefined();
    });
  });

  describe('セキュリティテスト', () => {
    it('不正な権限での設定更新', async () => {
      const res = await request(app)
        .put(userRoute('/admin-email'))
        .send({ adminEmail: 'hacker@example.com' })
        .set(userAuth()) // admin未満のロールでは403になるべき
        .expect(403);

      // requireRole()は{error: '<string>'}という第三の封筒形式で応答する
      // （generic next({status,message})の{error:{message}}とも、validate()の{message}とも異なる）
      expect(res.body.error).toMatch(/権限|permission|unauthorized|role/i);
    });

    it('XSS攻撃対策: スクリプトを含む設定', async () => {
      const xssSettings = {
        theme: 'light',
        customCSS: '<script>alert("XSS")</script>'
      };

      const res = await request(app)
        .put(userRoute('/ui-custom'))
        .send(xssSettings)
        .set(adminAuth());

      if (res.statusCode === 200) {
        // 設定が保存された場合、レスポンスでスクリプトがサニタイズされていることを確認
        expect(res.body.data.uiCustomization.customCSS).not.toMatch(/<script>/i);
      } else {
        // ブロックされた場合も正常
        expect([400, 403, 422]).toContain(res.statusCode);
      }
    });

    it('SQLインジェクション対策: SQLを含む設定', async () => {
      const sqlInjectionSettings = {
        timezone: '\'; DROP TABLE settings; --'
      };

      const res = await request(app)
        .put(userRoute('/timezone'))
        .send(sqlInjectionSettings)
        .set(adminAuth());

      // SQLインジェクション文字列は有効なタイムゾーンでもないため、
      // パラメータ化クエリで無害化された上でタイムゾーン形式エラーとして400が正しい挙動
      // （DBが破壊されず、かつ不正な値として正しく拒否されることを確認）
      expect(res.statusCode).toBe(400);
    });
  });

  describe('パフォーマンステスト', () => {
    it('大量設定の処理性能', async () => {
      const settings = [];

      // 100件の設定更新を準備
      for (let i = 0; i < 100; i++) {
        settings.push({
          theme: i % 2 === 0 ? 'light' : 'dark',
          notifications: { enabled: i % 3 === 0 }
        });
      }

      const startTime = Date.now();

      // バッチで設定を更新
      const updatePromises = settings.map((setting) =>
        request(app)
          .put(userRoute())
          .send(setting)
          .set(adminAuth())
      );

      const results = await Promise.all(updatePromises);
      const endTime = Date.now();

      const successfulUpdates = results.filter((res) => res.statusCode === 200);
      const processingTime = endTime - startTime;

      // 成功率と処理時間を確認
      expect(successfulUpdates.length).toBeGreaterThanOrEqual(95); // 95%以上の成功率
      expect(processingTime).toBeLessThan(60000); // 60秒以内に処理完了
    }, 90000); // テスト自身の許容が60秒なので、jest既定の15秒タイムアウトを上書きする
  });
});
