"use client";

import { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import { PublicationCard } from "@/components/discovery/publication-card";
import { RecommendationReason } from "@/components/discovery/recommendation-reason";
import {
  PUBLICATION_LABELS,
  publicationPath,
  entityPath,
  type Publication,
} from "@/lib/discovery/types";
import { SEED_ENTITIES } from "@/lib/discovery/seed";
import { coverFor } from "@/lib/discovery/seed-covers";
import {
  moreLikeThis,
  lessLikeThis,
  recommendationReason,
} from "@/lib/discovery/recommend";
import { readInterests } from "@/lib/discovery/interests";
import { rankPublications } from "@/lib/discovery/rank";
import { RisingNow } from "@/components/discovery/rising-now";
import { humanizeTopic } from "@/lib/discovery/rising-topics";
import {
  readActiveAccount,
  onAccountSwitch,
} from "@/lib/discovery/active-account";
import { entityMedia } from "@/lib/discovery/entity-media";

type Props = {
  publications: Publication[];
  firstName?: string;
};

function shuffle<T>(arr: T[], salt = 0): T[] {
  const a = [...arr];
  let s = (salt * 1103515245 + 12345) >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function firstToken(name: string | null | undefined): string | null {
  const s = (name || "").trim();
  if (!s) return null;
  return s.split(/\s+/)[0] || s;
}

function readMins(pub: Publication) {
  const body =
    (pub as Publication & { body?: string }).body || pub.summary || "";
  const words = body.split(/\s+/).filter(Boolean).length;
  const m = Math.max(3, Math.min(18, Math.round(words / 180) || 6));
  return `${m} min`;
}

function primaryTopic(pub: Publication): string {
  const t = (pub.tags || []).find((x) => x && x.length > 2);
  if (t) return humanizeTopic(t);
  if (pub.category) return humanizeTopic(pub.category);
  return PUBLICATION_LABELS[pub.type] || "Discovery";
}

function StreamFeedback({ pub }: { pub: Publication }) {
  const [tick, setTick] = useState(0);
  const interests = useMemo(() => {
    void tick;
    try {
      return readInterests();
    } catch {
      return [];
    }
  }, [tick]);
  const reason = recommendationReason(pub, "for-you", interests);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-0.5">
      {reason ? (
        <RecommendationReason reason={reason} />
      ) : (
        <span className="text-[11px] font-medium text-zinc-500">
          Why am I seeing this?
        </span>
      )}
      <span className="text-[11px] text-zinc-700" aria-hidden>
        ·
      </span>
      <button
        type="button"
        onClick={() => {
          moreLikeThis(pub);
          setTick((n) => n + 1);
        }}
        className="text-[11px] font-medium text-zinc-400 hover:text-omniv-gold"
      >
        More like this
      </button>
      <span className="text-[11px] text-zinc-700" aria-hidden>
        ·
      </span>
      <button
        type="button"
        onClick={() => {
          lessLikeThis(pub);
          setTick((n) => n + 1);
        }}
        className="text-[11px] font-medium text-zinc-500 hover:text-zinc-300"
      >
        Less
      </button>
    </div>
  );
}

export function HomeDiscoverySurface({ publications, firstName }: Props) {
  const [salt, setSalt] = useState(0);
  const [followSlugs, setFollowSlugs] = useState<string[]>([]);
  const [displayName, setDisplayName] = useState<string | null>(
    firstName?.trim() || null
  );

  useEffect(() => {
    setSalt(Date.now() % 997);

    const applyName = () => {
      const active = readActiveAccount();
      const fromActive = firstToken(active?.name);
      if (fromActive) {
        setDisplayName(fromActive);
        return;
      }
      setDisplayName(firstName?.trim() || null);
    };
    applyName();
    const off = onAccountSwitch(() => applyName());

    (async () => {
      try {
        const res = await fetch("/api/discovery/follow");
        const data = await res.json();
        if (Array.isArray(data.follows)) {
          setFollowSlugs(
            data.follows
              .map((f: { slug?: string; name?: string }) =>
                String(f.slug || f.name || "").toLowerCase()
              )
              .filter(Boolean)
          );
        }
      } catch {
        /* guest */
      }
    })();

    return off;
  }, [firstName]);

  const interests = useMemo(() => {
    try {
      return readInterests();
    } catch {
      return [] as string[];
    }
  }, [salt]);

  const pool = useMemo(() => {
    const ranked = rankPublications(
      publications.filter((p) => p.slug),
      {
        interests,
        followedPublisherNames: followSlugs,
        followedPublisherIds: followSlugs,
      },
      80
    );
    if (ranked.length > 4 && salt % 3 === 1) {
      const head = ranked.slice(0, 4);
      const rest = ranked.slice(4);
      return [...rest.slice(0, 2), ...head, ...rest.slice(2)];
    }
    return ranked;
  }, [publications, interests, followSlugs, salt]);

  const featured = pool[0] || null;
  const threadTopic = featured ? primaryTopic(featured) : "Discovery";

  const threadPubs = useMemo(() => {
    if (!featured) return [];
    const topic = threadTopic.toLowerCase();
    const related = pool.filter((p) => {
      if (p.id === featured.id) return false;
      const hay = [...(p.tags || []), p.category || "", p.type]
        .join(" ")
        .toLowerCase();
      return topic
        .split(/\s+/)
        .some((w) => w.length > 2 && hay.includes(w.slice(0, 5)));
    });
    return (related.length ? related : pool.slice(1)).slice(0, 6);
  }, [pool, featured, threadTopic]);

  const thenEntities = useMemo(() => {
    const shuffled = shuffle(SEED_ENTITIES, salt + 7);
    const topic = threadTopic.toLowerCase();
    const matched = shuffled.filter((e) => {
      const hay = `${e.name} ${e.type} ${e.tagline || ""} ${(e.tags || []).join(" ")}`.toLowerCase();
      return topic
        .split(/\s+/)
        .some((w) => w.length > 2 && hay.includes(w.slice(0, 4)));
    });
    return (matched.length >= 2 ? matched : shuffled).slice(0, 4);
  }, [threadTopic, salt]);

  const moreStream = useMemo(() => pool.slice(1, 25), [pool]);

  const followedPubs = useMemo(() => {
    if (!followSlugs.length) return [];
    return pool.filter((p) => {
      const slug = (
        (p as Publication & { publisherSlug?: string }).publisherSlug ||
        p.publisherName ||
        ""
      ).toLowerCase();
      const id = (p.publisherId || "").toLowerCase();
      return followSlugs.some(
        (f) =>
          (slug && (slug.includes(f) || f.includes(slug))) || (id && id === f)
      );
    });
  }, [pool, followSlugs]);

  const featuredCover = featured
    ? featured.coverUrl || coverFor(featured.slug) || ""
    : "";

  return (
    <div className="space-y-7">
      <div>
        <p className="text-[15px] text-zinc-400">
          {greeting()}
          {displayName ? (
            <>
              , <span className="text-white">{displayName}</span>.
            </>
          ) : (
            "."
          )}
        </p>
      </div>

      <section>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          Discover what's moving
        </p>
        <div className="mt-1 h-px w-full bg-white/[0.06]" />

        {featured && (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/explore?interest=${encodeURIComponent(threadTopic)}`}
                className="inline-flex items-center gap-2 rounded-full bg-white/[0.05] px-3.5 py-1.5 text-[12px] font-medium text-zinc-200 ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-white"
              >
                {threadTopic}
                <span className="text-zinc-500">→</span>
              </Link>
              <p className="text-[12px] text-zinc-500">
                {Math.min(pool.length, 12)} things worth knowing
              </p>
            </div>

            <Link
              href={publicationPath(featured)}
              className="group block overflow-hidden rounded-2xl bg-[#0c0c0c] ring-1 ring-white/[0.07] transition hover:ring-omniv-gold/30"
            >
              <div className="relative aspect-[16/9] max-h-[220px] overflow-hidden sm:max-h-[260px]">
                {featuredCover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={featuredCover}
                    alt=""
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-zinc-700 via-zinc-900 to-black" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/10" />
                <div className="absolute inset-x-0 bottom-0 p-3.5 sm:p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-white/80">
                    {PUBLICATION_LABELS[featured.type] || featured.type}
                  </p>
                  <h2 className="mt-1 text-[17px] font-semibold leading-snug text-white sm:text-[19px]">
                    {featured.title}
                  </h2>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-zinc-300">
                    <span className="font-semibold text-white">
                      {featured.publisherName || "Publisher"}
                    </span>
                    <span className="text-zinc-500">·</span>
                    <span>{readMins(featured)}</span>
                  </p>
                </div>
              </div>
            </Link>

            <StreamFeedback pub={featured} />
          </div>
        )}
      </section>

      {threadPubs.length > 0 && (
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            {threadTopic}
          </p>
          <div className="mt-1 h-px w-full bg-white/[0.06]" />
          <div className="mt-3 space-y-2">
            {threadPubs.slice(0, 3).map((p) => {
              const thumb =
                (p as Publication & { coverUrl?: string }).coverUrl ||
                coverFor(p.slug);
              return (
                <Link
                  key={p.id}
                  href={publicationPath(p)}
                  className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-2.5 ring-1 ring-white/[0.06] transition hover:bg-white/[0.05]"
                >
                  <div className="relative h-14 w-[4.5rem] shrink-0 overflow-hidden rounded-xl bg-zinc-900">
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumb}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-zinc-700 to-zinc-950" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                      {PUBLICATION_LABELS[p.type] || p.type}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[14px] font-medium leading-snug text-white">
                      {p.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                      {p.publisherName || "Publisher"}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
          Then there's this
        </p>
        <div className="mt-1 h-px w-full bg-white/[0.06]" />
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {thenEntities.map((e) => {
            const { avatarUrl } = entityMedia(e);
            return (
              <Link
                key={e.id}
                href={entityPath(e)}
                className="flex items-center gap-2.5 rounded-2xl bg-white/[0.03] p-2.5 ring-1 ring-white/[0.06] transition hover:bg-white/[0.05]"
              >
                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-zinc-800 ring-1 ring-white/10">
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-[13px] font-semibold text-omniv-gold">
                      {e.name.charAt(0)}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    {e.type}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] font-medium text-white">
                    {e.name}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <RisingNow publications={pool} />

      {followedPubs.length > 0 && (
        <section>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            From people you follow
          </p>
          <div className="mt-1 h-px w-full bg-white/[0.06]" />
          <div className="mt-3 space-y-3">
            {followedPubs.slice(0, 4).map((p) => (
              <div key={`f-${p.id}`}>
                <PublicationCard pub={p} />
                <StreamFeedback pub={p} />
              </div>
            ))}
          </div>
        </section>
      )}

      {moreStream.length > 0 && (
        <section className="space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            More to discover
          </p>
          <div className="h-px w-full bg-white/[0.06]" />
          {moreStream.map((p) => (
            <div key={p.id}>
              <PublicationCard pub={p} />
              <StreamFeedback pub={p} />
            </div>
          ))}
          <div className="mt-4 rounded-2xl bg-white/[0.03] px-5 py-7 text-center ring-1 ring-white/[0.06]">
            <p className="text-[15px] font-medium text-white">
              Looking for something specific?
            </p>
            <Link
              href="/explore"
              className="mt-4 inline-flex h-11 items-center rounded-full bg-omniv-gold px-6 text-[14px] font-semibold text-black"
            >
              Open Explore
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
