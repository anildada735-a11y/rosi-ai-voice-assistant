package com.rosi.voiceassistant;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;
import android.speech.RecognizerIntent;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@CapacitorPlugin(name = "RosiNative")
public class RosiNativePlugin extends Plugin {
    private static final int REQ_MIC = 9000;
    private static final int REQ_CONTACTS = 9001;
    private PluginCall pendingMicCall;
    private PluginCall pendingContactCall;

    private static class ContactMatch {
        final String name;
        final String phone;
        ContactMatch(String name, String phone) {
            this.name = name;
            this.phone = phone;
        }
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        pendingMicCall = call;
        ActivityCompat.requestPermissions(
            getActivity(),
            new String[]{Manifest.permission.RECORD_AUDIO},
            REQ_MIC
        );
    }

    @PluginMethod
    public void listenSpeech(PluginCall call) {
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak to Arushi...");
            startActivityForResult(call, intent, "onSpeechResult");
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("transcript", "");
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void onSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty()) {
                ret.put("transcript", matches.get(0));
                call.resolve(ret);
                return;
            }
        }
        ret.put("transcript", "");
        ret.put("error", "No speech recognized");
        call.resolve(ret);
    }

    @PluginMethod
    public void openWhatsApp(PluginCall call) {
        String phone = call.getString("phone", "").replaceAll("[^0-9]", "");
        String msg = call.getString("message", "");
        try {
            String url = "https://wa.me/"
                + (phone.isEmpty() ? "" : phone)
                + (msg.isEmpty() ? "" : "?text=" + Uri.encode(msg));
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        String app = call.getString("appName", "").trim().toLowerCase();
        String pkg = null;
        if ("whatsapp".equals(app)) pkg = "com.whatsapp";
        else if ("youtube".equals(app)) pkg = "com.google.android.youtube";
        else if ("instagram".equals(app)) pkg = "com.instagram.android";

        if (pkg == null) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", "App not allowed");
            call.resolve(ret);
            return;
        }

        try {
            Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) {
                JSObject ret = new JSObject();
                ret.put("opened", false);
                ret.put("error", app + " is not installed");
                call.resolve(ret);
                return;
            }
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(launch);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "").trim();
        if (!url.startsWith("https://")) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", "Only HTTPS URLs allowed");
            call.resolve(ret);
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void makeCall(PluginCall call) {
        String phone = call.getString("phoneNumber", "").replaceAll("[^0-9+]", "");
        if (phone.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("initiated", false);
            ret.put("error", "Invalid phone number");
            call.resolve(ret);
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("initiated", true);
            ret.put("mode", "dialer");
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("initiated", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void callContact(PluginCall call) {
        String name = call.getString("contactName", "").trim();
        if (name.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("status", "error");
            ret.put("message", "Empty contact name");
            call.resolve(ret);
            return;
        }
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            pendingContactCall = call;
            ActivityCompat.requestPermissions(
                getActivity(),
                new String[]{Manifest.permission.READ_CONTACTS},
                REQ_CONTACTS
            );
            return;
        }
        resolveContactSearchAndDial(call, name);
    }

    @Override
    public void handleRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.handleRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MIC && pendingMicCall != null) {
            PluginCall call = pendingMicCall;
            pendingMicCall = null;
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            JSObject ret = new JSObject();
            ret.put("granted", granted);
            if (!granted) ret.put("error", "Microphone permission denied");
            call.resolve(ret);
            return;
        }
        if (requestCode == REQ_CONTACTS && pendingContactCall != null) {
            PluginCall call = pendingContactCall;
            pendingContactCall = null;
            String name = call.getString("contactName", "").trim();
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                resolveContactSearchAndDial(call, name);
            } else {
                JSObject ret = new JSObject();
                ret.put("status", "permission_denied");
                ret.put("message", "Contacts permission denied");
                call.resolve(ret);
            }
        }
    }

    private void resolveContactSearchAndDial(PluginCall call, String queryName) {
        List<ContactMatch> matches = new ArrayList<>();
        try (Cursor cursor = getContext().getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                "LOWER(" + ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + ") LIKE ?",
                new String[]{"%" + queryName.toLowerCase() + "%"},
                null
        )) {
            if (cursor != null) {
                while (cursor.moveToNext()) {
                    String n = cursor.getString(0);
                    String p = cursor.getString(1);
                    if (n != null && p != null) {
                        matches.add(new ContactMatch(n, p.replaceAll("[^0-9+]", "")));
                    }
                }
            }
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("status", "error");
            ret.put("message", e.getMessage());
            call.resolve(ret);
            return;
        }

        if (matches.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("status", "not_found");
            ret.put("message", "No contact found");
            call.resolve(ret);
            return;
        }

        if (matches.size() > 1) {
            JSArray arr = new JSArray();
            for (ContactMatch m : matches) {
                JSObject item = new JSObject();
                item.put("name", m.name);
                item.put("phone", m.phone);
                arr.put(item);
            }
            JSObject ret = new JSObject();
            ret.put("status", "multiple");
            ret.put("contacts", arr);
            call.resolve(ret);
            return;
        }

        ContactMatch single = matches.get(0);
        try {
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + single.phone));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject ret = new JSObject();
            ret.put("status", "called");
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("status", "error");
            ret.put("message", e.getMessage());
            call.resolve(ret);
        }
    }
}
