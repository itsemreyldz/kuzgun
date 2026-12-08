package com.kuzgun.browser.device

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.kuzgun.browser.model.tx
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Fingerprint or face unlock. The master password is sealed with a Keystore key
 * (StrongBox, else the TEE) that works only after a strong biometric, for each use.
 * The screen-lock PIN or pattern never opens it (no DEVICE_CREDENTIAL anywhere), and
 * enrolling a new finger or face destroys the key, so the master password is asked.
 */
class QuickUnlock(private val file: File) {

    val enabled: Boolean get() = file.exists()

    fun available(context: Context): Boolean =
        BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS

    fun forget() {
        file.delete()
        runCatching { keyStore().deleteEntry(ALIAS) }
    }

    /** Seal [password] after a biometric; [done] says whether it was stored. */
    fun seal(activity: FragmentActivity, password: String, done: (Boolean) -> Unit) {
        val cipher = runCatching {
            forget()
            Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, newKey()) }
        }.getOrNull() ?: return done(false)
        ask(activity, cipher) { unlocked ->
            val stored = unlocked != null && runCatching {
                val bytes = password.toByteArray()
                val sealed = unlocked.doFinal(bytes)
                bytes.fill(0)
                file.writeBytes(byteArrayOf(unlocked.iv.size.toByte()) + unlocked.iv + sealed)
            }.isSuccess
            if (!stored) forget()
            done(stored)
        }
    }

    /** The password after a biometric, or `null`: the password field stays. */
    fun open(activity: FragmentActivity, got: (String?) -> Unit) {
        val cipher = try {
            val stored = file.readBytes()
            val iv = stored.copyOfRange(1, 1 + stored[0])
            Cipher.getInstance(TRANSFORMATION).apply {
                init(Cipher.DECRYPT_MODE, keyStore().getKey(ALIAS, null) as SecretKey, GCMParameterSpec(128, iv))
            }
        } catch (_: KeyPermanentlyInvalidatedException) {
            forget() // A finger or face was added since.
            return got(null)
        } catch (_: Exception) {
            forget()
            return got(null)
        }
        ask(activity, cipher) { unlocked ->
            got(
                unlocked?.let {
                    runCatching {
                        val stored = file.readBytes()
                        val plain = it.doFinal(stored.copyOfRange(1 + stored[0], stored.size))
                        String(plain).also { plain.fill(0) }
                    }.getOrNull()
                },
            )
        }
    }

    private fun ask(activity: FragmentActivity, cipher: Cipher, done: (Cipher?) -> Unit) {
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = done(result.cryptoObject?.cipher)
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = done(null)
        }
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("KUZGUN")
            .setSubtitle(tx("Parmak izi veya yüzünüzle doğrulayın"))
            .setAllowedAuthenticators(BIOMETRIC_STRONG)
            .setNegativeButtonText(tx("Ana parolayı kullan"))
            .build()
        BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
            .authenticate(info, BiometricPrompt.CryptoObject(cipher))
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

    private fun newKey(): SecretKey {
        fun generate(strongBox: Boolean): SecretKey {
            val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true)
            // Before Android 11, "required, with no time window" already means a biometric each time.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true)
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply { init(spec.build()) }.generateKey()
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return generate(false)
        return try {
            generate(true)
        } catch (_: StrongBoxUnavailableException) {
            generate(false)
        }
    }

    private companion object {
        const val ALIAS = "kuzgun.quick-unlock"
        const val STORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
