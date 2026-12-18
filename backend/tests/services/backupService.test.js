// バックアップは「作成できる」ことではなく「復元できる」ことが要件である。
// 暗号化後のファイルを verifyBackup が読めないなら、定期バックアップが毎日
// 成功していても、障害時には使えない。
process.env.AUTO_BACKUP = 'false';

const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const backupService = require('../../src/services/backupService');

const execFileAsync = promisify(execFile);

describe('暗号化バックアップが検証可能であること', () => {
  let tempDir;
  let originalBackupDir;

  beforeEach(async () => {
    originalBackupDir = backupService.backupDir;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-backup-test-'));
    backupService.backupDir = tempDir;
    backupService.stopScheduledBackups();
  });

  afterEach(async () => {
    backupService.backupDir = originalBackupDir;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  const writeFixtureArchive = async (
    manifest,
    dbBytes = Buffer.from('fixture database bytes')
  ) => {
    const backupName = 'backup-fixture';
    const sourceDir = path.join(tempDir, backupName);
    await fs.mkdir(sourceDir, { recursive: true });

    await fs.writeFile(path.join(sourceDir, 'database.db'), dbBytes);

    const checksum = crypto.createHash('sha256').update(dbBytes).digest('hex');
    const validManifest = {
      timestamp: new Date().toISOString(),
      files: [
        {
          path: 'database.db',
          size: dbBytes.length,
          mtime: new Date().toISOString(),
          checksum
        }
      ]
    };
    const manifestValue = manifest === undefined ? validManifest : manifest;
    await fs.writeFile(path.join(sourceDir, 'manifest.json'), JSON.stringify(manifestValue, null, 2));

    const archivePath = path.join(tempDir, `${backupName}.tar.gz`);
    await execFileAsync('tar', ['-czf', archivePath, '-C', tempDir, backupName]);
    return archivePath;
  };

  it('encryptBackup 後も getBackupList -> verifyBackup が通る', async () => {
    const archivePath = await writeFixtureArchive();
    await backupService.encryptBackup(archivePath);

    const backups = await backupService.getBackupList();
    expect(backups).toHaveLength(1);

    const verification = await backupService.verifyBackup(backups[0].filename);
    expect(verification.valid).toBe(true);
  });

  it('旧実装が .tar.gz と誤命名した暗号化バックアップも検証できる', async () => {
    const archivePath = await writeFixtureArchive();
    await backupService.encryptBackup(archivePath);
    await fs.rename(`${archivePath}.enc`, archivePath);

    const verification = await backupService.verifyBackup(path.basename(archivePath));
    expect(verification.valid).toBe(true);
  });

  it('performFullBackup は最終的な暗号化アーカイブを返し、そのまま検証できる', async () => {
    const originalEncryptBackups = backupService.encryptBackups;
    const originalBackupDatabase = backupService.backupDatabase;
    const originalBackupConfiguration = backupService.backupConfiguration;
    const originalBackupUploadedFiles = backupService.backupUploadedFiles;
    const originalBackupLogs = backupService.backupLogs;

    // 環境依存の入力（実DB・実ログ・アップロードファイル）だけを最小 fixture に
    // 置き換える。圧縮・暗号化・manifest・検証という今回の対象経路は実物のまま通す
    backupService.encryptBackups = true;
    backupService.backupDatabase = async (backupPath) => {
      await fs.writeFile(path.join(backupPath, 'database.db'), 'fixture database bytes');
    };
    backupService.backupConfiguration = async () => {};
    backupService.backupUploadedFiles = async () => {};
    backupService.backupLogs = async () => {};

    try {
      const result = await backupService.performFullBackup();
      expect(result.success).toBe(true);
      expect(result.path).toMatch(/\.tar\.gz\.enc$/);

      const verification = await backupService.verifyBackup(path.basename(result.path));
      expect(verification.valid).toBe(true);
    } finally {
      backupService.encryptBackups = originalEncryptBackups;
      backupService.backupDatabase = originalBackupDatabase;
      backupService.backupConfiguration = originalBackupConfiguration;
      backupService.backupUploadedFiles = originalBackupUploadedFiles;
      backupService.backupLogs = originalBackupLogs;
    }
  });

  it('restoreFromBackup も暗号化アーカイブを復号して展開する', async () => {
    const archivePath = await writeFixtureArchive();
    await backupService.encryptBackup(archivePath);
    const backups = await backupService.getBackupList();

    // restoreFromBackup のうち、検証したいのは「暗号化アーカイブを復号し
    // 正しいバックアップディレクトリへ辿り着く」部分である。DBや設定ファイルを
    // 実際に上書きする3メソッドだけを、引数を記録する無害な処理に差し替える
    const restoreDatabaseCalls = [];
    const originalRestoreDatabase = backupService.restoreDatabase;
    const originalRestoreConfiguration = backupService.restoreConfiguration;
    const originalRestoreUploadedFiles = backupService.restoreUploadedFiles;
    backupService.restoreDatabase = async (backupDir) => {
      restoreDatabaseCalls.push(backupDir);
    };
    backupService.restoreConfiguration = async () => {};
    backupService.restoreUploadedFiles = async () => {};

    try {
      const result = await backupService.restoreFromBackup(backups[0].filename);
      expect(result.success).toBe(true);
      expect(restoreDatabaseCalls).toHaveLength(1);
      expect(restoreDatabaseCalls[0]).toContain('backup-fixture');
    } finally {
      backupService.restoreDatabase = originalRestoreDatabase;
      backupService.restoreConfiguration = originalRestoreConfiguration;
      backupService.restoreUploadedFiles = originalRestoreUploadedFiles;
    }
  });

  it('restoreFromBackup は checksum 不一致を理由に失敗し書き戻しへ進まない', async () => {
    const originalBytes = Buffer.from('original database bytes');
    const mutatedBytes = Buffer.from('mutated database bytes!');
    const mismatchedManifest = {
      timestamp: new Date().toISOString(),
      files: [
        {
          path: 'database.db',
          size: originalBytes.length,
          mtime: new Date().toISOString(),
          checksum: crypto.createHash('sha256').update(originalBytes).digest('hex')
        }
      ]
    };
    const archivePath = await writeFixtureArchive(mismatchedManifest, mutatedBytes);
    const backupFile = path.basename(archivePath);

    const verification = await backupService.verifyBackup(backupFile);
    expect(verification.valid).toBe(false);

    const calls = { database: 0, configuration: 0, uploadedFiles: 0 };
    const originalRestoreDatabase = backupService.restoreDatabase;
    const originalRestoreConfiguration = backupService.restoreConfiguration;
    const originalRestoreUploadedFiles = backupService.restoreUploadedFiles;
    backupService.restoreDatabase = async () => {
      calls.database += 1;
    };
    backupService.restoreConfiguration = async () => {
      calls.configuration += 1;
    };
    backupService.restoreUploadedFiles = async () => {
      calls.uploadedFiles += 1;
    };

    try {
      await expect(backupService.restoreFromBackup(backupFile)).rejects.toThrow(
        'Backup checksum verification failed: checksum mismatch in database.db'
      );
      expect(calls).toEqual({ database: 0, configuration: 0, uploadedFiles: 0 });
    } finally {
      backupService.restoreDatabase = originalRestoreDatabase;
      backupService.restoreConfiguration = originalRestoreConfiguration;
      backupService.restoreUploadedFiles = originalRestoreUploadedFiles;
    }
  });

  it.each([
    ['null', null, 'manifest must be an object'],
    ['files 欠落', { timestamp: new Date().toISOString() }, 'files must be an array'],
    ['files が文字列', { files: 'database.db' }, 'files must be an array'],
    ['要素が null', { files: [null] }, 'files entries must be objects'],
    [
      'path が ../ で外側を指す',
      { files: [{ path: '../outside.db', checksum: 'unused-checksum' }] },
      'file path must stay within backup directory'
    ]
  ])('verifyBackup は壊れた manifest (%s) を明確な Error で拒否する', async (_name, manifest, message) => {
    const archivePath = await writeFixtureArchive(manifest);

    await expect(backupService.verifyBackup(path.basename(archivePath))).rejects.toThrow(
      `Invalid backup manifest: ${message}`
    );
  });

  it('restoreFromBackup も null manifest を明確な Error で拒否する', async () => {
    const archivePath = await writeFixtureArchive(null);

    await expect(backupService.restoreFromBackup(path.basename(archivePath))).rejects.toThrow(
      'Invalid backup manifest: manifest must be an object'
    );
  });
});
