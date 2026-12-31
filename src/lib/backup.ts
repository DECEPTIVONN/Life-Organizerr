// Local backup helpers. On Android the backup JSON is written to app storage and
// shared through the system share sheet (Drive, Downloads, files, etc.).
import { registerPlugin } from '@capacitor/core';

interface BackupSharePlugin {
  shareBackup(options: { fileName: string; content: string }): Promise<{ fileName: string; path?: string }>;
}

const NativeBackupShare = registerPlugin<BackupSharePlugin>('AppUpdater');

export async function shareBackupNative(fileName: string, content: string): Promise<{ fileName: string; path?: string }> {
  return NativeBackupShare.shareBackup({ fileName, content });
}
