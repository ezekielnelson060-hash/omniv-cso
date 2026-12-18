"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import type { RisingTopic } from "@/lib/discovery/rising-topics";
import {
  rankRisingTopics,
  shouldShowRising,
  humanizeTopic,
} from "@/lib/discovery/rising-topics";
import type { Publication } from "@/lib/discovery/types";
import { getRecentSignals } from "@/lib/discovery/signals";

type Props = {
  /** Fallback when API is slow/empty — scored client-side from feed pool */
  publications?: Publication[];
};

/** When scores are nearly flat, rotate order by hour so the list doesn't feel frozen. */
function rotateIfFlat(topics: RisingTopic[]): RisingTopic[] {
  if (topics.length < 3) return topics;
  const top = topics[0]!.score;
  const bottom = topics[topics.length - 1]!.score;
  const spread = top - bottom;
  if (spread > top * 0.12) return topics;
  const hour = new Date().getHours();
  const shift = hour % topics.length;
  if (shift === 0) return topics;
  return [...topics.slice(shift), ...topics.slice(0, shift)];
}

/** Short social context — network language, not dashboard metrics. */
function contextLine(t: RisingTopic, index: number): string {
  if (t.source === "signals" || t.source === "mixed") {
    if (index === 0) return "People are opening this right now";
    if (index < 3) return "Getting more opens and saves";
    return "Circulating on Omniv";
  }
  if (index === 0) return "Trending across the network";
  if (index < 3) return "Rising in discovery";
  return "Showing up more in the feed";
}

export function RisingNow({ publications = [] }: Props) {
  const [topics, setTopics] = useState<RisingTopic[] | null>(null);

  const load = useCallback(async () => {
    function fromLocal(): RisingTopic[] {
      const momentum: Record<string, number> = {};
      const since = Date.now() - 72 * 3_600_000;
      for (const e of getRecentSignals(200)) {
        if (e.at < since) continue;
        if (e.kind === "skip") continue;
        const ageHours = Math.max(0, (Date.now() - e.at) / 3_600_000);
        const recency = Math.exp(-ageHours / 36);
        const base =
          e.kind === "save" || e.kind === "follow"
            ? 1.1
            : e.kind === "open" || e.kind === "complete"
              ? 0.45
              : 0.25;
        for (const t of e.tags || []) {
          const key = String(t).toLowerCase().trim();
          if (key.length < 3) continue;
          momentum[key] = (momentum[key] || 0) + base * recency;
        }
      }
      return rankRisingTopics(
        publications.map((p) => ({
          tags: p.tags,
          category: p.category,
          heat: p.heat,
          publishedAt: p.publishedAt,
        })),
        momentum,
        6
      );
    }

    try {
      const res = await fetch("/api/discovery/rising", {
        cache: "no-store",
      });
      const data = await res.json();
      const apiTopics = Array.isArray(data.topics)
        ? (data.topics as RisingTopic[])
        : [];
      if (apiTopics.length >= 2) {
        setTopics(rotateIfFlat(apiTopics));
        return;
      }
    } catch {
      /* fall through */
    }

    const local = fromLocal();
    setTopics(shouldShowRising(local) ? rotateIfFlat(local) : []);
  }, [publications]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 3 * 60_000);

    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  if (topics === null) {
    return (
      <section aria-busy="true">
        <p className="text-[13px] font-semibold text-white">Trending on Omniv</p>
        <ul className="mt-3 space-y-3">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="h-11 animate-pulse rounded-lg bg-white/[0.04]"
            />
          ))}
        </ul>
      </section>
    );
  }

  if (!topics.length) return null;

  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <p className="text-[15px] font-semibold text-white">Trending on Omniv</p>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            What people are exploring right now
          </p>
        </div>
        <Link
          href="/explore"
          className="shrink-0 text-[13px] font-medium text-omniv-gold"
        >
          Show more
        </Link>
      </div>

      <ol className="mt-3">
        {topics.map((t, i) => (
          <li key={t.key}>
            <Link
              href={`/explore?interest=${encodeURIComponent(t.label)}`}
              className="group flex gap-3 rounded-xl px-1 py-2.5 transition hover:bg-white/[0.03]"
            >
              <span className="w-4 shrink-0 pt-0.5 text-[13px] font-semibold tabular-nums text-zinc-500">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-zinc-500">
                  {contextLine(t, i)}
                </span>
                <span className="mt-0.5 block truncate text-[15px] font-semibold leading-snug text-zinc-100 group-hover:text-white">
                  {t.label || humanizeTopic(t.key)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
