package com.kuzgun.browser.device

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import java.util.Locale

/** One sentence, recognised on the phone itself. Without an on-device recogniser there is no voice: audio never leaves. */
class VoiceInput(private val context: Context) {
    private var recognizer: SpeechRecognizer? = null

    fun available(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

    /** [heard] gets the sentence, or `null` when nothing was understood. Call on the main thread. */
    fun listen(heard: (String?) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !available()) return heard(null)
        stop()
        val mine = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
        recognizer = mine
        mine.setRecognitionListener(object : RecognitionListener {
            override fun onResults(results: Bundle?) {
                heard(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
                stop()
            }

            override fun onError(error: Int) {
                heard(null)
                stop()
            }

            override fun onReadyForSpeech(params: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onRmsChanged(rmsdB: Float) = Unit
            override fun onBufferReceived(buffer: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onPartialResults(partialResults: Bundle?) = Unit
            override fun onEvent(eventType: Int, params: Bundle?) = Unit
        })
        mine.startListening(
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag()),
        )
    }

    fun stop() {
        recognizer?.destroy()
        recognizer = null
    }
}
