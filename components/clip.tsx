"use client";

import { useEffect, useRef } from "react";

/**
 * A recording of the app. It is only loaded when somebody gets near it, runs while it is seen, and stops with the tab.
 * On a phone, with saved data or with reduced motion it waits for the person to press play.
 */
export function Clip({ name, poster, label, width, height }: { name: string; poster: string; label: string; width: number; height: number }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const one = video.current!, saves = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    let isSeen = false, isOurs = false;
    const mayStart = !saves && matchMedia("(prefers-reduced-motion: no-preference) and (min-width: 768px)").matches;
    const set = () => { if (isSeen && !document.hidden) { if (mayStart || isOurs) { isOurs = false; if (one.dataset.held !== "yes") void one.play().catch(() => undefined); } } else if (!one.paused) { isOurs = true; one.pause(); } };
    // Somebody who stops it doesn't want it to start again while scrolling.
    const held = () => { if (isSeen && !document.hidden && !one.ended) one.dataset.held = "yes"; }, free = () => { delete one.dataset.held; };
    const watch = new IntersectionObserver(([entry]) => { isSeen = entry!.isIntersecting; set(); }, { threshold: 0.45 }); watch.observe(one);
    document.addEventListener("visibilitychange", set); one.addEventListener("pause", held); one.addEventListener("play", free);
    return () => { watch.disconnect(); document.removeEventListener("visibilitychange", set); one.removeEventListener("pause", held); one.removeEventListener("play", free); };
  }, []);
  return <video ref={video} muted loop playsInline controls preload="none" poster={poster} width={width} height={height} aria-label={label} className="h-auto w-full border border-line bg-paper shadow-sheet"><source src={`/videos/${name}.webm`} type="video/webm" /><source src={`/videos/${name}.mp4`} type="video/mp4" /></video>;
}
