package com.jawai.monitor;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SecureSession")
public class SecureSessionPlugin extends Plugin {
    private static final String KEY_ALIAS = "factorylive_session_aes_v1";
    private static final String RECORD = "session";
    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("factorylive_secure_session", Context.MODE_PRIVATE);
    }
    private KeyStore keyStore() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        return keys;
    }
    private SecretKey key(boolean create) throws Exception {
        KeyStore keys = keyStore();
        if (keys.containsAlias(KEY_ALIAS)) return (SecretKey) keys.getKey(KEY_ALIAS, null);
        if (!create) throw new IllegalStateException("Session key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }

    @PluginMethod public synchronized void read(PluginCall call) {
        JSObject result = new JSObject();
        String record = prefs().getString(RECORD, null);
        if (record == null) { call.resolve(result); return; }
        try {
            String[] parts = record.split(":", 2);
            if (parts.length != 2) throw new IllegalStateException("Invalid encrypted session");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false),
                new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            String value = new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
            result.put("value", value);
            call.resolve(result);
        } catch (Exception error) {
            // Never invent a session or retain a damaged token.
            prefs().edit().remove(RECORD).commit();
            call.reject("Saved session unavailable. Please sign in again.");
        }
    }
    @PluginMethod public synchronized void write(PluginCall call) {
        String value = call.getString("value");
        if (value == null || value.isEmpty()) { call.reject("Missing session"); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            String record = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" +
                Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            // Wait until the record is written before reporting a remembered login.
            if (!prefs().edit().putString(RECORD, record).commit()) throw new IllegalStateException("Save failed");
            call.resolve();
        } catch (Exception error) { call.reject("Could not save remembered session"); }
    }
    @PluginMethod public synchronized void clear(PluginCall call) {
        // Destroying the encryption key invalidates even a leftover encrypted record.
        boolean keyDeleted = false;
        try { KeyStore keys = keyStore(); keys.deleteEntry(KEY_ALIAS); keyDeleted = true; } catch (Exception ignored) {}
        boolean removed = prefs().edit().remove(RECORD).commit();
        if (removed || keyDeleted) call.resolve();
        else call.reject("Could not clear saved session");
    }
}
