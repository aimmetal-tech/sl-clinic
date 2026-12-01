import logging
import time

from signclinic.config import Settings
from signclinic.correction.interfaces import Corrector, MockCorrector
from signclinic.db.store import Store
from signclinic.recognition.interfaces import Recognizer
from signclinic.recognition.mock import MockRecognizer

logger = logging.getLogger(__name__)


def process_one(store: Store, recognizer: Recognizer, corrector: Corrector):
    job = store.claim()
    if job is None:
        return False
    clip_id, sample = job
    try:
        recognized = recognizer.recognize(sample)
        store.update_clip(
            clip_id,
            status="correcting",
            raw_text=recognized.raw_text,
            review_flags=list(recognized.review_flags),
        )
        try:
            corrected = corrector.correct(recognized)
            text = corrected.corrected_text
            flags = list(dict.fromkeys((*recognized.review_flags, *corrected.review_flags)))
        except Exception:
            logger.exception("Correction failed for clip %s", clip_id)
            text = recognized.raw_text
            flags = list(dict.fromkeys((*recognized.review_flags, "correction_failed")))
        store.update_clip(clip_id, status="completed", corrected_text=text, review_flags=flags)
    except Exception:
        logger.exception("Recognition failed for clip %s", clip_id)
        store.update_clip(clip_id, status="failed", error="识别处理失败，请重新录制")
    return True


def main():
    logging.basicConfig(level=logging.INFO)
    settings = Settings()
    settings.check_pipeline()
    store = Store(settings.database_url)
    try:
        with store.worker_lock():
            logger.info("Mock worker ready; no external model is called")
            while True:
                if not process_one(store, MockRecognizer(), MockCorrector()):
                    time.sleep(settings.poll_seconds)
    except KeyboardInterrupt:
        logger.info("Worker stopped")
    finally:
        store.close()


if __name__ == "__main__":
    main()
