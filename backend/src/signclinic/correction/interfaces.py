from dataclasses import dataclass
from typing import Protocol

from signclinic.recognition.interfaces import RecognitionResult


@dataclass(frozen=True)
class CorrectionResult:
    corrected_text: str
    review_flags: tuple[str, ...] = ()


class Corrector(Protocol):
    def correct(self, recognized: RecognitionResult) -> CorrectionResult: ...


class MockCorrector:
    def correct(self, recognized: RecognitionResult) -> CorrectionResult:
        return CorrectionResult(recognized.raw_text, recognized.review_flags)
