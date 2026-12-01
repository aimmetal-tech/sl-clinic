from signclinic.recognition.interfaces import RecognitionInput, RecognitionResult, Segment

FIXTURES = (
    RecognitionResult("medication_history", "以前用过，最近没有用", None, ("time", "negation")),
    RecognitionResult("allergy_no", "没有药物过敏", None, ("negation",)),
    RecognitionResult("allergy_yes", "有药物过敏", None),
    RecognitionResult("allergy_unknown", "过敏情况不清楚", None, ("uncertain",)),
)


class MockSegmenter:
    def __init__(self, window_ms: int):
        self.window_ms = window_ms
        self.sequence = 0
        self.start_ms = 0
        self.pending = False

    def feed(self, data: bytes, elapsed_ms: int) -> list[Segment]:
        self.pending = self.pending or bool(data)
        if self.pending and elapsed_ms - self.start_ms >= self.window_ms:
            return self.finish(elapsed_ms)
        return []

    def finish(self, elapsed_ms: int) -> list[Segment]:
        if not self.pending:
            return []
        self.sequence += 1
        segment = Segment(self.sequence, self.start_ms, elapsed_ms, "mock", None)
        self.start_ms = elapsed_ms
        self.pending = False
        return [segment]

    def abort(self):
        self.pending = False


class MockRecognizer:
    def recognize(self, sample: RecognitionInput) -> RecognitionResult:
        if sample.source != "mock":
            raise ValueError("MockRecognizer accepts only explicitly labelled mock tasks")
        return FIXTURES[(sample.sequence - 1) % len(FIXTURES)]
