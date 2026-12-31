package com.plannerextraordinario.app;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Set;

/**
 * Native helper for in-app updates distributed through GitHub Releases.
 * Downloads the APK with Android DownloadManager and opens the system package installer.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final String PREFS = "planner_updater";
    private static final String LAST_DOWNLOAD_KEY = "last_download_id";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private File updatesDir() {
        Context context = getContext();
        File external = context.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
        File dir;
        if (external != null) {
            dir = external;
        } else {
            dir = new File(context.getFilesDir(), "updates");
        }
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return getContext().getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        return toHex(digest.digest());
    }

    private static Set<String> signerDigests(PackageInfo info) {
        Set<String> digests = new HashSet<>();
        Signature[] signatures = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo signingInfo = info.signingInfo;
            if (signingInfo != null) {
                signatures = signingInfo.hasMultipleSigners()
                    ? signingInfo.getApkContentsSigners()
                    : signingInfo.getSigningCertificateHistory();
            }
        } else {
            signatures = info.signatures;
        }
        if (signatures != null) {
            for (Signature signature : signatures) {
                if (signature == null) continue;
                try {
                    digests.add(toHex(MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())));
                } catch (Exception ignored) {
                }
            }
        }
        return digests;
    }

    /**
     * Verifies the downloaded APK before any install attempt: SHA-256 against the
     * published metadata, package name, signer certificate and version upgrade.
     */
    private boolean verifyUpdateFile(File apkFile, String expectedSha256, JSObject result) {
        try {
            if (apkFile == null || !apkFile.exists() || apkFile.length() == 0) {
                result.put("valid", false);
                result.put("reason", "O arquivo da atualização não existe.");
                return false;
            }

            String actualSha = sha256(apkFile);
            result.put("sha256", actualSha);
            boolean hashMatches = expectedSha256 != null
                && !expectedSha256.trim().isEmpty()
                && actualSha.equalsIgnoreCase(expectedSha256.trim());
            result.put("hashMatches", hashMatches);

            Context context = getContext();
            PackageManager pm = context.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
            PackageInfo archive = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archive == null) {
                result.put("valid", false);
                result.put("reason", "O APK baixado não é um pacote válido.");
                return false;
            }
            PackageInfo current = pm.getPackageInfo(context.getPackageName(), flags);

            boolean packageMatches = context.getPackageName().equals(archive.packageName);
            result.put("packageMatches", packageMatches);

            long archiveVersion = PackageInfoCompat.getLongVersionCode(archive);
            long currentVersion = PackageInfoCompat.getLongVersionCode(current);
            boolean versionOk = archiveVersion > currentVersion;
            result.put("versionCode", archiveVersion);

            Set<String> archiveSigners = signerDigests(archive);
            Set<String> currentSigners = signerDigests(current);
            boolean signerMatches = !archiveSigners.isEmpty() && archiveSigners.equals(currentSigners);
            result.put("signerMatches", signerMatches);

            String reason = null;
            if (!hashMatches) reason = "O SHA-256 do APK baixado não confere com o publicado.";
            else if (!packageMatches) reason = "O pacote do APK não corresponde ao aplicativo instalado.";
            else if (!signerMatches) reason = "A assinatura do APK não corresponde à assinatura do aplicativo instalado.";
            else if (!versionOk) reason = "O APK baixado não é mais recente que a versão instalada.";

            boolean valid = reason == null;
            result.put("valid", valid);
            if (!valid) result.put("reason", reason);
            return valid;
        } catch (Exception e) {
            result.put("valid", false);
            result.put("reason", "Falha ao verificar o APK: " + e.getMessage());
            return false;
        }
    }

    @PluginMethod
    public void verifyApk(PluginCall call) {
        Long downloadId = call.getLong("downloadId");
        if (downloadId == null) {
            downloadId = prefs().getLong(LAST_DOWNLOAD_KEY, -1L);
        }
        JSObject result = new JSObject();
        result.put("downloadId", downloadId);

        File apkFile = null;
        if (downloadId != null && downloadId >= 0) {
            String path = prefs().getString("path_" + downloadId, null);
            if (path != null) apkFile = new File(path);
        }
        verifyUpdateFile(apkFile, call.getString("sha256"), result);
        call.resolve(result);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context context = getContext();
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            result.put("versionName", info.versionName == null ? "" : info.versionName);
            result.put("packageName", context.getPackageName());
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Falha ao ler as informações do aplicativo.", e);
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", canInstallPackages());
        call.resolve(result);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("URL ausente.");
            return;
        }
        final Context context = getContext();
        getBridge().executeOnMainThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject("Não foi possível abrir o navegador.", e);
            }
        });
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            final Context context = getContext();
            getBridge().executeOnMainThread(() -> {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + context.getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                    call.resolve();
                } catch (Exception e) {
                    call.reject("Não foi possível abrir as configurações de instalação.", e);
                }
            });
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        JSObject result = new JSObject();
        boolean ignoring = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                ignoring = pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
            } catch (Exception e) {
                ignoring = false;
            }
        }
        result.put("granted", ignoring);
        call.resolve(result);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        final Context context = getContext();
        getBridge().executeOnMainThread(() -> {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    intent = new Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + context.getPackageName())
                    );
                } else {
                    intent = new Intent(Settings.ACTION_SETTINGS);
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(fallback);
                    call.resolve();
                } catch (Exception e2) {
                    call.reject("Não foi possível abrir as configurações de bateria.", e2);
                }
            }
        });
    }

    @PluginMethod
    public void openAppNotificationSettings(PluginCall call) {
        final Context context = getContext();
        getBridge().executeOnMainThread(() -> {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                } else {
                    intent = new Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + context.getPackageName())
                    );
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject("Não foi possível abrir as configurações de notificações.", e);
            }
        });
    }

    @PluginMethod
    public void shareBackup(PluginCall call) {
        String fileName = call.getString("fileName", "planner_backup.json");
        String content = call.getString("content");
        if (content == null || content.isEmpty()) {
            call.reject("Conteúdo do backup não informado.");
            return;
        }
        if (fileName == null || fileName.trim().isEmpty()) {
            fileName = "planner_backup.json";
        }
        fileName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!fileName.endsWith(".json")) {
            fileName = fileName + ".json";
        }

        try {
            Context context = getContext();
            File baseDir = context.getExternalFilesDir(null);
            if (baseDir == null) baseDir = context.getFilesDir();
            File backupsDir = new File(baseDir, "backups");
            if (!backupsDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                backupsDir.mkdirs();
            }
            final File backupFile = new File(backupsDir, fileName);
            try (FileOutputStream out = new FileOutputStream(backupFile)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
            }

            final String finalName = fileName;
            getBridge().executeOnMainThread(() -> {
                try {
                    Uri uri = FileProvider.getUriForFile(
                        context,
                        context.getPackageName() + ".fileprovider",
                        backupFile
                    );
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("application/json");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.putExtra(Intent.EXTRA_SUBJECT, "Backup do Life Organizer");
                    send.putExtra(Intent.EXTRA_TITLE, finalName);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(send, "Salvar ou compartilhar backup");
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    context.startActivity(chooser);
                    JSObject result = new JSObject();
                    result.put("fileName", finalName);
                    result.put("path", backupFile.getAbsolutePath());
                    call.resolve(result);
                } catch (Exception e) {
                    call.reject("Não foi possível compartilhar o backup: " + e.getMessage(), e);
                }
            });
        } catch (Exception e) {
            call.reject("Não foi possível gerar o arquivo de backup: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void downloadApk(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("URL do APK não informada.");
            return;
        }

        String fileName = call.getString("fileName", "planner-update.apk");
        if (fileName == null || fileName.trim().isEmpty()) {
            fileName = "planner-update.apk";
        }
        fileName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!fileName.endsWith(".apk")) {
            fileName = fileName + ".apk";
        }

        try {
            Context context = getContext();
            File dir = updatesDir();
            File target = new File(dir, fileName);
            // Remove old update APKs so storage does not grow with every version.
            File[] existing = dir.listFiles();
            if (existing != null) {
                for (File f : existing) {
                    if (f != null && f.isFile() && f.getName().endsWith(".apk") && !f.equals(target)) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            if (target.exists()) {
                //noinspection ResultOfMethodCallIgnored
                target.delete();
            }

            boolean wifiOnly = Boolean.TRUE.equals(call.getBoolean("wifiOnly", false));
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url.trim()));
            request.setTitle("Atualização do Life Organizer");
            request.setDescription("Baixando a nova versão do aplicativo...");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            File externalFiles = context.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
            if (externalFiles != null && target.getParentFile() != null && target.getParentFile().equals(externalFiles)) {
                // DownloadManager runs outside the app sandbox; its public destination helper
                // works reliably for app-specific external storage.
                request.setDestinationInExternalFilesDir(context, android.os.Environment.DIRECTORY_DOWNLOADS, target.getName());
            } else {
                request.setDestinationUri(Uri.fromFile(target));
            }
            request.setAllowedOverMetered(!wifiOnly);
            request.setAllowedOverRoaming(false);
            request.addRequestHeader("User-Agent", "PlannerUpdater/1.0");

            DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                call.reject("Gerenciador de downloads indisponível.");
                return;
            }
            long downloadId = manager.enqueue(request);

            prefs().edit()
                .putString("path_" + downloadId, target.getAbsolutePath())
                .putLong(LAST_DOWNLOAD_KEY, downloadId)
                .apply();

            JSObject result = new JSObject();
            result.put("downloadId", downloadId);
            result.put("fileName", target.getName());
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Falha ao iniciar o download da atualização: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getDownloadStatus(PluginCall call) {
        Long downloadId = call.getLong("downloadId");
        if (downloadId == null) {
            downloadId = prefs().getLong(LAST_DOWNLOAD_KEY, -1L);
        }
        if (downloadId == null || downloadId < 0) {
            call.reject("Download não encontrado.");
            return;
        }

        JSObject result = new JSObject();
        result.put("downloadId", downloadId);

        String path = prefs().getString("path_" + downloadId, null);
        File target = path != null ? new File(path) : null;

        try {
            DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                call.reject("Gerenciador de downloads indisponível.");
                return;
            }
            DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
            Cursor cursor = manager.query(query);
            if (cursor != null) {
                try {
                    if (cursor.moveToFirst()) {
                        int statusIndex = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                        int downloadedIndex = cursor.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
                        int totalIndex = cursor.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES);
                        int reasonIndex = cursor.getColumnIndex(DownloadManager.COLUMN_REASON);

                        int status = statusIndex >= 0 ? cursor.getInt(statusIndex) : DownloadManager.STATUS_RUNNING;
                        long downloaded = downloadedIndex >= 0 ? cursor.getLong(downloadedIndex) : 0L;
                        long total = totalIndex >= 0 ? cursor.getLong(totalIndex) : -1L;
                        int reason = reasonIndex >= 0 ? cursor.getInt(reasonIndex) : 0;

                        String statusName;
                        switch (status) {
                            case DownloadManager.STATUS_SUCCESSFUL:
                                statusName = "successful";
                                break;
                            case DownloadManager.STATUS_FAILED:
                                statusName = "failed";
                                break;
                            case DownloadManager.STATUS_PAUSED:
                                statusName = "paused";
                                break;
                            case DownloadManager.STATUS_PENDING:
                                statusName = "pending";
                                break;
                            case DownloadManager.STATUS_RUNNING:
                            default:
                                statusName = "running";
                                break;
                        }

                        result.put("status", statusName);
                        result.put("bytesDownloaded", downloaded);
                        result.put("bytesTotal", total);
                        result.put("reason", reason);
                        double progress = total > 0 ? Math.min(100.0, (downloaded * 100.0) / total) : 0.0;
                        result.put("progress", progress);
                        if ("successful".equals(statusName) && target != null) {
                            result.put("path", target.getAbsolutePath());
                        }
                    } else if (target != null && target.exists() && target.length() > 0) {
                        result.put("status", "successful");
                        result.put("bytesDownloaded", target.length());
                        result.put("bytesTotal", target.length());
                        result.put("progress", 100.0);
                        result.put("path", target.getAbsolutePath());
                    } else {
                        result.put("status", "unknown");
                        result.put("bytesDownloaded", 0);
                        result.put("bytesTotal", -1);
                        result.put("progress", 0);
                    }
                } finally {
                    cursor.close();
                }
            } else {
                result.put("status", "unknown");
            }
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Falha ao consultar o download: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        Long downloadId = call.getLong("downloadId");
        if (downloadId == null) {
            downloadId = prefs().getLong(LAST_DOWNLOAD_KEY, -1L);
        }
        if (downloadId == null || downloadId < 0) {
            call.reject("Nenhum download de atualização encontrado.");
            return;
        }

        if (!canInstallPackages()) {
            JSObject result = new JSObject();
            result.put("status", "permission_required");
            call.resolve(result);
            return;
        }

        final Context context = getContext();
        String path = prefs().getString("path_" + downloadId, null);
        if (path == null) {
            call.reject("Arquivo da atualização não encontrado.");
            return;
        }
        final File apkFile = new File(path);
        if (!apkFile.exists() || apkFile.length() == 0) {
            call.reject("Arquivo da atualização ainda não foi baixado.");
            return;
        }

        JSObject verification = new JSObject();
        if (!verifyUpdateFile(apkFile, call.getString("sha256"), verification)) {
            call.reject(verification.optString(
                "reason",
                "A atualização não passou na verificação de integridade e assinatura."
            ));
            return;
        }

        getBridge().executeOnMainThread(() -> {
            try {
                Uri apkUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                context.startActivity(intent);

                JSObject result = new JSObject();
                result.put("status", "started");
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Não foi possível abrir o instalador: " + e.getMessage(), e);
            }
        });
    }
}
