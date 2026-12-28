package com.campersitestemp

import android.speech.tts.TextToSpeech
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise
import java.util.Locale

class CockpitTTSModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext), TextToSpeech.OnInitListener {
    private var tts: TextToSpeech? = null
    private var isReady = false
    private var pendingSpeech: String? = null
    private var pendingUrgent: Boolean = false

    init {
        tts = TextToSpeech(reactContext, this)
    }

    override fun getName(): String {
        return "CockpitTTS"
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val result = tts?.setLanguage(Locale("es", "ES"))
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts?.setLanguage(Locale.getDefault())
            }
            tts?.setSpeechRate(1.05f)
            tts?.setPitch(1.0f)
            isReady = true

            pendingSpeech?.let { text ->
                val queueMode = if (pendingUrgent) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                tts?.speak(text, queueMode, null, "cockpit_init_utterance")
                pendingSpeech = null
                pendingUrgent = false
            }
        }
    }

    @ReactMethod
    fun speak(text: String, urgent: Boolean = false, promise: Promise?) {
        val queueMode = if (urgent) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        if (tts != null && isReady) {
            tts?.speak(text, queueMode, null, "cockpit_utterance_${System.currentTimeMillis()}")
            promise?.resolve(true)
        } else {
            pendingSpeech = text
            pendingUrgent = urgent
            promise?.resolve(false)
        }
    }

    @ReactMethod
    fun stop(promise: Promise?) {
        tts?.stop()
        pendingSpeech = null
        pendingUrgent = false
        promise?.resolve(true)
    }

    override fun onCatalystInstanceDestroy() {
        super.onCatalystInstanceDestroy()
        tts?.stop()
        tts?.shutdown()
        tts = null
        isReady = false
    }
}
