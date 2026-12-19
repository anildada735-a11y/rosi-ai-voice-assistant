package com.example.rosi; // अपनी MainActivity.java वाली असली package लाइन से बदलें

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.util.List;
import java.util.Locale;

public class VoiceActionHelper {

    public static boolean handleVoiceCommand(Activity activity, String spokenText) {
        if (activity == null || spokenText == null) return false;
        String text = spokenText.trim().toLowerCase(Locale.ROOT);

        // 1. कॉल कमांड: "call rahul", "rahul ko call karo", "फोन लगाओ"
        if (text.startsWith("call ") || text.contains(" ko call") || text.contains(" call karo") || text.contains(" phone lagao")) {
            String target = extractContactName(text);
            if (!target.isEmpty()) {
                return callContactByName(activity, target);
            }
        }

        // 2. WhatsApp कमांड
        if (text.contains("whatsapp")) {
            return openAppByNameOrPackage(activity, "whatsapp", "com.whatsapp");
        }

        // 3. कोई भी ऐप खोलने का कमांड: "open youtube", "instagram kholo", "camera chalao"
        if (text.startsWith("open ") || text.contains(" kholo") || text.contains(" open karo") || text.contains(" chalao")) {
            String appName = extractAppName(text);
            return openAppByNameOrPackage(activity, appName, null);
        }

        return false;
    }

    public static boolean openAppByNameOrPackage(Context context, String appName, String preferredPackage) {
        PackageManager pm = context.getPackageManager();

        if (preferredPackage != null && !preferredPackage.isEmpty()) {
            Intent intent = pm.getLaunchIntentForPackage(preferredPackage);
            if (intent != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                return true;
            }
        }

        String query = (appName == null ? "" : appName).trim().toLowerCase(Locale.ROOT);
        if (query.isEmpty()) return false;

        // Direct known aliases
        String aliasPkg = mapCommonAppAlias(query);
        if (aliasPkg != null) {
            Intent intent = pm.getLaunchIntentForPackage(aliasPkg);
            if (intent != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                return true;
            }
        }

        // Search installed apps
        List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
        for (ApplicationInfo info : apps) {
            CharSequence labelSeq = pm.getApplicationLabel(info);
            if (labelSeq == null) continue;
            String label = labelSeq.toString().toLowerCase(Locale.ROOT);
            if (label.contains(query) || query.contains(label)) {
                Intent intent = pm.getLaunchIntentForPackage(info.packageName);
                if (intent != null) {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                    return true;
                }
            }
        }
        return false;
    }

    public static boolean callContactByName(Activity activity, String nameQuery) {
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(activity, new String[]{Manifest.permission.READ_CONTACTS}, 201);
            return false;
        }

        String number = findPhoneNumber(activity, nameQuery);
        if (number == null || number.isEmpty()) {
            return false;
        }

        Uri telUri = Uri.parse("tel:" + Uri.encode(number));
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.CALL_PHONE)
                == PackageManager.PERMISSION_GRANTED) {
            Intent callIntent = new Intent(Intent.ACTION_CALL, telUri);
            callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(callIntent);
        } else {
            ActivityCompat.requestPermissions(activity, new String[]{Manifest.permission.CALL_PHONE}, 202);
            Intent dialIntent = new Intent(Intent.ACTION_DIAL, telUri);
            dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(dialIntent);
        }
        return true;
    }

    private static String findPhoneNumber(Context context, String nameQuery) {
        String cleanQuery = nameQuery.trim();
        Cursor cursor = context.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?",
                new String[]{"%" + cleanQuery + "%"},
                null
        );

        if (cursor != null) {
            try {
                if (cursor.moveToFirst()) {
                    int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                    if (numIdx >= 0) {
                        return cursor.getString(numIdx);
                    }
                }
            } finally {
                cursor.close();
            }
        }
        return null;
    }

    private static String extractContactName(String text) {
        return text
                .replace("call karo", "")
                .replace("ko call", "")
                .replace("phone lagao", "")
                .replace("call", "")
                .replace("karo", "")
                .replace("ko", "")
                .trim();
    }

    private static String extractAppName(String text) {
        return text
                .replace("open karo", "")
                .replace("kholo", "")
                .replace("chalao", "")
                .replace("open", "")
                .replace("karo", "")
                .trim();
    }

    private static String mapCommonAppAlias(String query) {
        if (query.contains("whatsapp")) return "com.whatsapp";
        if (query.contains("youtube")) return "com.google.android.youtube";
        if (query.contains("instagram")) return "com.instagram.android";
        if (query.contains("facebook")) return "com.facebook.katana";
        if (query.contains("chrome")) return "com.android.chrome";
        if (query.contains("camera")) return "com.sec.android.app.camera";
        return null;
    }
}
