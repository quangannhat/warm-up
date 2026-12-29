import { describe, expect, it } from "@effect/vitest"
import { NodeServices } from "@effect/platform-node"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { Effect, FileSystem, Layer, Result } from "effect"
import * as NodeFs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"
import { NovelbinClient } from "../src/novels/client.js"
import { NovelCrawler } from "../src/novels/crawler.js"
import { NovelRepository } from "../src/novels/repository.js"
import {
  CDN_BASE,
  NovelFetchError,
  countWords,
  decodeHtmlEntities,
  extractParagraphs,
  normalizeCdnUrls,
  parseNovelbinUrl,
  type StoredChapter,
  type StoredNovel
} from "../src/novels/schema.js"

const withTempDir = <A, E, R>(
  use: (dir: string) => Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  Effect.acquireUseRelease(
    Effect.sync(() => NodeFs.mkdtempSync(Path.join(Os.tmpdir(), "warm-up-novels-"))),
    use,
    (dir) => Effect.sync(() => NodeFs.rmSync(dir, { recursive: true, force: true }))
  )

const makeSampleNovel = (overrides?: Partial<StoredNovel>): StoredNovel => ({
  id: 9000419,
  slug: "overgeared",
  title: "Overgeared",
  author: "Park Saenal",
  description: "A VR game story.",
  coverUrl: `${CDN_BASE}/thumbnail/overgeared.jpg`,
  coverFile: "cover.jpg",
  genres: ["Action", "Fantasy"],
  status: "Ongoing",
  totalChapters: 2060,
  sourceUrl: "https://novelbin.xyz/novel/overgeared",
  crawledAt: "2026-12-29T00:00:00.000Z",
  ...overrides
})

const makeSampleChapter = (chapterId: number, title = `Chapter ${chapterId}`): StoredChapter => ({
  chapterId,
  tocIndex: chapterId - 1,
  title,
  wordCount: 5,
  sourceUrl: `https://novelbin.xyz/read/overgeared/chapter-${chapterId}`,
  crawledAt: "2026-12-29T00:00:00.000Z",
  html: `<p>First paragraph of ${chapterId}.</p><p>Second.</p>`,
  text: `First paragraph of ${chapterId}.\n\nSecond.`,
  paragraphs: [`First paragraph of ${chapterId}.`, "Second."]
})

describe("novel url and html helpers", () => {
  it.effect("parses chapter reader urls and novel urls", () =>
    Effect.gen(function* () {
      const readUrl = yield* parseNovelbinUrl("https://novelbin.xyz/read/overgeared/chapter-1361")
      expect(readUrl).toEqual({ slug: "overgeared", startChapter: 1361 })

      const novelUrl = yield* parseNovelbinUrl("https://novelbin.xyz/novel/overgeared")
      expect(novelUrl).toEqual({ slug: "overgeared", startChapter: 0 })
    })
  )

  it.effect("rejects invalid and unsupported urls with InvalidNovelUrlError", () =>
    Effect.gen(function* () {
      const invalid = yield* Effect.result(parseNovelbinUrl("not-a-url"))
      expect(Result.isFailure(invalid)).toBe(true)
      if (Result.isFailure(invalid)) {
        expect(invalid.failure._tag).toBe("InvalidNovelUrlError")
      }

      const unsupported = yield* Effect.result(parseNovelbinUrl("https://novelbin.xyz/genre/action"))
      expect(Result.isFailure(unsupported)).toBe(true)
      if (Result.isFailure(unsupported)) {
        expect(unsupported.failure._tag).toBe("InvalidNovelUrlError")
      }

      const badProtocol = yield* Effect.result(parseNovelbinUrl("ftp://novelbin.xyz/novel/overgeared"))
      expect(Result.isFailure(badProtocol)).toBe(true)
      if (Result.isFailure(badProtocol)) {
        expect(badProtocol.failure._tag).toBe("InvalidNovelUrlError")
      }
    })
  )

  it("extracts paragraphs, decodes html entities, counts words, and rewrites legacy cdn urls", () => {
    const html = `<p>&ldquo;Hello&hellip;&rdquo; &amp; welcome<br/>back!</p>\n<p>  <b>Grid</b> &#39;smiles&#x21;  </p><p>   </p>`
    const paragraphs = extractParagraphs(html)
    expect(paragraphs).toEqual(["“Hello…” & welcome back!", "Grid 'smiles!"])
    expect(decodeHtmlEntities("A &mdash; B &nbsp; C")).toBe("A — B   C")
    expect(countWords(paragraphs.join("\n\n"))).toBe(6)
    expect(countWords("   ")).toBe(0)
    expect(normalizeCdnUrls("https://api.boxnovela.com/thumbnail/a.jpg")).toBe(
      `${CDN_BASE}/thumbnail/a.jpg`
    )
  })
})

describe("NovelRepository", () => {
  it.effect("stores novels with split chapter tables and preserves chapters on novel re-upsert", () =>
    withTempDir((dir) => {
      const dbPath = Path.join(dir, "test.db")
      const sqliteLayer = SqliteClient.layer({ filename: dbPath })
      const repoLayer = NovelRepository.layer.pipe(Layer.provide(sqliteLayer))

      return Effect.gen(function* () {
        const repo = yield* NovelRepository
        yield* repo.upsertNovel(makeSampleNovel())
        yield* repo.upsertChapter(9000419, makeSampleChapter(1361))
        yield* repo.upsertChapter(9000419, makeSampleChapter(1362))

        // Re-upserting the novel must use ON CONFLICT DO UPDATE (never delete cascaded chapters)
        yield* repo.upsertNovel(makeSampleNovel({ title: "Overgeared (Updated)" }))

        const novels = yield* repo.listNovels()
        expect(novels).toHaveLength(1)
        expect(novels[0]?.title).toBe("Overgeared (Updated)")
        expect(novels[0]?.savedChapters).toBe(2)
        expect(novels[0]?.firstChapterId).toBe(1361)
        expect(novels[0]?.lastChapterId).toBe(1362)

        const chapters = yield* repo.listChapters(9000419)
        expect(chapters.map((c) => c.chapterId)).toEqual([1361, 1362])
        expect("text" in (chapters[0] ?? {})).toBe(false)

        const chapter = yield* repo.getChapter("overgeared", 1361)
        expect(chapter.paragraphs).toEqual(["First paragraph of 1361.", "Second."])

        const missingNovel = yield* Effect.result(repo.getNovelBySlug("missing"))
        expect(Result.isFailure(missingNovel)).toBe(true)
        if (Result.isFailure(missingNovel)) {
          expect(missingNovel.failure._tag).toBe("NovelNotFoundError")
        }

        const missingChapter = yield* Effect.result(repo.getChapter("overgeared", 9999))
        expect(Result.isFailure(missingChapter)).toBe(true)
        if (Result.isFailure(missingChapter)) {
          expect(missingChapter.failure._tag).toBe("ChapterNotFoundError")
        }
      }).pipe(Effect.provide(repoLayer))
    })
  )
})

describe("NovelCrawler", () => {
  it.effect("crawls from start chapter, exports ui-ready json, resumes, and supports force", () =>
    withTempDir((dir) => {
      const dbPath = Path.join(dir, "crawl.db")
      const outDir = Path.join(dir, "novels")
      let fetchCount = 0

      const fakeClient = Layer.succeed(NovelbinClient, {
        fetchNovel: () =>
          Effect.succeed({
            id: 9000419,
            title: "Overgeared",
            slug: "overgeared",
            author: "Park Saenal",
            description: "Synopsis",
            cover: `${CDN_BASE}/thumbnail/overgeared.jpg`,
            genres: ["Action"],
            status: "Ongoing",
            total_chapters: 3
          }),
        fetchChapterList: () =>
          Effect.succeed([
            { id: 1360, title: "Chapter 1360", tocIndex: 1359 },
            { id: 1361, title: "Chapter 1361", tocIndex: 1360 },
            { id: 1362, title: "Chapter 1362", tocIndex: 1361 }
          ]),
        fetchChapterContent: (_novelId, chapterId) =>
          Effect.sync(() => {
            fetchCount += 1
            return {
              id: chapterId,
              index: chapterId,
              title: `Chapter ${chapterId}`,
              content: `<p>Line one of ${chapterId}.</p><p>Line two.</p>`
            }
          }),
        fetchCover: () => Effect.succeed(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))
      })

      const sqliteLayer = SqliteClient.layer({ filename: dbPath })
      const repoLayer = NovelRepository.layer.pipe(Layer.provide(sqliteLayer))
      const crawlerLayer = NovelCrawler.layer.pipe(
        Layer.provide(Layer.mergeAll(NodeServices.layer, fakeClient, repoLayer))
      )
      const appLayer = Layer.mergeAll(NodeServices.layer, repoLayer, crawlerLayer)

      return Effect.gen(function* () {
        const crawler = yield* NovelCrawler
        const fs = yield* FileSystem.FileSystem

        const first = yield* crawler.crawl({
          url: "https://novelbin.xyz/read/overgeared/chapter-1361",
          outDir,
          concurrency: 2,
          delayMs: 0,
          force: false
        })

        expect(first.downloaded).toBe(2)
        expect(first.skipped).toBe(0)
        expect(first.failures).toEqual([])
        expect(fetchCount).toBe(2)

        expect(yield* fs.exists(Path.join(outDir, "overgeared", "cover.jpg"))).toBe(true)
        expect(yield* fs.exists(Path.join(outDir, "overgeared", "chapters", "1360.json"))).toBe(false)
        expect(yield* fs.exists(Path.join(outDir, "overgeared", "chapters", "1361.json"))).toBe(true)
        expect(yield* fs.exists(Path.join(outDir, "overgeared", "chapters", "1362.json"))).toBe(true)

        const novelJson = JSON.parse(yield* fs.readFileString(Path.join(outDir, "overgeared", "novel.json")))
        expect(novelJson.savedChaptersCount).toBe(2)
        expect(novelJson.savedRange).toEqual({ from: 1361, to: 1362 })

        const indexJson = JSON.parse(yield* fs.readFileString(Path.join(outDir, "overgeared", "index.json")))
        expect(indexJson).toHaveLength(2)

        const second = yield* crawler.crawl({
          url: "https://novelbin.xyz/read/overgeared/chapter-1361",
          outDir,
          concurrency: 2,
          delayMs: 0,
          force: false
        })
        expect(second.downloaded).toBe(0)
        expect(second.skipped).toBe(2)
        expect(fetchCount).toBe(2)

        const forced = yield* crawler.crawl({
          url: "https://novelbin.xyz/read/overgeared/chapter-1361",
          outDir,
          concurrency: 2,
          delayMs: 0,
          force: true
        })
        expect(forced.downloaded).toBe(2)
        expect(forced.skipped).toBe(0)
        expect(fetchCount).toBe(4)
      }).pipe(Effect.provide(appLayer))
    })
  )

  it.effect("records per-chapter failures in failures.json while saving remaining chapters", () =>
    withTempDir((dir) => {
      const dbPath = Path.join(dir, "partial.db")
      const outDir = Path.join(dir, "novels")

      const fakeClient = Layer.succeed(NovelbinClient, {
        fetchNovel: () =>
          Effect.succeed({
            id: 100,
            title: "Partial Novel",
            slug: "partial-novel"
          }),
        fetchChapterList: () =>
          Effect.succeed([
            { id: 1, title: "Chapter 1", tocIndex: 0 },
            { id: 2, title: "Chapter 2", tocIndex: 1 }
          ]),
        fetchChapterContent: (_novelId, chapterId) =>
          chapterId === 2
            ? Effect.fail(new NovelFetchError({
                url: `${CDN_BASE}/read/100/2.json`,
                status: 404,
                retryable: false,
                message: "HTTP 404 for chapter 2"
              }))
            : Effect.succeed({
                id: 1,
                index: 1,
                title: "Chapter 1",
                content: "<p>Hello world.</p>"
              }),
        fetchCover: () => Effect.fail(new NovelFetchError({
          url: `${CDN_BASE}/cover.jpg`,
          status: 404,
          retryable: false,
          message: "missing"
        }))
      })

      const sqliteLayer = SqliteClient.layer({ filename: dbPath })
      const repoLayer = NovelRepository.layer.pipe(Layer.provide(sqliteLayer))
      const crawlerLayer = NovelCrawler.layer.pipe(
        Layer.provide(Layer.mergeAll(NodeServices.layer, fakeClient, repoLayer))
      )
      const appLayer = Layer.mergeAll(NodeServices.layer, repoLayer, crawlerLayer)

      return Effect.gen(function* () {
        const crawler = yield* NovelCrawler
        const fs = yield* FileSystem.FileSystem

        const result = yield* crawler.crawl({
          url: "https://novelbin.xyz/novel/partial-novel",
          outDir,
          concurrency: 2,
          delayMs: 0,
          force: false
        })

        expect(result.downloaded).toBe(1)
        expect(result.failures).toHaveLength(1)
        expect(result.failures[0]?.id).toBe(2)

        const failuresRaw = yield* fs.readFileString(Path.join(outDir, "partial-novel", "failures.json"))
        const failures = JSON.parse(failuresRaw)
        expect(failures).toHaveLength(1)
        expect(failures[0]?.id).toBe(2)
      }).pipe(Effect.provide(appLayer))
    })
  )
})
