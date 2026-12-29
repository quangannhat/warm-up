import { Effect, Layer, Schema } from "effect"
import * as Context from "effect/Context"
import * as SqlClient from "effect/sql/SqlClient"
import type { SqlError } from "effect/sql/SqlError"
import {
  ChapterDetailRowSchema,
  ChapterIdRowSchema,
  ChapterNotFoundError,
  ChapterSummaryRowSchema,
  NovelNotFoundError,
  NovelRowSchema,
  NovelSummaryRowSchema,
  StringArrayJsonSchema,
  type StoredChapter,
  type StoredChapterSummary,
  type StoredNovel,
  type StoredNovelSummary
} from "./schema.js"

const decodeStringArray = Schema.decodeUnknownEffect(StringArrayJsonSchema)

const toStoredNovel = Effect.fn("NovelRepository.toStoredNovel")(function* (
  row: typeof NovelRowSchema.Type
): Effect.fn.Return<StoredNovel, Schema.SchemaError> {
  const genres = yield* decodeStringArray(row.genres_json)
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    description: row.description,
    coverUrl: row.cover_url,
    coverFile: row.cover_file,
    genres,
    status: row.status,
    totalChapters: row.total_chapters,
    sourceUrl: row.source_url,
    crawledAt: row.crawled_at
  }
})

const toStoredNovelSummary = Effect.fn("NovelRepository.toStoredNovelSummary")(function* (
  row: typeof NovelSummaryRowSchema.Type
): Effect.fn.Return<StoredNovelSummary, Schema.SchemaError> {
  const genres = yield* decodeStringArray(row.genres_json)
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    description: row.description,
    coverUrl: row.cover_url,
    coverFile: row.cover_file,
    genres,
    status: row.status,
    totalChapters: row.total_chapters,
    sourceUrl: row.source_url,
    crawledAt: row.crawled_at,
    savedChapters: row.saved_chapters,
    firstChapterId: row.first_chapter_id,
    lastChapterId: row.last_chapter_id
  }
})

const toStoredChapterSummary = (row: typeof ChapterSummaryRowSchema.Type): StoredChapterSummary => ({
  chapterId: row.chapter_id,
  tocIndex: row.toc_index,
  title: row.title,
  wordCount: row.word_count,
  sourceUrl: row.source_url,
  crawledAt: row.crawled_at
})

export class NovelRepository extends Context.Service<NovelRepository, {
  readonly upsertNovel: (novel: StoredNovel) => Effect.Effect<void, SqlError>
  readonly upsertChapter: (novelId: number, chapter: StoredChapter) => Effect.Effect<void, SqlError>
  readonly existingChapterIds: (novelId: number) => Effect.Effect<ReadonlySet<number>, SqlError | Schema.SchemaError>
  readonly listNovels: () => Effect.Effect<ReadonlyArray<StoredNovelSummary>, SqlError | Schema.SchemaError>
  readonly getNovelBySlug: (slug: string) => Effect.Effect<StoredNovel, SqlError | Schema.SchemaError | NovelNotFoundError>
  readonly listChapters: (novelId: number) => Effect.Effect<ReadonlyArray<StoredChapterSummary>, SqlError | Schema.SchemaError>
  readonly getChapter: (slug: string, chapterId: number) => Effect.Effect<StoredChapter, SqlError | Schema.SchemaError | NovelNotFoundError | ChapterNotFoundError>
}>()(
  "warm-up/NovelRepository"
) {
  static readonly layer = Layer.effect(
    NovelRepository,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      yield* sql`PRAGMA foreign_keys = ON`

      yield* sql`CREATE TABLE IF NOT EXISTS novels (
        id INTEGER PRIMARY KEY NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        author TEXT,
        description TEXT,
        cover_url TEXT,
        cover_file TEXT,
        genres_json TEXT NOT NULL,
        status TEXT,
        total_chapters INTEGER NOT NULL,
        source_url TEXT NOT NULL,
        crawled_at TEXT NOT NULL
      )`

      yield* sql`CREATE TABLE IF NOT EXISTS chapters (
        novel_id INTEGER NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
        chapter_id INTEGER NOT NULL,
        toc_index INTEGER,
        title TEXT NOT NULL,
        word_count INTEGER NOT NULL,
        source_url TEXT NOT NULL,
        crawled_at TEXT NOT NULL,
        PRIMARY KEY (novel_id, chapter_id)
      )`

      yield* sql`CREATE INDEX IF NOT EXISTS idx_chapters_novel_toc
        ON chapters (novel_id, toc_index, chapter_id)`

      yield* sql`CREATE TABLE IF NOT EXISTS chapter_contents (
        novel_id INTEGER NOT NULL,
        chapter_id INTEGER NOT NULL,
        html TEXT NOT NULL,
        text TEXT NOT NULL,
        paragraphs_json TEXT NOT NULL,
        PRIMARY KEY (novel_id, chapter_id),
        FOREIGN KEY (novel_id, chapter_id) REFERENCES chapters(novel_id, chapter_id) ON DELETE CASCADE
      )`

      const upsertNovel = Effect.fn("NovelRepository.upsertNovel")((novel: StoredNovel) =>
        sql`
          INSERT INTO novels (
            id, slug, title, author, description, cover_url, cover_file,
            genres_json, status, total_chapters, source_url, crawled_at
          ) VALUES (
            ${novel.id},
            ${novel.slug},
            ${novel.title},
            ${novel.author},
            ${novel.description},
            ${novel.coverUrl},
            ${novel.coverFile},
            ${JSON.stringify(novel.genres)},
            ${novel.status},
            ${novel.totalChapters},
            ${novel.sourceUrl},
            ${novel.crawledAt}
          )
          ON CONFLICT(id) DO UPDATE SET
            slug = excluded.slug,
            title = excluded.title,
            author = excluded.author,
            description = excluded.description,
            cover_url = excluded.cover_url,
            cover_file = excluded.cover_file,
            genres_json = excluded.genres_json,
            status = excluded.status,
            total_chapters = excluded.total_chapters,
            source_url = excluded.source_url,
            crawled_at = excluded.crawled_at
        `.pipe(Effect.asVoid)
      )

      const upsertChapter = Effect.fn("NovelRepository.upsertChapter")((novelId: number, chapter: StoredChapter) =>
        sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`
              INSERT INTO chapters (
                novel_id, chapter_id, toc_index, title, word_count, source_url, crawled_at
              ) VALUES (
                ${novelId},
                ${chapter.chapterId},
                ${chapter.tocIndex},
                ${chapter.title},
                ${chapter.wordCount},
                ${chapter.sourceUrl},
                ${chapter.crawledAt}
              )
              ON CONFLICT(novel_id, chapter_id) DO UPDATE SET
                toc_index = excluded.toc_index,
                title = excluded.title,
                word_count = excluded.word_count,
                source_url = excluded.source_url,
                crawled_at = excluded.crawled_at
            `

            yield* sql`
              INSERT INTO chapter_contents (
                novel_id, chapter_id, html, text, paragraphs_json
              ) VALUES (
                ${novelId},
                ${chapter.chapterId},
                ${chapter.html},
                ${chapter.text},
                ${JSON.stringify(chapter.paragraphs)}
              )
              ON CONFLICT(novel_id, chapter_id) DO UPDATE SET
                html = excluded.html,
                text = excluded.text,
                paragraphs_json = excluded.paragraphs_json
            `
          })
        )
      )

      const existingChapterIds = Effect.fn("NovelRepository.existingChapterIds")(function* (novelId: number) {
        const rawRows = yield* sql<Record<string, unknown>>`
          SELECT ch.chapter_id
          FROM chapters ch
          INNER JOIN chapter_contents cc
            ON cc.novel_id = ch.novel_id AND cc.chapter_id = ch.chapter_id
          WHERE ch.novel_id = ${novelId}
        `
        const ids = new Set<number>()
        for (const rawRow of rawRows) {
          const row = yield* Schema.decodeUnknownEffect(ChapterIdRowSchema)(rawRow)
          ids.add(row.chapter_id)
        }
        return ids as ReadonlySet<number>
      })

      const listNovels = Effect.fn("NovelRepository.listNovels")(function* () {
        const rawRows = yield* sql<Record<string, unknown>>`
          SELECT
            n.id, n.slug, n.title, n.author, n.description,
            n.cover_url, n.cover_file, n.genres_json, n.status,
            n.total_chapters, n.source_url, n.crawled_at,
            COUNT(ch.chapter_id) AS saved_chapters,
            MIN(ch.chapter_id) AS first_chapter_id,
            MAX(ch.chapter_id) AS last_chapter_id
          FROM novels n
          LEFT JOIN chapters ch ON ch.novel_id = n.id
          GROUP BY n.id
          ORDER BY n.title ASC
        `
        return yield* Effect.forEach(rawRows, (rawRow) =>
          Schema.decodeUnknownEffect(NovelSummaryRowSchema)(rawRow).pipe(
            Effect.flatMap(toStoredNovelSummary)
          )
        )
      })

      const getNovelBySlug = Effect.fn("NovelRepository.getNovelBySlug")(function* (slug: string) {
        const rawRows = yield* sql<Record<string, unknown>>`
          SELECT
            id, slug, title, author, description,
            cover_url, cover_file, genres_json, status,
            total_chapters, source_url, crawled_at
          FROM novels
          WHERE slug = ${slug}
        `
        const rawRow = rawRows[0]
        if (rawRow === undefined) {
          return yield* new NovelNotFoundError({ slug })
        }
        const row = yield* Schema.decodeUnknownEffect(NovelRowSchema)(rawRow)
        return yield* toStoredNovel(row)
      })

      const listChapters = Effect.fn("NovelRepository.listChapters")(function* (novelId: number) {
        const rawRows = yield* sql<Record<string, unknown>>`
          SELECT chapter_id, toc_index, title, word_count, source_url, crawled_at
          FROM chapters
          WHERE novel_id = ${novelId}
          ORDER BY chapter_id ASC
        `
        return yield* Effect.forEach(rawRows, (rawRow) =>
          Schema.decodeUnknownEffect(ChapterSummaryRowSchema)(rawRow).pipe(
            Effect.map(toStoredChapterSummary)
          )
        )
      })

      const getChapter = Effect.fn("NovelRepository.getChapter")(function* (slug: string, chapterId: number) {
        const novel = yield* getNovelBySlug(slug)
        const rawRows = yield* sql<Record<string, unknown>>`
          SELECT
            ch.chapter_id, ch.toc_index, ch.title, ch.word_count,
            ch.source_url, ch.crawled_at,
            cc.html, cc.text, cc.paragraphs_json
          FROM chapters ch
          INNER JOIN chapter_contents cc
            ON cc.novel_id = ch.novel_id AND cc.chapter_id = ch.chapter_id
          WHERE ch.novel_id = ${novel.id} AND ch.chapter_id = ${chapterId}
        `
        const rawRow = rawRows[0]
        if (rawRow === undefined) {
          return yield* new ChapterNotFoundError({ slug, chapterId })
        }
        const row = yield* Schema.decodeUnknownEffect(ChapterDetailRowSchema)(rawRow)
        const paragraphs = yield* decodeStringArray(row.paragraphs_json)
        return {
          chapterId: row.chapter_id,
          tocIndex: row.toc_index,
          title: row.title,
          wordCount: row.word_count,
          sourceUrl: row.source_url,
          crawledAt: row.crawled_at,
          html: row.html,
          text: row.text,
          paragraphs
        }
      })

      return {
        upsertNovel,
        upsertChapter,
        existingChapterIds,
        listNovels,
        getNovelBySlug,
        listChapters,
        getChapter
      }
    })
  )
}
