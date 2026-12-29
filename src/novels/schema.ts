import { Effect, Schema } from "effect"

export const CDN_BASE = "https://boxnovela.b-cdn.net"
export const SITE_ORIGIN = "https://novelbin.xyz"

export class InvalidNovelUrlError extends Schema.TaggedError<InvalidNovelUrlError>()("InvalidNovelUrlError", {
  url: Schema.String,
  message: Schema.String
}) {}

export class NovelNotFoundError extends Schema.TaggedError<NovelNotFoundError>()("NovelNotFoundError", {
  slug: Schema.String
}) {}

export class ChapterNotFoundError extends Schema.TaggedError<ChapterNotFoundError>()("ChapterNotFoundError", {
  slug: Schema.String,
  chapterId: Schema.Number
}) {}

export class NovelFetchError extends Schema.TaggedError<NovelFetchError>()("NovelFetchError", {
  url: Schema.String,
  status: Schema.NullOr(Schema.Number),
  retryable: Schema.Boolean,
  message: Schema.String
}) {}

export const RemoteNovelSchema = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  slug: Schema.optionalKey(Schema.NullOr(Schema.String)),
  author: Schema.optionalKey(Schema.NullOr(Schema.String)),
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
  cover: Schema.optionalKey(Schema.NullOr(Schema.String)),
  genres: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)),
  total_chapters: Schema.optionalKey(Schema.NullOr(Schema.Number))
})
export type RemoteNovel = typeof RemoteNovelSchema.Type

export const RemoteChapterEntrySchema = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  tocIndex: Schema.optionalKey(Schema.NullOr(Schema.Number))
})
export type RemoteChapterEntry = typeof RemoteChapterEntrySchema.Type

export const RemoteChapterListSchema = Schema.Array(RemoteChapterEntrySchema)

export const RemoteChapterContentSchema = Schema.Struct({
  id: Schema.Number,
  index: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  title: Schema.String,
  content: Schema.String
})
export type RemoteChapterContent = typeof RemoteChapterContentSchema.Type

export const StringArrayJsonSchema = Schema.fromJsonString(Schema.Array(Schema.String))

export const NovelRowSchema = Schema.Struct({
  id: Schema.Number,
  slug: Schema.String,
  title: Schema.String,
  author: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  cover_url: Schema.NullOr(Schema.String),
  cover_file: Schema.NullOr(Schema.String),
  genres_json: Schema.String,
  status: Schema.NullOr(Schema.String),
  total_chapters: Schema.Number,
  source_url: Schema.String,
  crawled_at: Schema.String
})

export const NovelSummaryRowSchema = Schema.Struct({
  id: Schema.Number,
  slug: Schema.String,
  title: Schema.String,
  author: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  cover_url: Schema.NullOr(Schema.String),
  cover_file: Schema.NullOr(Schema.String),
  genres_json: Schema.String,
  status: Schema.NullOr(Schema.String),
  total_chapters: Schema.Number,
  source_url: Schema.String,
  crawled_at: Schema.String,
  saved_chapters: Schema.Number,
  first_chapter_id: Schema.NullOr(Schema.Number),
  last_chapter_id: Schema.NullOr(Schema.Number)
})

export const ChapterIdRowSchema = Schema.Struct({
  chapter_id: Schema.Number
})

export const ChapterSummaryRowSchema = Schema.Struct({
  chapter_id: Schema.Number,
  toc_index: Schema.NullOr(Schema.Number),
  title: Schema.String,
  word_count: Schema.Number,
  source_url: Schema.String,
  crawled_at: Schema.String
})

export const ChapterDetailRowSchema = Schema.Struct({
  chapter_id: Schema.Number,
  toc_index: Schema.NullOr(Schema.Number),
  title: Schema.String,
  word_count: Schema.Number,
  source_url: Schema.String,
  crawled_at: Schema.String,
  html: Schema.String,
  text: Schema.String,
  paragraphs_json: Schema.String
})

export type StoredNovel = {
  readonly id: number
  readonly slug: string
  readonly title: string
  readonly author: string | null
  readonly description: string | null
  readonly coverUrl: string | null
  readonly coverFile: string | null
  readonly genres: ReadonlyArray<string>
  readonly status: string | null
  readonly totalChapters: number
  readonly sourceUrl: string
  readonly crawledAt: string
}

export type StoredNovelSummary = StoredNovel & {
  readonly savedChapters: number
  readonly firstChapterId: number | null
  readonly lastChapterId: number | null
}

export type StoredChapterSummary = {
  readonly chapterId: number
  readonly tocIndex: number | null
  readonly title: string
  readonly wordCount: number
  readonly sourceUrl: string
  readonly crawledAt: string
}

export type StoredChapter = StoredChapterSummary & {
  readonly html: string
  readonly text: string
  readonly paragraphs: ReadonlyArray<string>
}

export type ParsedNovelbinUrl = {
  readonly slug: string
  readonly startChapter: number
}

export const normalizeCdnUrls = (raw: string): string =>
  raw.replace(/https?:\/\/api\.boxnovela\.com/g, CDN_BASE)

export const parseNovelbinUrl = Effect.fn("parseNovelbinUrl")(function* (rawUrl: string) {
  const parsed = yield* Effect.try({
    try: () => new URL(rawUrl),
    catch: () =>
      new InvalidNovelUrlError({
        url: rawUrl,
        message: `Invalid URL: ${rawUrl}`
      })
  })

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return yield* new InvalidNovelUrlError({
      url: rawUrl,
      message: `Unsupported protocol "${parsed.protocol}". Expected http or https.`
    })
  }

  const parts = parsed.pathname.split("/").filter(Boolean)
  const section = parts[0]
  const slug = parts[1]

  if (section === "read" && slug !== undefined && slug.length > 0) {
    const chapterPart = parts[2] ?? ""
    const match = chapterPart.match(/(\d+)/)
    const startChapter = match?.[1] !== undefined ? Number.parseInt(match[1], 10) : 0
    return { slug, startChapter } satisfies ParsedNovelbinUrl
  }

  if (section === "novel" && slug !== undefined && slug.length > 0) {
    return { slug, startChapter: 0 } satisfies ParsedNovelbinUrl
  }

  return yield* new InvalidNovelUrlError({
    url: rawUrl,
    message: `Unsupported Novelbin URL "${rawUrl}". Expected /read/<slug>/chapter-<n> or /novel/<slug>.`
  })
})

const htmlEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”"
}

export const decodeHtmlEntities = (value: string): string =>
  value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => htmlEntities[name] ?? match)

const stripTags = (html: string): string =>
  decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(/\r\n/g, "\n")
    .trim()

export const extractParagraphs = (html: string): ReadonlyArray<string> => {
  const matches = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
  const raw = matches.length > 0
    ? matches.map((match) => stripTags(match[1] ?? ""))
    : stripTags(html).split(/\n+/)

  return raw
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => paragraph.length > 0)
}

export const countWords = (text: string): number => {
  const trimmed = text.trim()
  if (trimmed.length === 0) return 0
  return trimmed.split(/\s+/).length
}
