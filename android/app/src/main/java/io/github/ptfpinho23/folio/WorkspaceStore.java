package io.github.ptfpinho23.folio;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** One confirmed HTTPS workspace. The Android Keystore key never leaves the device. */
final class WorkspaceStore {
    private static final String ALIAS = "folio.workspace.v1";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String AES_GCM = "AES/GCM/NoPadding";
    private final SharedPreferences prefs;

    WorkspaceStore(Context context) {
        prefs = context.getSharedPreferences("workspace", Context.MODE_PRIVATE);
    }

    String server() {
        return prefs.getString("server", "");
    }

    void forget() {
        prefs.edit().clear().apply();
    }

    void lock(String origin) {
        if (origin.equals(server())) prefs.edit().remove("token").remove("iv").apply();
    }

    private SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
        if (existing != null || !create) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    boolean save(String origin, String token) {
        SharedPreferences.Editor update = prefs.edit().clear().putString("server", origin);
        if (!token.isEmpty()) {
            try {
                Cipher cipher = Cipher.getInstance(AES_GCM);
                cipher.init(Cipher.ENCRYPT_MODE, key(true));
                cipher.updateAAD(origin.getBytes(StandardCharsets.UTF_8));
                byte[] encrypted = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
                update.putString("token", Base64.encodeToString(encrypted, Base64.NO_WRAP));
                update.putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
            } catch (Exception e) {
                // A failed save must never leave the old credential in use.
                save(origin, "");
                return false;
            }
        }
        update.apply();
        return true;
    }

    String restore(String origin) {
        if (!origin.equals(server()) || !prefs.contains("token")) return "";
        try {
            Cipher cipher = Cipher.getInstance(AES_GCM);
            byte[] iv = Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP);
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
            cipher.updateAAD(origin.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = Base64.decode(prefs.getString("token", ""), Base64.NO_WRAP);
            return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
        } catch (Exception e) {
            lock(origin);
            return "";
        }
    }
}
