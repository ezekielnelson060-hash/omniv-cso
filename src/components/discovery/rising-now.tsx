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

function formatUpdated(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const mins = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (mins < 1) return "Just updated";
  if (mins < 60) return `Updated ${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `Updated ${hrs}h ago`;
  return "Updated today";
}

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
  return [...topics.slice(shift), ...topics.slice(0, shift)].map((t, i, arr) => ({
    ...t,
    momentum: Math.max(0.12, 1 - i / Math.max(1, arr.length - 1) * 0.75),
  }));
}

export function RisingNow({ publications = [] }: Props) {
  const [topics, setTopics] = useState<RisingTopic[] | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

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
        setUpdatedAt(
          typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString()
        );
        return;
      }
    } catch {
      /* fall through */
    }

    const local = fromLocal();
    setTopics(shouldShowRising(local) ? rotateIfFlat(local) : []);
    setUpdatedAt(new Date().toISOString());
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
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          Rising now
        </p>
        <div className="mt-1 h-px w-full bg-white/[0.06]" />
        <ul className="mt-3 space-y-2">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="h-9 animate-pulse rounded-xl bg-white/[0.04]"
            />
          ))}
        </ul>
      </section>
    );
  }

  if (!topics.length) return null;

  const updatedLabel = formatUpdated(updatedAt);

  return (
    <section>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Rising now
          </p>
          <p className="mt-0.5 text-[12px] text-zinc-600">
            Topics gaining attention
            {updatedLabel ? (
              <span className="text-zinc-600"> · {updatedLabel}</span>
            ) : null}
          </p>
        </div>
        <Link
          href="/explore"
          className="shrink-0 text-[12px] font-medium text-omniv-gold"
        >
          Explore
        </Link>
      </div>
      <div className="mt-1.5 h-px w-full bg-white/[0.06]" />

      <ol className="mt-2.5 space-y-0.5">
        {topics.map((t, i) => (
          <li key={t.key}>
            <Link
              href={`/explore?interest=${encodeURIComponent(t.label)}`}
              className="group flex items-center gap-3 rounded-xl px-1.5 py-2 transition hover:bg-white/[0.04]"
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                  i === 0
                    ? "bg-omniv-gold text-black"
                    : i < 3
                      ? "bg-white/[0.08] text-white"
                      : "bg-transparent text-zinc-600"
                }`}
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-zinc-100 group-hover:text-white">
                  {t.label || humanizeTopic(t.key)}
                </span>
                <span className="mt-1 flex h-1 max-w-[120px] overflow-hidden rounded-full bg-white/[0.06]">
                  <span
                    className="h-full rounded-full bg-omniv-gold/70 transition-all duration-500"
                    style={{
                      width: `${Math.round(t.momentum * 100)}%`,
                    }}
                  />
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-zinc-600 group-hover:text-zinc-400">
                →
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
