import { Console, Duration, Effect, FileSystem, Layer, Path, Ref, type Schema } from "effect"
import * as Context from "effect/Context"
import type { PlatformError } from "effect/PlatformError"
import type { SqlError } from "effect/sql/SqlError"
import { NovelbinClient } from "./client.js"
import { NovelRepository } from "./repository.js"
import {
  SITE_ORIGIN,
  countWords,
  extractParagraphs,
  parseNovelbinUrl,
  type InvalidNovelUrlError,
  type NovelFetchError,
  type StoredChapter,
  type StoredNovel
} from "./schema.js"

export type CrawlOptions = {
  readonly url: string
  readonly outDir: string
  readonly concurrency: number
  readonly delayMs: number
  readonly from?: number | undefined
  readonly to?: number | undefined
  readonly limit?: number | undefined
  readonly force: boolean
}

export type CrawlFailure = {
  readonly id: number
  readonly title: string
  readonly error: string
}

export type CrawlResult = {
  readonly novel: StoredNovel
  readonly outDir: string
  readonly downloaded: number
  readonly skipped: number
  readonly failures: ReadonlyArray<CrawlFailure>
}

const coverExtension = (coverUrl: string, path: Path.Path): string => {
  try {
    const ext = path.extname(new URL(coverUrl).pathname)
    return ext.length > 0 ? ext : ".jpg"
  } catch {
    return ".jpg"
  }
}

export type CrawlError = InvalidNovelUrlError | NovelFetchError | Schema.SchemaError | SqlError | PlatformError

export class NovelCrawler extends Context.Service<NovelCrawler, {
  readonly crawl: (options: CrawlOptions) => Effect.Effect<CrawlResult, CrawlError>
}>()(
  "warm-up/NovelCrawler"
) {
  static readonly layer = Layer.effect(
    NovelCrawler,
    Effect.gen(function* () {
      const client = yield* NovelbinClient
      const repository = yield* NovelRepository
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path

      const crawl = Effect.fn("NovelCrawler.crawl")(function* (options: CrawlOptions) {
        const parsed = yield* parseNovelbinUrl(options.url)
        const startChapter = options.from ?? parsed.startChapter

        const remoteNovel = yield* client.fetchNovel(parsed.slug)
        const slug = remoteNovel.slug ?? parsed.slug
        const allChapters = yield* client.fetchChapterList(remoteNovel.id)

        let targetChapters = [...allChapters]
          .filter((entry) => entry.id >= startChapter)
          .sort((a, b) => a.id - b.id)

        if (options.to !== undefined) {
          const to = options.to
          targetChapters = targetChapters.filter((entry) => entry.id <= to)
        }
        if (options.limit !== undefined) {
          targetChapters = targetChapters.slice(0, Math.max(0, options.limit))
        }

        const novelDir = path.join(options.outDir, slug)
        const chaptersDir = path.join(novelDir, "chapters")
        yield* fs.makeDirectory(chaptersDir, { recursive: true })

        let coverFile: string | null = null
        const coverUrl = remoteNovel.cover ?? null
        if (coverUrl !== null) {
          const fileName = `cover${coverExtension(coverUrl, path)}`
          const coverPath = path.join(novelDir, fileName)
          const exists = yield* fs.exists(coverPath)
          if (options.force || !exists) {
            const downloadedCover = yield* client.fetchCover(coverUrl).pipe(
              Effect.catchTag("NovelFetchError", (error) =>
                Console.warn(`Warning: failed to download cover (${error.message})`).pipe(
                  Effect.as(null)
                )
              )
            )
            if (downloadedCover !== null) {
              yield* fs.writeFile(coverPath, downloadedCover)
              coverFile = fileName
            }
          } else {
            coverFile = fileName
          }
        }

        const nowIso = new Date().toISOString()
        const novel: StoredNovel = {
          id: remoteNovel.id,
          slug,
          title: remoteNovel.title,
          author: remoteNovel.author ?? null,
          description: remoteNovel.description ?? null,
          coverUrl,
          coverFile,
          genres: remoteNovel.genres ?? [],
          status: remoteNovel.status ?? null,
          totalChapters: remoteNovel.total_chapters ?? allChapters.length,
          sourceUrl: `${SITE_ORIGIN}/novel/${slug}`,
          crawledAt: nowIso
        }

        yield* repository.upsertNovel(novel)

        const existingIds = yield* repository.existingChapterIds(novel.id)
        const downloadedRef = yield* Ref.make(0)
        const skippedRef = yield* Ref.make(0)
        const failuresRef = yield* Ref.make<ReadonlyArray<CrawlFailure>>([])
        const total = targetChapters.length
        const startedAt = Date.now()

        yield* Console.log(
          total === 0
            ? `No matching chapters for "${novel.title}" starting from chapter ${startChapter}.`
            : `Crawling ${total} chapter${total === 1 ? "" : "s"} for "${novel.title}" (ID ${targetChapters[0]?.id} -> ${targetChapters[total - 1]?.id})...`
        )

        yield* Effect.forEach(
          targetChapters,
          (entry) =>
            Effect.gen(function* () {
              const chapterFile = path.join(chaptersDir, `${entry.id}.json`)
              const fileExists = yield* fs.exists(chapterFile)

              if (!options.force && existingIds.has(entry.id) && fileExists) {
                yield* Ref.update(skippedRef, (count) => count + 1)
                return
              }

              const outcome = yield* Effect.gen(function* () {
                const remote = yield* client.fetchChapterContent(novel.id, entry.id)
                const paragraphs = extractParagraphs(remote.content)
                const text = paragraphs.join("\n\n")
                const wordCount = countWords(text)
                const crawledAt = new Date().toISOString()
                const sourceUrl = `${SITE_ORIGIN}/read/${slug}/chapter-${entry.id}`
                const title = remote.title.length > 0 ? remote.title : entry.title

                const chapter: StoredChapter = {
                  chapterId: entry.id,
                  tocIndex: entry.tocIndex ?? null,
                  title,
                  wordCount,
                  sourceUrl,
                  crawledAt,
                  html: remote.content,
                  text,
                  paragraphs
                }

                const jsonRecord = {
                  id: chapter.chapterId,
                  index: remote.index ?? chapter.chapterId,
                  tocIndex: chapter.tocIndex,
                  title: chapter.title,
                  wordCount: chapter.wordCount,
                  sourceUrl: chapter.sourceUrl,
                  crawledAt: chapter.crawledAt,
                  html: chapter.html,
                  paragraphs: chapter.paragraphs,
                  text: chapter.text
                }

                yield* fs.writeFileString(chapterFile, JSON.stringify(jsonRecord, null, 2))
                yield* repository.upsertChapter(novel.id, chapter)
                return "downloaded" as const
              }).pipe(
                Effect.catchTags({
                  NovelFetchError: (error) =>
                    Ref.update(failuresRef, (list) => [
                      ...list,
                      { id: entry.id, title: entry.title, error: error.message }
                    ]).pipe(
                      Effect.tap(() => Console.error(`  Failed chapter ${entry.id}: ${error.message}`)),
                      Effect.as("failed" as const)
                    ),
                  SchemaError: (error) =>
                    Ref.update(failuresRef, (list) => [
                      ...list,
                      { id: entry.id, title: entry.title, error: error.message }
                    ]).pipe(
                      Effect.tap(() => Console.error(`  Invalid chapter ${entry.id} payload: ${error.message}`)),
                      Effect.as("failed" as const)
                    )
                })
              )

              if (outcome === "downloaded") {
                const downloaded = yield* Ref.updateAndGet(downloadedRef, (count) => count + 1)
                const skipped = yield* Ref.get(skippedRef)
                const failures = yield* Ref.get(failuresRef)
                const done = downloaded + skipped + failures.length
                if (done % 50 === 0 || done === total) {
                  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
                  yield* Console.log(
                    `  [${done}/${total}] downloaded=${downloaded} skipped=${skipped} failed=${failures.length} (${elapsed}s)`
                  )
                }
              }

              if (options.delayMs > 0) {
                yield* Effect.sleep(Duration.millis(options.delayMs))
              }
            }),
          { concurrency: Math.max(1, options.concurrency) }
        )

        const savedChapters = yield* repository.listChapters(novel.id)
        const firstChapter = savedChapters[0]
        const lastChapter = savedChapters[savedChapters.length - 1]

        const indexManifest = savedChapters.map((chapter) => ({
          id: chapter.chapterId,
          tocIndex: chapter.tocIndex,
          title: chapter.title,
          wordCount: chapter.wordCount,
          file: `chapters/${chapter.chapterId}.json`,
          sourceUrl: chapter.sourceUrl,
          crawledAt: chapter.crawledAt
        }))

        const novelManifest = {
          id: novel.id,
          slug: novel.slug,
          title: novel.title,
          author: novel.author,
          description: novel.description,
          coverUrl: novel.coverUrl,
          coverFile: novel.coverFile,
          genres: novel.genres,
          status: novel.status,
          totalChaptersOnSite: novel.totalChapters,
          savedChaptersCount: indexManifest.length,
          savedRange: firstChapter !== undefined && lastChapter !== undefined
            ? { from: firstChapter.chapterId, to: lastChapter.chapterId }
            : null,
          sourceUrl: novel.sourceUrl,
          crawledAt: new Date().toISOString()
        }

        yield* fs.writeFileString(path.join(novelDir, "novel.json"), JSON.stringify(novelManifest, null, 2))
        yield* fs.writeFileString(path.join(novelDir, "index.json"), JSON.stringify(indexManifest, null, 2))

        const downloaded = yield* Ref.get(downloadedRef)
        const skipped = yield* Ref.get(skippedRef)
        const failures = yield* Ref.get(failuresRef)

        if (failures.length > 0) {
          yield* fs.writeFileString(path.join(novelDir, "failures.json"), JSON.stringify(failures, null, 2))
        }

        return {
          novel,
          outDir: novelDir,
          downloaded,
          skipped,
          failures
        } satisfies CrawlResult
      })

      return { crawl }
    })
  )
}
