import { useEffect, useState, type FC, type RefObject } from 'react';
import { Button } from '../controls/Button/Button';
import styles from './FilePreview.module.scss';

const timestamp = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export const PlaybackControls: FC<{ mediaRef: RefObject<HTMLMediaElement | null> }> = ({
  mediaRef,
}) => {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [playError, setPlayError] = useState(false);

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;
    const controller = new AbortController();
    const listen = (event: string, fn: () => void) =>
      media.addEventListener(event, fn, { signal: controller.signal });
    const syncDuration = () => setDuration(Number.isFinite(media.duration) ? media.duration : 0);
    syncDuration();
    listen('durationchange', syncDuration);
    listen('timeupdate', () => setTime(media.currentTime));
    listen('play', () => {
      setPlaying(true);
      setPlayError(false);
    });
    listen('pause', () => setPlaying(false));
    listen('ended', () => setPlaying(false));
    listen('volumechange', () => setVolume(media.volume));
    return () => controller.abort();
  }, [mediaRef]);
  const toggle = () => {
    const media = mediaRef.current;
    if (!media) return;
    if (!media.paused) media.pause();
    else
      void media.play().catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setPlayError(true);
      });
  };
  return (
    <>
      <div className={styles.playbackControls} role="group" aria-label="Playback controls">
        <Button size="xs" onClick={toggle}>
          {playing ? 'Pause' : 'Play'}
        </Button>
        <input
          className={styles.seek}
          aria-label="Seek"
          aria-valuetext={`${timestamp(time)} of ${timestamp(duration)}`}
          type="range"
          min={0}
          max={duration}
          step="any"
          disabled={!duration}
          value={time}
          onChange={({ currentTarget }) => {
            if (!mediaRef.current) return;
            mediaRef.current.currentTime = currentTarget.valueAsNumber;
            setTime(mediaRef.current.currentTime);
          }}
        />
        <span>
          {timestamp(time)} / {timestamp(duration)}
        </span>
        <label>
          Volume{' '}
          <input
            className={styles.volume}
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={({ currentTarget }) => {
              if (!mediaRef.current) return;
              mediaRef.current.volume = currentTarget.valueAsNumber;
              setVolume(mediaRef.current.volume);
            }}
          />
        </label>
      </div>
      {playError && <div role="alert">Could not start playback.</div>}
    </>
  );
};
