import { useRef, type FC } from 'react';
import { PlaybackControls } from './PlaybackControls';
import { ZoomableMedia } from '../ImageViewer/ZoomableImage';

/** One video element owns playback. Only its picture moves; transport controls never do. */
export const VideoPreview: FC<{ src: string; name: string; onError: () => void }> = ({
  src,
  name,
  onError,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  return (
    <>
      <ZoomableMedia src={src} alt={name} videoRef={videoRef} autoFocus onError={onError} />
      <PlaybackControls mediaRef={videoRef} />
    </>
  );
};
