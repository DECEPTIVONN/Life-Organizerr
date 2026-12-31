package com.plannerextraordinario.app;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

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
            File target = new File(updatesDir(), fileName);
            if (target.exists()) {
                //noinspection ResultOfMethodCallIgnored
                target.delete();
            }

            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url.trim()));
            request.setTitle("Atualização do Planner");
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
            request.setAllowedOverMetered(true);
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
