"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from "react";
import { PauseIcon, PlayIcon } from "lucide-react";
import { flushSync } from "react-dom";
import { cn } from "#ui/aui/lib/utils.ts";
import { field, inkButton, mono, paper } from "./surfaces.tsx";
import { canPreload } from "../utils/href.ts";

export interface AudioPlayerProps extends Omit<
  ComponentProps<"div">,
  "children"
> {
  src: string;
  title?: string | undefined;
  artwork?: string | undefined;
  durationMs?: number | undefined;
  /**
   * Origins this player may fetch from before the user presses play. A
   * remote `src` from another origin loads only on play, and its artwork or
   * poster is not shown. Same-page paths, `blob:` URLs and `data:` image,
   * audio or video URLs always load.
   */
  mediaOrigins?: readonly string[] | undefined;
}

export interface VideoPlayerProps extends Omit<
  ComponentProps<"div">,
  "children"
> {
  src: string;
  poster?: string | undefined;
  title?: string | undefined;
  ratio?: "16:9" | "4:3" | "1:1" | "9:16" | "auto" | undefined;
  durationMs?: number | undefined;
  /**
   * Origins this player may fetch from before the user presses play. A
   * remote `src` from another origin loads only on play, and its artwork or
   * poster is not shown. Same-page paths, `blob:` URLs and `data:` image,
   * audio or video URLs always load.
   */
  mediaOrigins?: readonly string[] | undefined;
}

function formatDuration(seconds: number): string {
  const wholeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(wholeSeconds / 60);
  const remainingSeconds = wholeSeconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

function useDeferredSource(
  mediaRef: RefObject<HTMLMediaElement | null>,
  src: string,
  mediaOrigins: readonly string[] | undefined,
) {
  const preload = canPreload(src, mediaOrigins);
  const [armedSrc, setArmedSrc] = useState<string | undefined>(undefined);
  if (armedSrc !== undefined && armedSrc !== src) setArmedSrc(undefined);
  const armed = preload || armedSrc === src;
  const wasArmed = useRef(armed);

  // `arm` sets the attribute outside React, and removing `src` leaves the
  // element playing what it loaded, so reset it when the source is held.
  useEffect(() => {
    const media = mediaRef.current;
    if (media && !armed && (wasArmed.current || media.hasAttribute("src"))) {
      media.removeAttribute("src");
      media.load();
    }
    wasArmed.current = armed;
  }, [mediaRef, src, armed]);

  return {
    preload,
    armed,
    arm: () => {
      const media = mediaRef.current;
      if (!media || armed) return;
      media.src = src;
      setArmedSrc(src);
    },
  };
}

function useMediaDuration(
  mediaRef: RefObject<HTMLMediaElement | null>,
  src: string,
  durationMs?: number | undefined,
) {
  const [metadata, setMetadata] = useState<{ src: string; duration?: number }>({
    src,
  });

  // A server-rendered media element can load metadata before hydration attaches onLoadedMetadata.
  useEffect(() => {
    const media = mediaRef.current;
    if (!media || media.readyState < HTMLMediaElement.HAVE_METADATA) return;
    if (Number.isFinite(media.duration) && media.duration >= 0) {
      setMetadata({ src, duration: media.duration });
    }
  }, [mediaRef, src]);
  const fallbackDuration =
    durationMs !== undefined && Number.isFinite(durationMs)
      ? Math.max(0, durationMs / 1000)
      : undefined;

  return {
    duration:
      metadata.src === src
        ? (metadata.duration ?? fallbackDuration)
        : fallbackDuration,
    setDurationFromMetadata: (duration: number) => {
      if (Number.isFinite(duration) && duration >= 0) {
        setMetadata({ src, duration });
      }
    },
  };
}

export function AudioPlayer({
  src,
  title,
  artwork,
  durationMs,
  mediaOrigins,
  className,
  ...props
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const source = useDeferredSource(audioRef, src, mediaOrigins);
  const [playback, setPlayback] = useState({
    src,
    currentTime: 0,
    playing: false,
    hasError: false,
  });
  const { duration, setDurationFromMetadata } = useMediaDuration(
    audioRef,
    src,
    durationMs,
  );
  const playbackState =
    playback.src === src
      ? playback
      : { src, currentTime: 0, playing: false, hasError: false };
  const { currentTime, playing, hasError } = playbackState;
  const update = (patch: Partial<Omit<typeof playback, "src">>) =>
    setPlayback((current) => ({
      ...(current.src === src
        ? current
        : { src, currentTime: 0, playing: false, hasError: false }),
      ...patch,
    }));
  const displayTitle = title ?? "Audio";
  const playbackLabel = title ? ` ${title}` : " audio";
  const durationLabel =
    duration === undefined ? "--:--" : formatDuration(duration);

  useEffect(() => {
    if (audioRef.current?.error) {
      setPlayback({ src, currentTime: 0, playing: false, hasError: true });
    }
  }, [src]);

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || hasError) return;

    if (playing) {
      audio.pause();
      update({ playing: false });
      return;
    }

    source.arm();
    void audio.play().then(
      () => update({ playing: true }),
      () =>
        update(
          audio.error ? { hasError: true, playing: false } : { playing: false },
        ),
    );
  };

  return (
    <div
      data-slot="audio-player"
      className={cn(
        paper,
        "sf:flex sf:w-full sf:max-w-md sf:items-center sf:gap-3 sf:rounded-2xl sf:p-3",
        className,
      )}
      {...props}
    >
      {canPreload(artwork, mediaOrigins) ? (
        // A picture wrapper marks a deliberate native img for the Next.js lint, because
        // next/image needs per-host config for runtime URLs and only exists in Next.js.
        <picture className="sf:contents">
          <img
            src={artwork}
            alt=""
            className="sf:size-10 sf:shrink-0 sf:rounded-lg sf:object-cover"
          />
        </picture>
      ) : null}
      <button
        type="button"
        aria-label={`${playing ? "Pause" : "Play"}${playbackLabel}`}
        disabled={hasError}
        onClick={togglePlayback}
        className={cn(
          inkButton,
          "sf:flex sf:size-9 sf:shrink-0 sf:items-center sf:justify-center sf:rounded-full sf:disabled:cursor-default sf:disabled:opacity-40",
        )}
      >
        {playing ? (
          <PauseIcon aria-hidden className="sf:size-4" />
        ) : (
          <PlayIcon aria-hidden className="sf:ml-0.5 sf:size-4" />
        )}
      </button>
      <div className="sf:flex sf:min-w-0 sf:grow sf:basis-16 sf:flex-col sf:gap-1.5">
        <span className="sf:truncate sf:text-[13.5px] sf:font-medium">
          {displayTitle}
        </span>
        <input
          type="range"
          min={0}
          max={duration ?? 0}
          step={0.1}
          value={Math.min(currentTime, duration ?? 0)}
          aria-label="Seek"
          aria-valuetext={`${formatDuration(currentTime)} of ${durationLabel}`}
          disabled={hasError}
          onChange={(event) => {
            const nextTime = Number(event.currentTarget.value);
            if (!Number.isFinite(nextTime)) return;
            const resolvedTime = Math.min(nextTime, duration ?? nextTime);
            if (audioRef.current) audioRef.current.currentTime = resolvedTime;
            update({ currentTime: resolvedTime });
          }}
          className="sf:accent-foreground sf:w-full"
        />
      </div>
      <span className={cn(mono, "sf:text-muted-foreground sf:tabular-nums")}>
        {formatDuration(currentTime)}&nbsp;/ {durationLabel}
      </span>
      <audio
        ref={audioRef}
        src={source.preload ? src : undefined}
        preload={source.preload ? "metadata" : "none"}
        className="sf:hidden"
        onLoadedMetadata={(event) => {
          setDurationFromMetadata(event.currentTarget.duration);
        }}
        onTimeUpdate={(event) =>
          update({ currentTime: event.currentTarget.currentTime })
        }
        onPlay={() => update({ playing: true })}
        onPause={() => update({ playing: false })}
        onError={() => update({ hasError: true, playing: false })}
      />
      {hasError ? (
        <span role="alert" className="sf:text-muted-foreground sf:text-xs">
          Can&apos;t play this audio
        </span>
      ) : null}
    </div>
  );
}

export function VideoPlayer({
  src,
  poster,
  title,
  ratio = "16:9",
  durationMs,
  mediaOrigins,
  className,
  ...props
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const source = useDeferredSource(videoRef, src, mediaOrigins);
  const { duration, setDurationFromMetadata } = useMediaDuration(
    videoRef,
    src,
    durationMs,
  );
  const ratioClassName =
    ratio === "1:1"
      ? "sf:aspect-square"
      : ratio === "4:3"
        ? "sf:aspect-[4/3]"
        : ratio === "16:9"
          ? "sf:aspect-video"
          : ratio === "9:16"
            ? "sf:aspect-[9/16]"
            : undefined;

  return (
    <div
      data-slot="video-player"
      className={cn("sf:flex sf:w-full sf:max-w-xl sf:flex-col sf:gap-2", className)}
      {...props}
    >
      <div
        className={cn(
          field,
          "sf:relative sf:overflow-hidden sf:rounded-xl",
          ratioClassName,
        )}
      >
        <video
          ref={videoRef}
          src={source.preload ? src : undefined}
          poster={canPreload(poster, mediaOrigins) ? poster : undefined}
          controls={source.armed}
          playsInline
          preload={source.preload ? "metadata" : "none"}
          aria-label={title ?? "Video"}
          className={cn(
            "sf:block sf:max-w-full",
            ratio !== "auto" && "sf:h-full sf:w-full sf:object-contain",
          )}
          onLoadedMetadata={(event) => {
            setDurationFromMetadata(event.currentTarget.duration);
          }}
        />
        {source.armed ? null : (
          <button
            type="button"
            aria-label={`Play ${title ?? "video"}`}
            onClick={() => {
              flushSync(() => source.arm());
              videoRef.current?.focus();
              void videoRef.current?.play().catch(() => {});
            }}
            className="sf:absolute sf:inset-0 sf:flex sf:items-center sf:justify-center"
          >
            <span
              className={cn(
                inkButton,
                "sf:flex sf:size-11 sf:items-center sf:justify-center sf:rounded-full",
              )}
            >
              <PlayIcon aria-hidden className="sf:ml-0.5 sf:size-5" />
            </span>
          </button>
        )}
      </div>
      {(title || duration !== undefined) && (
        <div className="sf:flex sf:min-w-0 sf:items-center sf:gap-2 sf:px-1">
          {title ? (
            <span className="sf:min-w-0 sf:flex-1 sf:truncate sf:text-[13.5px] sf:font-medium">
              {title}
            </span>
          ) : null}
          {duration !== undefined ? (
            <span
              className={cn(
                mono,
                "sf:text-muted-foreground sf:shrink-0 sf:tabular-nums",
              )}
            >
              {formatDuration(duration)}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
