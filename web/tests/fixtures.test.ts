import { describe, expect, it } from 'vitest';
import { mergeClips } from '../src/shared/merge';
import {
  MOCK_CLIP_LIFECYCLE_EVENTS,
  MOCK_CLIPS,
  MOCK_OUT_OF_ORDER_VERSION,
  MOCK_REPLAY_CLIPS,
  MOCK_SNAPSHOT,
} from '../src/shared/mock/fixtures';

describe('standard mock fixtures', () => {
  it('covers every clip status', () => {
    const statuses = new Set(MOCK_CLIPS.map((clip) => clip.status));
    for (const status of ['queued', 'recognizing', 'correcting', 'completed', 'failed'] as const) {
      expect(statuses.has(status), `缺少状态 ${status}`).toBe(true);
    }
  });

  it('covers every review flag the clinician UI must render', () => {
    const flags = new Set(MOCK_CLIPS.flatMap((clip) => clip.reviewFlags));
    const expected = [
      'time',
      'negation',
      'uncertain',
      'low_confidence',
      'out_of_vocab',
      'allergy',
      'medication',
      'correction_failed',
    ];
    for (const flag of expected) {
      expect(flags.has(flag), `缺少标记 ${flag}`).toBe(true);
    }
  });

  it('keeps the snapshot internally consistent', () => {
    const streamIds = new Set(MOCK_SNAPSHOT.streams.map((stream) => stream.streamId));
    expect(MOCK_SNAPSHOT.clips.every((clip) => clip.sessionId === MOCK_SNAPSHOT.sessionId)).toBe(
      true,
    );
    expect(MOCK_SNAPSHOT.clips.every((clip) => streamIds.has(clip.streamId))).toBe(true);
    expect(new Set(MOCK_SNAPSHOT.streams.map((stream) => stream.state))).toEqual(
      new Set(['recording', 'completed', 'interrupted']),
    );
  });

  it('orders snapshot clips by stream and sequence', () => {
    const sorted = [...MOCK_SNAPSHOT.clips].sort(
      (a, b) => a.streamOrder - b.streamOrder || a.sequence - b.sequence,
    );
    expect(MOCK_SNAPSHOT.clips.map((clip) => clip.clipId)).toEqual(
      sorted.map((clip) => clip.clipId),
    );
  });

  it('advances a clip through queued, recognizing, correcting and completed', () => {
    const clips = MOCK_CLIP_LIFECYCLE_EVENTS.flatMap((event) =>
      event.type === 'clip.updated' ? [event.clip] : [],
    );
    expect(clips.map((clip) => clip.status)).toEqual([
      'queued',
      'recognizing',
      'correcting',
      'completed',
    ]);
    expect(clips.map((clip) => clip.version)).toEqual([1, 2, 3, 4]);
    expect(clips.at(-1)).toEqual(MOCK_CLIPS[0]);
  });

  it('keeps the higher version whichever order it arrives in', () => {
    expect(
      mergeClips([MOCK_OUT_OF_ORDER_VERSION.older], [MOCK_OUT_OF_ORDER_VERSION.newer]),
    ).toEqual([MOCK_OUT_OF_ORDER_VERSION.newer]);
    expect(
      mergeClips([MOCK_OUT_OF_ORDER_VERSION.newer], [MOCK_OUT_OF_ORDER_VERSION.older]),
    ).toEqual([MOCK_OUT_OF_ORDER_VERSION.newer]);
  });

  it('keeps replay data read-only and isolated from the live session', () => {
    expect(MOCK_REPLAY_CLIPS.every((clip) => clip.source === 'replay')).toBe(true);
    expect(MOCK_REPLAY_CLIPS.every((clip) => clip.sessionId !== MOCK_SNAPSHOT.sessionId)).toBe(
      true,
    );
  });
});
