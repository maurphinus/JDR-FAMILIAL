"""Transcription locale facultative. Pas de service externe, pas de fichier audio."""
from io import BytesIO
from threading import Lock


class LocalTranscriber:
    def __init__(self, model_size="small", device="cpu"):
        try:
            from faster_whisper import WhisperModel
            from faster_whisper.audio import decode_audio
        except ImportError as exc:
            raise RuntimeError("Installer faster-whisper dans l'environnement du serveur.") from exc
        self.decode_audio = decode_audio
        self.lock = Lock()
        self.model = WhisperModel(
            model_size, device=device,
            compute_type="int8" if device == "cpu" else "float16",
            cpu_threads=4,
        )

    def transcribe(self, audio):
        # Une seule inférence à la fois, mais sans bloquer la table multijoueur.
        with self.lock:
            samples = self.decode_audio(BytesIO(audio), sampling_rate=16000)
            if len(samples) == 0:
                return ""
            if len(samples) > 16000 * 35:
                raise ValueError("Enregistrement trop long (30 secondes maximum).")
            segments, _ = self.model.transcribe(
                samples, language="fr", beam_size=3, vad_filter=True,
                condition_on_previous_text=False,
            )
            return " ".join(segment.text.strip() for segment in segments).strip()[:4000]
