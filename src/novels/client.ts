import { Duration, Effect, Layer, Schedule, Schema } from "effect"
import * as Context from "effect/Context"
import {
  CDN_BASE,
  NovelFetchError,
  RemoteChapterContentSchema,
  RemoteChapterListSchema,
  RemoteNovelSchema,
  SITE_ORIGIN,
  normalizeCdnUrls,
  type RemoteChapterContent,
  type RemoteChapterEntry,
  type RemoteNovel
} from "./schema.js"

const defaultHeaders: Record<string, string> = {
  Origin: SITE_ORIGIN,
  Referer: `${SITE_ORIGIN}/`,
  "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

const errorMessage = (cause: unknown): string => {
  if (cause instanceof Error) return cause.message
  return String(cause)
}

const isRetryableStatus = (status: number): boolean =>
  status === 429 || status >= 500

const retryPolicy = {
  schedule: Schedule.exponential(Duration.millis(400)).pipe(Schedule.jittered),
  times: 4,
  while: (error: NovelFetchError | Schema.SchemaError) =>
    error._tag === "NovelFetchError" && error.retryable
}

const fetchResponse = Effect.fn("NovelbinClient.fetchResponse")(function* (url: string) {
  const response = yield* Effect.tryPromise({
    try: (signal) => fetch(url, { headers: defaultHeaders, signal }),
    catch: (cause) =>
      new NovelFetchError({
        url,
        status: null,
        retryable: true,
        message: `Request failed for ${url}: ${errorMessage(cause)}`
      })
  })

  if (!response.ok) {
    return yield* new NovelFetchError({
      url,
      status: response.status,
      retryable: isRetryableStatus(response.status),
      message: `HTTP ${response.status} for ${url}`
    })
  }

  return response
})

const fetchJson = <S extends Schema.ConstraintDecoder<unknown, never>>(
  url: string,
  schema: S
): Effect.Effect<S["Type"], NovelFetchError | Schema.SchemaError> =>
  Effect.gen(function* () {
    const response = yield* fetchResponse(url)
    const rawText = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: (cause) =>
        new NovelFetchError({
          url,
          status: response.status,
          retryable: true,
          message: `Failed reading response body for ${url}: ${errorMessage(cause)}`
        })
    })
    const normalized = normalizeCdnUrls(rawText)
    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(normalized)
  }).pipe(Effect.retry(retryPolicy))

const fetchBytes = (url: string): Effect.Effect<Uint8Array, NovelFetchError> =>
  Effect.gen(function* () {
    const response = yield* fetchResponse(url)
    const buffer = yield* Effect.tryPromise({
      try: () => response.arrayBuffer(),
      catch: (cause) =>
        new NovelFetchError({
          url,
          status: response.status,
          retryable: true,
          message: `Failed reading binary body for ${url}: ${errorMessage(cause)}`
        })
    })
    return new Uint8Array(buffer)
  }).pipe(
    Effect.retry({
      schedule: Schedule.exponential(Duration.millis(400)).pipe(Schedule.jittered),
      times: 2,
      while: (error) => error.retryable
    })
  )

export class NovelbinClient extends Context.Service<NovelbinClient, {
  readonly fetchNovel: (slug: string) => Effect.Effect<RemoteNovel, NovelFetchError | Schema.SchemaError>
  readonly fetchChapterList: (novelId: number) => Effect.Effect<ReadonlyArray<RemoteChapterEntry>, NovelFetchError | Schema.SchemaError>
  readonly fetchChapterContent: (novelId: number, chapterId: number) => Effect.Effect<RemoteChapterContent, NovelFetchError | Schema.SchemaError>
  readonly fetchCover: (url: string) => Effect.Effect<Uint8Array, NovelFetchError>
}>()(
  "warm-up/NovelbinClient"
) {
  static readonly layer = Layer.succeed(NovelbinClient, {
    fetchNovel: Effect.fn("NovelbinClient.fetchNovel")((slug: string) =>
      fetchJson(`${CDN_BASE}/novel/${encodeURIComponent(slug)}.json`, RemoteNovelSchema)
    ),
    fetchChapterList: Effect.fn("NovelbinClient.fetchChapterList")((novelId: number) =>
      fetchJson(`${CDN_BASE}/chapters/${novelId}.json`, RemoteChapterListSchema)
    ),
    fetchChapterContent: Effect.fn("NovelbinClient.fetchChapterContent")((novelId: number, chapterId: number) =>
      fetchJson(`${CDN_BASE}/read/${novelId}/${chapterId}.json`, RemoteChapterContentSchema)
    ),
    fetchCover: Effect.fn("NovelbinClient.fetchCover")((url: string) =>
      fetchBytes(url)
    )
  })
}
