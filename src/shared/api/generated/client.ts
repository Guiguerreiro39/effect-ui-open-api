import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type { SchemaError } from "effect/Schema"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Sse from "effect/encoding/Sse"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"

export type __ClientMultipartFile = globalThis.File | globalThis.Blob

export const __ClientMultipartFile = Schema.instanceOf(globalThis.Blob, { expected: "File | Blob" })

export type GetRoot200 = { readonly "name": string, readonly "status": "ok" } & { readonly [x: string]: Schema.Json }

export const GetRoot200 = Schema.StructWithRest(Schema.Struct({ "name": Schema.String, "status": Schema.Literal("ok") }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetHealth200 = { readonly "status": "ok", readonly "timestamp": string } & { readonly [x: string]: Schema.Json }

export const GetHealth200 = Schema.StructWithRest(Schema.Struct({ "status": Schema.Literal("ok"), "timestamp": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetReady200 = { readonly "status": "ok" | "degraded", readonly "timestamp": string, readonly "checks": { readonly "db": { readonly "status": "ok" | "error" | "skipped", readonly "latencyMs"?: number, readonly "message"?: string } & { readonly [x: string]: Schema.Json }, readonly "redis": { readonly "status": "ok" | "error" | "skipped", readonly "latencyMs"?: number, readonly "message"?: string } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetReady200 = Schema.StructWithRest(Schema.Struct({ "status": Schema.Literals(["ok", "degraded"]), "timestamp": Schema.String.annotate({ "format": "date-time" }), "checks": Schema.StructWithRest(Schema.Struct({ "db": Schema.StructWithRest(Schema.Struct({ "status": Schema.Literals(["ok", "error", "skipped"]), "latencyMs": Schema.optionalKey(Schema.Finite), "message": Schema.optionalKey(Schema.String) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]), "redis": Schema.StructWithRest(Schema.Struct({ "status": Schema.Literals(["ok", "error", "skipped"]), "latencyMs": Schema.optionalKey(Schema.Finite), "message": Schema.optionalKey(Schema.String) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetReady503 = { readonly "status": "unhealthy", readonly "timestamp": string, readonly "checks": { readonly "db": { readonly "status": "ok" | "error" | "skipped", readonly "latencyMs"?: number, readonly "message"?: string } & { readonly [x: string]: Schema.Json }, readonly "redis": { readonly "status": "ok" | "error" | "skipped", readonly "latencyMs"?: number, readonly "message"?: string } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetReady503 = Schema.StructWithRest(Schema.Struct({ "status": Schema.Literal("unhealthy"), "timestamp": Schema.String.annotate({ "format": "date-time" }), "checks": Schema.StructWithRest(Schema.Struct({ "db": Schema.StructWithRest(Schema.Struct({ "status": Schema.Literals(["ok", "error", "skipped"]), "latencyMs": Schema.optionalKey(Schema.Finite), "message": Schema.optionalKey(Schema.String) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]), "redis": Schema.StructWithRest(Schema.Struct({ "status": Schema.Literals(["ok", "error", "skipped"]), "latencyMs": Schema.optionalKey(Schema.Finite), "message": Schema.optionalKey(Schema.String) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetMe200 = { readonly "id": string, readonly "name": string, readonly "email": string, readonly "emailVerified": boolean, readonly "image": string | null, readonly "role": string | null, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const GetMe200 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String, "name": Schema.String, "email": Schema.String.annotate({ "format": "email" }), "emailVerified": Schema.Boolean, "image": Schema.Union([Schema.String, Schema.Null]), "role": Schema.Union([Schema.String, Schema.Null]), "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetMe401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetMe401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetMe403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetMe403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateMeRequestJson = { readonly "name"?: string, readonly "image"?: string | null } & { readonly [x: string]: Schema.Json }

export const UpdateMeRequestJson = Schema.StructWithRest(Schema.Struct({ "name": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" })).check(Schema.isMaxCodePoints(200).annotate({ "expected": "a string with at most 200 code points" }))), "image": Schema.optionalKey(Schema.Union([Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" })).check(Schema.isMaxCodePoints(2048).annotate({ "expected": "a string with at most 2048 code points" })), Schema.Null])) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateMe200 = { readonly "id": string, readonly "name": string, readonly "email": string, readonly "emailVerified": boolean, readonly "image": string | null, readonly "role": string | null, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const UpdateMe200 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String, "name": Schema.String, "email": Schema.String.annotate({ "format": "email" }), "emailVerified": Schema.Boolean, "image": Schema.Union([Schema.String, Schema.Null]), "role": Schema.Union([Schema.String, Schema.Null]), "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateMe401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateMe401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateMe403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateMe403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateMe422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateMe422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListTasksParams = { readonly "cursor"?: string, readonly "limit"?: number, readonly "scope"?: "own" | "all", readonly "userId"?: string }

export const ListTasksParams = Schema.Struct({ "cursor": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" }))), "limit": Schema.optionalKey(Schema.Number.annotate({ "default": 50 }).check(Schema.isInt().annotate({ "expected": "an integer" })).check(Schema.isGreaterThanOrEqualTo(1).annotate({ "expected": "a value greater than or equal to 1" })).check(Schema.isLessThanOrEqualTo(100).annotate({ "expected": "a value less than or equal to 100" }))), "scope": Schema.optionalKey(Schema.Literals(["own", "all"]).annotate({ "default": "own" })), "userId": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" }))) })

export type ListTasks200 = { readonly "data": globalThis.ReadonlyArray<{ readonly "id": string, readonly "name": string, readonly "done": boolean, readonly "userId": string, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }>, readonly "meta": { readonly "nextCursor": string | null, readonly "hasMore": boolean } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListTasks200 = Schema.StructWithRest(Schema.Struct({ "data": Schema.Array(Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "name": Schema.String, "done": Schema.Boolean, "userId": Schema.String, "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])), "meta": Schema.StructWithRest(Schema.Struct({ "nextCursor": Schema.Union([Schema.String, Schema.Null]), "hasMore": Schema.Boolean }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListTasks400 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListTasks400 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListTasks401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListTasks401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListTasks403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListTasks403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListTasks422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListTasks422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CreateTaskRequestJson = { readonly "name": string, readonly "done"?: boolean } & { readonly [x: string]: Schema.Json }

export const CreateTaskRequestJson = Schema.StructWithRest(Schema.Struct({ "name": Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" })).check(Schema.isMaxCodePoints(500).annotate({ "expected": "a string with at most 500 code points" })), "done": Schema.optionalKey(Schema.Boolean.annotate({ "default": false })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CreateTask201 = { readonly "id": string, readonly "name": string, readonly "done": boolean, readonly "userId": string, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const CreateTask201 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "name": Schema.String, "done": Schema.Boolean, "userId": Schema.String, "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CreateTask401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CreateTask401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CreateTask403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CreateTask403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CreateTask422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CreateTask422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type LiveParams = { readonly "cursor"?: string, readonly "limit"?: number, readonly "scope"?: "own" | "all", readonly "userId"?: string }

export const LiveParams = Schema.Struct({ "cursor": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" }))), "limit": Schema.optionalKey(Schema.Number.annotate({ "default": 50 }).check(Schema.isInt().annotate({ "expected": "an integer" })).check(Schema.isGreaterThanOrEqualTo(1).annotate({ "expected": "a value greater than or equal to 1" })).check(Schema.isLessThanOrEqualTo(100).annotate({ "expected": "a value less than or equal to 100" }))), "scope": Schema.optionalKey(Schema.Literals(["own", "all"]).annotate({ "default": "own" })), "userId": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" }))) })

export type Live200Sse = string

export const Live200Sse = Schema.String

export type Live400 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const Live400 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type Live401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const Live401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type Live403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const Live403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type Live422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const Live422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type Live429 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const Live429 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type Live503 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const Live503 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetTaskPathParams = { readonly "id": string }

export const GetTaskPathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type GetTask200 = { readonly "id": string, readonly "name": string, readonly "done": boolean, readonly "userId": string, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const GetTask200 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "name": Schema.String, "done": Schema.Boolean, "userId": Schema.String, "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetTask401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetTask401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetTask403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetTask403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetTask404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetTask404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetTask422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetTask422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteTaskPathParams = { readonly "id": string }

export const DeleteTaskPathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type DeleteTask401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteTask401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteTask403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteTask403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteTask404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteTask404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteTask422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteTask422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateTaskPathParams = { readonly "id": string }

export const UpdateTaskPathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type UpdateTaskRequestJson = { readonly "name"?: string, readonly "done"?: boolean } & { readonly [x: string]: Schema.Json }

export const UpdateTaskRequestJson = Schema.StructWithRest(Schema.Struct({ "name": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" })).check(Schema.isMaxCodePoints(500).annotate({ "expected": "a string with at most 500 code points" }))), "done": Schema.optionalKey(Schema.Boolean) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateTask200 = { readonly "id": string, readonly "name": string, readonly "done": boolean, readonly "userId": string, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const UpdateTask200 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "name": Schema.String, "done": Schema.Boolean, "userId": Schema.String, "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateTask401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateTask401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateTask403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateTask403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateTask404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateTask404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UpdateTask422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UpdateTask422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListFilesParams = { readonly "cursor"?: string, readonly "limit"?: number, readonly "scope"?: "own" | "all", readonly "userId"?: string }

export const ListFilesParams = Schema.Struct({ "cursor": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" }))), "limit": Schema.optionalKey(Schema.Number.annotate({ "default": 50 }).check(Schema.isInt().annotate({ "expected": "an integer" })).check(Schema.isGreaterThanOrEqualTo(1).annotate({ "expected": "a value greater than or equal to 1" })).check(Schema.isLessThanOrEqualTo(100).annotate({ "expected": "a value less than or equal to 100" }))), "scope": Schema.optionalKey(Schema.Literals(["own", "all"]).annotate({ "default": "own" })), "userId": Schema.optionalKey(Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" }))) })

export type ListFiles200 = { readonly "data": globalThis.ReadonlyArray<{ readonly "id": string, readonly "userId": string, readonly "originalName": string, readonly "mimeType": string, readonly "sizeBytes": number, readonly "checksumSha256": string | null, readonly "status": "pending" | "ready", readonly "expiresAt": string | null, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }>, readonly "meta": { readonly "nextCursor": string | null, readonly "hasMore": boolean } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListFiles200 = Schema.StructWithRest(Schema.Struct({ "data": Schema.Array(Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "userId": Schema.String, "originalName": Schema.String, "mimeType": Schema.String, "sizeBytes": Schema.Int.check(Schema.isGreaterThanOrEqualTo(0).annotate({ "expected": "a value greater than or equal to 0" })), "checksumSha256": Schema.Union([Schema.String, Schema.Null]), "status": Schema.Literals(["pending", "ready"]), "expiresAt": Schema.Union([Schema.String, Schema.Null]).annotate({ "format": "date-time" }), "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])), "meta": Schema.StructWithRest(Schema.Struct({ "nextCursor": Schema.Union([Schema.String, Schema.Null]), "hasMore": Schema.Boolean }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListFiles400 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListFiles400 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListFiles401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListFiles401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListFiles403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListFiles403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type ListFiles422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const ListFiles422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UploadFileRequestFormData = { readonly "file": __ClientMultipartFile } & { readonly [x: string]: Schema.Json | __ClientMultipartFile }

export const UploadFileRequestFormData = Schema.StructWithRest(Schema.Struct({ "file": __ClientMultipartFile }), [Schema.Record(Schema.String, Schema.Union([Schema.Json.annotate({ "expected": "JSON value" }), __ClientMultipartFile]))])

export type UploadFile201 = { readonly "id": string, readonly "userId": string, readonly "originalName": string, readonly "mimeType": string, readonly "sizeBytes": number, readonly "checksumSha256": string | null, readonly "status": "pending" | "ready", readonly "expiresAt": string | null, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const UploadFile201 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "userId": Schema.String, "originalName": Schema.String, "mimeType": Schema.String, "sizeBytes": Schema.Int.check(Schema.isGreaterThanOrEqualTo(0).annotate({ "expected": "a value greater than or equal to 0" })), "checksumSha256": Schema.Union([Schema.String, Schema.Null]), "status": Schema.Literals(["pending", "ready"]), "expiresAt": Schema.Union([Schema.String, Schema.Null]).annotate({ "format": "date-time" }), "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UploadFile401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UploadFile401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UploadFile403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UploadFile403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UploadFile413 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UploadFile413 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UploadFile422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UploadFile422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type UploadFile429 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const UploadFile429 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUploadRequestJson = { readonly "originalName": string, readonly "mimeType": string, readonly "sizeBytes": number } & { readonly [x: string]: Schema.Json }

export const PresignFileUploadRequestJson = Schema.StructWithRest(Schema.Struct({ "originalName": Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" })).check(Schema.isMaxCodePoints(255).annotate({ "expected": "a string with at most 255 code points" })), "mimeType": Schema.String.check(Schema.isMinLength(1).annotate({ "expected": "a value with a length of at least 1" })), "sizeBytes": Schema.Int.check(Schema.isGreaterThan(0).annotate({ "expected": "a value greater than 0" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUpload201 = { readonly "file": { readonly "id": string, readonly "userId": string, readonly "originalName": string, readonly "mimeType": string, readonly "sizeBytes": number, readonly "checksumSha256": string | null, readonly "status": "pending" | "ready", readonly "expiresAt": string | null, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }, readonly "uploadUrl": string } & { readonly [x: string]: Schema.Json }

export const PresignFileUpload201 = Schema.StructWithRest(Schema.Struct({ "file": Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "userId": Schema.String, "originalName": Schema.String, "mimeType": Schema.String, "sizeBytes": Schema.Int.check(Schema.isGreaterThanOrEqualTo(0).annotate({ "expected": "a value greater than or equal to 0" })), "checksumSha256": Schema.Union([Schema.String, Schema.Null]), "status": Schema.Literals(["pending", "ready"]), "expiresAt": Schema.Union([Schema.String, Schema.Null]).annotate({ "format": "date-time" }), "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]), "uploadUrl": Schema.String }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUpload401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const PresignFileUpload401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUpload403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const PresignFileUpload403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUpload413 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const PresignFileUpload413 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUpload422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const PresignFileUpload422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type PresignFileUpload429 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const PresignFileUpload429 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUploadPathParams = { readonly "id": string }

export const CompleteFileUploadPathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type CompleteFileUpload200 = { readonly "id": string, readonly "userId": string, readonly "originalName": string, readonly "mimeType": string, readonly "sizeBytes": number, readonly "checksumSha256": string | null, readonly "status": "pending" | "ready", readonly "expiresAt": string | null, readonly "createdAt": string, readonly "updatedAt": string } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload200 = Schema.StructWithRest(Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }), "userId": Schema.String, "originalName": Schema.String, "mimeType": Schema.String, "sizeBytes": Schema.Int.check(Schema.isGreaterThanOrEqualTo(0).annotate({ "expected": "a value greater than or equal to 0" })), "checksumSha256": Schema.Union([Schema.String, Schema.Null]), "status": Schema.Literals(["pending", "ready"]), "expiresAt": Schema.Union([Schema.String, Schema.Null]).annotate({ "format": "date-time" }), "createdAt": Schema.String.annotate({ "format": "date-time" }), "updatedAt": Schema.String.annotate({ "format": "date-time" }) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUpload401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUpload403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUpload404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUpload409 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload409 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUpload413 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload413 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type CompleteFileUpload422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const CompleteFileUpload422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DownloadFilePathParams = { readonly "id": string }

export const DownloadFilePathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type DownloadFile401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DownloadFile401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DownloadFile403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DownloadFile403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DownloadFile404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DownloadFile404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DownloadFile409 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DownloadFile409 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DownloadFile422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DownloadFile422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetFileUrlPathParams = { readonly "id": string }

export const GetFileUrlPathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type GetFileUrl200 = { readonly "url": string, readonly "expiresInSeconds": number } & { readonly [x: string]: Schema.Json }

export const GetFileUrl200 = Schema.StructWithRest(Schema.Struct({ "url": Schema.String, "expiresInSeconds": Schema.Int.check(Schema.isGreaterThan(0).annotate({ "expected": "a value greater than 0" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetFileUrl401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetFileUrl401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetFileUrl403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetFileUrl403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetFileUrl404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetFileUrl404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetFileUrl409 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetFileUrl409 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type GetFileUrl422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const GetFileUrl422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteFilePathParams = { readonly "id": string }

export const DeleteFilePathParams = Schema.Struct({ "id": Schema.String.annotate({ "format": "uuid" }) })

export type DeleteFile401 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteFile401 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteFile403 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteFile403 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteFile404 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteFile404 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export type DeleteFile422 = { readonly "error": { readonly "code": string, readonly "message": string, readonly "requestId": string, readonly "details"?: Schema.Json } & { readonly [x: string]: Schema.Json } } & { readonly [x: string]: Schema.Json }

export const DeleteFile422 = Schema.StructWithRest(Schema.Struct({ "error": Schema.StructWithRest(Schema.Struct({ "code": Schema.String, "message": Schema.String, "requestId": Schema.String, "details": Schema.optionalKey(Schema.Json.annotate({ "expected": "JSON value" })) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))]) }), [Schema.Record(Schema.String, Schema.Json.annotate({ "expected": "JSON value" }))])

export interface OperationConfig {
  /**
   * Whether or not the response should be included in the value returned from
   * an operation.
   *
   * If set to `true`, a tuple of `[A, HttpClientResponse]` will be returned,
   * where `A` is the success type of the operation.
   *
   * If set to `false`, only the success type of the operation will be returned.
   */
  readonly includeResponse?: boolean | undefined
}

/**
 * A utility type which optionally includes the response in the return result
 * of an operation based upon the value of the `includeResponse` configuration
 * option.
 */
export type WithOptionalResponse<A, Config extends OperationConfig | undefined> = Config extends {
  readonly includeResponse: true
} ? [A, HttpClientResponse.HttpClientResponse]
  : Config extends { readonly includeResponse?: false | undefined } | undefined ? A
  : A | [A, HttpClientResponse.HttpClientResponse]

export const make = <E, R>(
  httpClient: HttpClient.HttpClient.With<E, R>,
  options: {
    readonly transformClient?: ((client: HttpClient.HttpClient.With<E, R>) => Effect.Effect<HttpClient.HttpClient.With<E, R>>) | undefined
  } = {}
): HonoOpenApiClient<E, R> => {
  const unexpectedStatus = (response: HttpClientResponse.HttpClientResponse) =>
    Effect.flatMap(
      Effect.orElseSucceed(response.json, () => "Unexpected status code"),
      (description) =>
        Effect.fail(
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.StatusCodeError({
              request: response.request,
              response,
              description: typeof description === "string" ? description : JSON.stringify(description),
            }),
          }),
        ),
    )
  const withResponse = <Config extends OperationConfig>(config: Config | undefined) => (
    f: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<any, any>,
  ): (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<any, any, R> => {
    const withOptionalResponse = (
      config?.includeResponse
        ? (response: HttpClientResponse.HttpClientResponse) => Effect.map(f(response), (a) => [a, response])
        : (response: HttpClientResponse.HttpClientResponse) => f(response)
    ) as any
    return options?.transformClient
      ? (request) =>
          Effect.flatMap(
            Effect.flatMap(options.transformClient!(httpClient), (client) => client.execute(request)),
            withOptionalResponse
          )
      : (request) => Effect.flatMap(httpClient.execute(request), withOptionalResponse)
  }
  const __encodePathParam = (
    name: string,
    value: unknown,
    style: "simple" | "label" | "matrix",
    explode: boolean,
  ): string => {
    const encode = (value: unknown): string => {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        throw new TypeError("Path parameters must be scalars or arrays of scalars")
      }
      return encodeURIComponent(String(value)).replace(/[!'()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase())
    }
    const values = Array.isArray(value) ? value.map(encode) : [encode(value)]
    if (values.length === 0) throw new TypeError("Path parameter arrays must be non-empty")
    switch (style) {
      case "simple": {
        const result = values.join(",")
        if (result === "") throw new TypeError("Path parameters must be non-empty")
        return result
      }
      case "label": return "." + values.join(explode ? "." : ",")
      case "matrix": {
        const prefix = ";" + encode(name)
        return explode
          ? values.map((value) => prefix + (value === "" ? "" : "=" + value)).join("")
          : prefix + "=" + values.join(",")
      }
    }
  }
  const __makePathRequest = (
    method: (url: string) => HttpClientRequest.HttpClientRequest,
    parameters: ReadonlyArray<unknown>,
    getPath: () => string,
  ) => Effect.suspend(() => {
    const fail = (description: string, cause?: unknown) => Effect.fail(
      new HttpClientError.HttpClientError({
        reason: new HttpClientError.InvalidUrlError({
          request: method(""),
          cause,
          description,
        }),
      }),
    )
    if (parameters.some((value) => typeof value === "string" && (value === "" || /^(?:\.|%2e){1,2}$/i.test(value)))) {
      return fail("Path parameters must be non-empty and cannot be dot segments")
    }
    let path: string
    try {
      path = getPath()
    } catch (cause) {
      return fail("Failed to encode path parameter", cause)
    }
    if (path.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))) {
      return fail("Request paths cannot contain dot segments")
    }
    return Effect.succeed(method(path))
  })
  const executeStreamRequest = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.suspend(() =>
      options.transformClient
        ? Effect.flatMap(options.transformClient(httpClient), (client) => HttpClient.filterStatusOk(client).execute(request))
        : HttpClient.filterStatusOk(httpClient).execute(request)
    )
  const sseRequest = <
     Type,
     DecodingServices
    >(
      schema: Schema.ConstraintDecoder<Type, DecodingServices>
    ) =>
    (
      request: HttpClientRequest.HttpClientRequest
    ): Stream.Stream<
      { readonly event: string; readonly id: string | undefined; readonly data: Type },
      E | HttpClientError.HttpClientError | SchemaError | Sse.Retry | Sse.SseError,
      R | DecodingServices
    > =>
      executeStreamRequest(request).pipe(
        Effect.map((response) => response.stream),
        Stream.unwrap,
        Stream.decodeText(),
        Stream.pipeThroughChannel(Sse.decodeDataSchema(schema))
      )
  const decodeBinary = (response: HttpClientResponse.HttpClientResponse) =>
    Effect.map(response.arrayBuffer, (buffer) => new Uint8Array(buffer))
  const binaryRequest = (request: HttpClientRequest.HttpClientRequest): Stream.Stream<Uint8Array, E | HttpClientError.HttpClientError, R> =>
    executeStreamRequest(request).pipe(
      Effect.map((response) => response.stream),
      Stream.unwrap
    )
  const decodeSuccess =
    <Schema extends Schema.Constraint>(schema: Schema) =>
    (response: HttpClientResponse.HttpClientResponse) =>
      HttpClientResponse.schemaBodyJson(schema)(response)
  const decodeError =
    <const Tag extends string, Schema extends Schema.Constraint>(tag: Tag, schema: Schema) =>
    (response: HttpClientResponse.HttpClientResponse) =>
      Effect.flatMap(
        HttpClientResponse.schemaBodyJson(schema)(response),
        (cause) => Effect.fail(HonoOpenApiClientError(tag, cause, response)),
      )
  return {
    httpClient,
    "getRoot": (options: Parameters<HonoOpenApiClient["getRoot"]>[0]) => HttpClientRequest.get("/").pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(GetRoot200),
      orElse: unexpectedStatus
    }))
    ),
    "getHealth": (options: Parameters<HonoOpenApiClient["getHealth"]>[0]) => HttpClientRequest.get("/health").pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(GetHealth200),
      orElse: unexpectedStatus
    }))
    ),
    "getReady": (options: Parameters<HonoOpenApiClient["getReady"]>[0]) => HttpClientRequest.get("/ready").pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(GetReady200),
      "503": decodeError("GetReady503", GetReady503),
      orElse: unexpectedStatus
    }))
    ),
    "getMe": (options: Parameters<HonoOpenApiClient["getMe"]>[0]) => HttpClientRequest.get("/api/v1/me").pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(GetMe200),
      "401": decodeError("GetMe401", GetMe401),
      "403": decodeError("GetMe403", GetMe403),
      orElse: unexpectedStatus
    }))
    ),
    "updateMe": (options: Parameters<HonoOpenApiClient["updateMe"]>[0]) => HttpClientRequest.patch("/api/v1/me").pipe(
      HttpClientRequest.bodyJsonUnsafe(options.payload),
      withResponse(options.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(UpdateMe200),
      "401": decodeError("UpdateMe401", UpdateMe401),
      "403": decodeError("UpdateMe403", UpdateMe403),
      "422": decodeError("UpdateMe422", UpdateMe422),
      orElse: unexpectedStatus
    }))
    ),
    "listTasks": (options: Parameters<HonoOpenApiClient["listTasks"]>[0]) => HttpClientRequest.get("/api/v1/tasks").pipe(
      HttpClientRequest.setUrlParams({ "cursor": options?.params?.["cursor"] as any, "limit": options?.params?.["limit"] as any, "scope": options?.params?.["scope"] as any, "userId": options?.params?.["userId"] as any }),
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(ListTasks200),
      "400": decodeError("ListTasks400", ListTasks400),
      "401": decodeError("ListTasks401", ListTasks401),
      "403": decodeError("ListTasks403", ListTasks403),
      "422": decodeError("ListTasks422", ListTasks422),
      orElse: unexpectedStatus
    }))
    ),
    "createTask": (options: Parameters<HonoOpenApiClient["createTask"]>[0]) => HttpClientRequest.post("/api/v1/tasks").pipe(
      HttpClientRequest.bodyJsonUnsafe(options.payload),
      withResponse(options.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(CreateTask201),
      "401": decodeError("CreateTask401", CreateTask401),
      "403": decodeError("CreateTask403", CreateTask403),
      "422": decodeError("CreateTask422", CreateTask422),
      orElse: unexpectedStatus
    }))
    ),
    "live": (options: Parameters<HonoOpenApiClient["live"]>[0]) => HttpClientRequest.get("/api/v1/tasks/live").pipe(
      HttpClientRequest.setUrlParams({ "cursor": options?.params?.["cursor"] as any, "limit": options?.params?.["limit"] as any, "scope": options?.params?.["scope"] as any, "userId": options?.params?.["userId"] as any }),
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "400": decodeError("Live400", Live400),
      "401": decodeError("Live401", Live401),
      "403": decodeError("Live403", Live403),
      "422": decodeError("Live422", Live422),
      "429": decodeError("Live429", Live429),
      "503": decodeError("Live503", Live503),
      orElse: unexpectedStatus
    }))
    ),
    "liveSse": (options) => HttpClientRequest.get("/api/v1/tasks/live").pipe(
      HttpClientRequest.setUrlParams({ "cursor": options?.params?.["cursor"] as any, "limit": options?.params?.["limit"] as any, "scope": options?.params?.["scope"] as any, "userId": options?.params?.["userId"] as any }),
      sseRequest(Live200Sse)
    ),
    "getTask": (id, options: Parameters<HonoOpenApiClient["getTask"]>[1]) => __makePathRequest(HttpClientRequest.get, [id], () => "/api/v1/tasks/" + __encodePathParam("id", id, "simple", false) + "").pipe(
    Effect.flatMap((request) => request.pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(GetTask200),
      "401": decodeError("GetTask401", GetTask401),
      "403": decodeError("GetTask403", GetTask403),
      "404": decodeError("GetTask404", GetTask404),
      "422": decodeError("GetTask422", GetTask422),
      orElse: unexpectedStatus
    }))
    ))
  ),
    "deleteTask": (id, options: Parameters<HonoOpenApiClient["deleteTask"]>[1]) => __makePathRequest(HttpClientRequest.delete, [id], () => "/api/v1/tasks/" + __encodePathParam("id", id, "simple", false) + "").pipe(
    Effect.flatMap((request) => request.pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "401": decodeError("DeleteTask401", DeleteTask401),
      "403": decodeError("DeleteTask403", DeleteTask403),
      "404": decodeError("DeleteTask404", DeleteTask404),
      "422": decodeError("DeleteTask422", DeleteTask422),
      "204": () => Effect.void,
      orElse: unexpectedStatus
    }))
    ))
  ),
    "updateTask": (id, options: Parameters<HonoOpenApiClient["updateTask"]>[1]) => __makePathRequest(HttpClientRequest.patch, [id], () => "/api/v1/tasks/" + __encodePathParam("id", id, "simple", false) + "").pipe(
    Effect.flatMap((request) => request.pipe(
      HttpClientRequest.bodyJsonUnsafe(options.payload),
      withResponse(options.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(UpdateTask200),
      "401": decodeError("UpdateTask401", UpdateTask401),
      "403": decodeError("UpdateTask403", UpdateTask403),
      "404": decodeError("UpdateTask404", UpdateTask404),
      "422": decodeError("UpdateTask422", UpdateTask422),
      orElse: unexpectedStatus
    }))
    ))
  ),
    "listFiles": (options: Parameters<HonoOpenApiClient["listFiles"]>[0]) => HttpClientRequest.get("/api/v1/files").pipe(
      HttpClientRequest.setUrlParams({ "cursor": options?.params?.["cursor"] as any, "limit": options?.params?.["limit"] as any, "scope": options?.params?.["scope"] as any, "userId": options?.params?.["userId"] as any }),
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(ListFiles200),
      "400": decodeError("ListFiles400", ListFiles400),
      "401": decodeError("ListFiles401", ListFiles401),
      "403": decodeError("ListFiles403", ListFiles403),
      "422": decodeError("ListFiles422", ListFiles422),
      orElse: unexpectedStatus
    }))
    ),
    "uploadFile": (options: Parameters<HonoOpenApiClient["uploadFile"]>[0]) => HttpClientRequest.post("/api/v1/files").pipe(
      HttpClientRequest.bodyFormDataRecord(options.payload as any),
      withResponse(options.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(UploadFile201),
      "401": decodeError("UploadFile401", UploadFile401),
      "403": decodeError("UploadFile403", UploadFile403),
      "413": decodeError("UploadFile413", UploadFile413),
      "422": decodeError("UploadFile422", UploadFile422),
      "429": decodeError("UploadFile429", UploadFile429),
      orElse: unexpectedStatus
    }))
    ),
    "presignFileUpload": (options: Parameters<HonoOpenApiClient["presignFileUpload"]>[0]) => HttpClientRequest.post("/api/v1/files/presign").pipe(
      HttpClientRequest.bodyJsonUnsafe(options.payload),
      withResponse(options.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(PresignFileUpload201),
      "401": decodeError("PresignFileUpload401", PresignFileUpload401),
      "403": decodeError("PresignFileUpload403", PresignFileUpload403),
      "413": decodeError("PresignFileUpload413", PresignFileUpload413),
      "422": decodeError("PresignFileUpload422", PresignFileUpload422),
      "429": decodeError("PresignFileUpload429", PresignFileUpload429),
      orElse: unexpectedStatus
    }))
    ),
    "completeFileUpload": (id, options: Parameters<HonoOpenApiClient["completeFileUpload"]>[1]) => __makePathRequest(HttpClientRequest.post, [id], () => "/api/v1/files/" + __encodePathParam("id", id, "simple", false) + "/complete").pipe(
    Effect.flatMap((request) => request.pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(CompleteFileUpload200),
      "401": decodeError("CompleteFileUpload401", CompleteFileUpload401),
      "403": decodeError("CompleteFileUpload403", CompleteFileUpload403),
      "404": decodeError("CompleteFileUpload404", CompleteFileUpload404),
      "409": decodeError("CompleteFileUpload409", CompleteFileUpload409),
      "413": decodeError("CompleteFileUpload413", CompleteFileUpload413),
      "422": decodeError("CompleteFileUpload422", CompleteFileUpload422),
      orElse: unexpectedStatus
    }))
    ))
  ),
    "downloadFile": (id, options: Parameters<HonoOpenApiClient["downloadFile"]>[1]) => __makePathRequest(HttpClientRequest.get, [id], () => "/api/v1/files/" + __encodePathParam("id", id, "simple", false) + "/download").pipe(
    Effect.flatMap((request) => request.pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeBinary,
      "401": decodeError("DownloadFile401", DownloadFile401),
      "403": decodeError("DownloadFile403", DownloadFile403),
      "404": decodeError("DownloadFile404", DownloadFile404),
      "409": decodeError("DownloadFile409", DownloadFile409),
      "422": decodeError("DownloadFile422", DownloadFile422),
      orElse: unexpectedStatus
    }))
    ))
  ),
    "downloadFileStream": (id) => Stream.unwrap(__makePathRequest(HttpClientRequest.get, [id], () => "/api/v1/files/" + __encodePathParam("id", id, "simple", false) + "/download").pipe(
    Effect.map((request) => request.pipe(
      binaryRequest
    ))
  )),
    "getFileUrl": (id, options: Parameters<HonoOpenApiClient["getFileUrl"]>[1]) => __makePathRequest(HttpClientRequest.get, [id], () => "/api/v1/files/" + __encodePathParam("id", id, "simple", false) + "/url").pipe(
    Effect.flatMap((request) => request.pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "2xx": decodeSuccess(GetFileUrl200),
      "401": decodeError("GetFileUrl401", GetFileUrl401),
      "403": decodeError("GetFileUrl403", GetFileUrl403),
      "404": decodeError("GetFileUrl404", GetFileUrl404),
      "409": decodeError("GetFileUrl409", GetFileUrl409),
      "422": decodeError("GetFileUrl422", GetFileUrl422),
      orElse: unexpectedStatus
    }))
    ))
  ),
    "deleteFile": (id, options: Parameters<HonoOpenApiClient["deleteFile"]>[1]) => __makePathRequest(HttpClientRequest.delete, [id], () => "/api/v1/files/" + __encodePathParam("id", id, "simple", false) + "").pipe(
    Effect.flatMap((request) => request.pipe(
      withResponse(options?.config)(HttpClientResponse.matchStatus({
      "401": decodeError("DeleteFile401", DeleteFile401),
      "403": decodeError("DeleteFile403", DeleteFile403),
      "404": decodeError("DeleteFile404", DeleteFile404),
      "422": decodeError("DeleteFile422", DeleteFile422),
      "204": () => Effect.void,
      orElse: unexpectedStatus
    }))
    ))
  )
  }
}

export interface HonoOpenApiClient<E = HttpClientError.HttpClientError, R = never> {
  readonly httpClient: HttpClient.HttpClient.With<E, R>
  readonly "getRoot": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<GetRoot200, Config>, E | HttpClientError.HttpClientError | SchemaError, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<GetRoot200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError, R>;
  }
  readonly "getHealth": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<GetHealth200, Config>, E | HttpClientError.HttpClientError | SchemaError, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<GetHealth200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError, R>;
  }
  readonly "getReady": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<GetReady200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetReady503", GetReady503>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<GetReady200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetReady503", GetReady503>, R>;
  }
  readonly "getMe": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<GetMe200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetMe401", GetMe401> | HonoOpenApiClientError<"GetMe403", GetMe403>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<GetMe200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetMe401", GetMe401> | HonoOpenApiClientError<"GetMe403", GetMe403>, R>;
  }
  readonly "updateMe": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof UpdateMeRequestJson.Encoded; readonly config: Config }): Effect.Effect<WithOptionalResponse<UpdateMe200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"UpdateMe401", UpdateMe401> | HonoOpenApiClientError<"UpdateMe403", UpdateMe403> | HonoOpenApiClientError<"UpdateMe422", UpdateMe422>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof UpdateMeRequestJson.Encoded; readonly config?: Config | undefined }): Effect.Effect<WithOptionalResponse<UpdateMe200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"UpdateMe401", UpdateMe401> | HonoOpenApiClientError<"UpdateMe403", UpdateMe403> | HonoOpenApiClientError<"UpdateMe422", UpdateMe422>, R>;
  }
  readonly "listTasks": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly params?: typeof ListTasksParams.Encoded | undefined; readonly config: Config }): Effect.Effect<WithOptionalResponse<ListTasks200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"ListTasks400", ListTasks400> | HonoOpenApiClientError<"ListTasks401", ListTasks401> | HonoOpenApiClientError<"ListTasks403", ListTasks403> | HonoOpenApiClientError<"ListTasks422", ListTasks422>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly params?: typeof ListTasksParams.Encoded | undefined; readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<ListTasks200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"ListTasks400", ListTasks400> | HonoOpenApiClientError<"ListTasks401", ListTasks401> | HonoOpenApiClientError<"ListTasks403", ListTasks403> | HonoOpenApiClientError<"ListTasks422", ListTasks422>, R>;
  }
  readonly "createTask": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof CreateTaskRequestJson.Encoded; readonly config: Config }): Effect.Effect<WithOptionalResponse<CreateTask201, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"CreateTask401", CreateTask401> | HonoOpenApiClientError<"CreateTask403", CreateTask403> | HonoOpenApiClientError<"CreateTask422", CreateTask422>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof CreateTaskRequestJson.Encoded; readonly config?: Config | undefined }): Effect.Effect<WithOptionalResponse<CreateTask201, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"CreateTask401", CreateTask401> | HonoOpenApiClientError<"CreateTask403", CreateTask403> | HonoOpenApiClientError<"CreateTask422", CreateTask422>, R>;
  }
  readonly "live": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly params?: typeof LiveParams.Encoded | undefined; readonly config: Config }): Effect.Effect<WithOptionalResponse<void, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"Live400", Live400> | HonoOpenApiClientError<"Live401", Live401> | HonoOpenApiClientError<"Live403", Live403> | HonoOpenApiClientError<"Live422", Live422> | HonoOpenApiClientError<"Live429", Live429> | HonoOpenApiClientError<"Live503", Live503>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly params?: typeof LiveParams.Encoded | undefined; readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<void, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"Live400", Live400> | HonoOpenApiClientError<"Live401", Live401> | HonoOpenApiClientError<"Live403", Live403> | HonoOpenApiClientError<"Live422", Live422> | HonoOpenApiClientError<"Live429", Live429> | HonoOpenApiClientError<"Live503", Live503>, R>;
  }
  readonly "liveSse": (options: { readonly params?: typeof LiveParams.Encoded | undefined } | undefined) => Stream.Stream<{ readonly event: string; readonly id: string | undefined; readonly data: Live200Sse }, E | HttpClientError.HttpClientError | SchemaError | Sse.Retry | Sse.SseError, R | typeof Live200Sse.DecodingServices>
  readonly "getTask": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof GetTaskPathParams.Encoded)["id"], options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<GetTask200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetTask401", GetTask401> | HonoOpenApiClientError<"GetTask403", GetTask403> | HonoOpenApiClientError<"GetTask404", GetTask404> | HonoOpenApiClientError<"GetTask422", GetTask422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof GetTaskPathParams.Encoded)["id"], options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<GetTask200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetTask401", GetTask401> | HonoOpenApiClientError<"GetTask403", GetTask403> | HonoOpenApiClientError<"GetTask404", GetTask404> | HonoOpenApiClientError<"GetTask422", GetTask422>, R>;
  }
  readonly "deleteTask": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof DeleteTaskPathParams.Encoded)["id"], options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<void, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"DeleteTask401", DeleteTask401> | HonoOpenApiClientError<"DeleteTask403", DeleteTask403> | HonoOpenApiClientError<"DeleteTask404", DeleteTask404> | HonoOpenApiClientError<"DeleteTask422", DeleteTask422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof DeleteTaskPathParams.Encoded)["id"], options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<void, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"DeleteTask401", DeleteTask401> | HonoOpenApiClientError<"DeleteTask403", DeleteTask403> | HonoOpenApiClientError<"DeleteTask404", DeleteTask404> | HonoOpenApiClientError<"DeleteTask422", DeleteTask422>, R>;
  }
  readonly "updateTask": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof UpdateTaskPathParams.Encoded)["id"], options: { readonly payload: typeof UpdateTaskRequestJson.Encoded; readonly config: Config }): Effect.Effect<WithOptionalResponse<UpdateTask200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"UpdateTask401", UpdateTask401> | HonoOpenApiClientError<"UpdateTask403", UpdateTask403> | HonoOpenApiClientError<"UpdateTask404", UpdateTask404> | HonoOpenApiClientError<"UpdateTask422", UpdateTask422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof UpdateTaskPathParams.Encoded)["id"], options: { readonly payload: typeof UpdateTaskRequestJson.Encoded; readonly config?: Config | undefined }): Effect.Effect<WithOptionalResponse<UpdateTask200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"UpdateTask401", UpdateTask401> | HonoOpenApiClientError<"UpdateTask403", UpdateTask403> | HonoOpenApiClientError<"UpdateTask404", UpdateTask404> | HonoOpenApiClientError<"UpdateTask422", UpdateTask422>, R>;
  }
  readonly "listFiles": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly params?: typeof ListFilesParams.Encoded | undefined; readonly config: Config }): Effect.Effect<WithOptionalResponse<ListFiles200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"ListFiles400", ListFiles400> | HonoOpenApiClientError<"ListFiles401", ListFiles401> | HonoOpenApiClientError<"ListFiles403", ListFiles403> | HonoOpenApiClientError<"ListFiles422", ListFiles422>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly params?: typeof ListFilesParams.Encoded | undefined; readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<ListFiles200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"ListFiles400", ListFiles400> | HonoOpenApiClientError<"ListFiles401", ListFiles401> | HonoOpenApiClientError<"ListFiles403", ListFiles403> | HonoOpenApiClientError<"ListFiles422", ListFiles422>, R>;
  }
  readonly "uploadFile": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof UploadFileRequestFormData.Encoded; readonly config: Config }): Effect.Effect<WithOptionalResponse<UploadFile201, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"UploadFile401", UploadFile401> | HonoOpenApiClientError<"UploadFile403", UploadFile403> | HonoOpenApiClientError<"UploadFile413", UploadFile413> | HonoOpenApiClientError<"UploadFile422", UploadFile422> | HonoOpenApiClientError<"UploadFile429", UploadFile429>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof UploadFileRequestFormData.Encoded; readonly config?: Config | undefined }): Effect.Effect<WithOptionalResponse<UploadFile201, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"UploadFile401", UploadFile401> | HonoOpenApiClientError<"UploadFile403", UploadFile403> | HonoOpenApiClientError<"UploadFile413", UploadFile413> | HonoOpenApiClientError<"UploadFile422", UploadFile422> | HonoOpenApiClientError<"UploadFile429", UploadFile429>, R>;
  }
  readonly "presignFileUpload": {
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof PresignFileUploadRequestJson.Encoded; readonly config: Config }): Effect.Effect<WithOptionalResponse<PresignFileUpload201, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"PresignFileUpload401", PresignFileUpload401> | HonoOpenApiClientError<"PresignFileUpload403", PresignFileUpload403> | HonoOpenApiClientError<"PresignFileUpload413", PresignFileUpload413> | HonoOpenApiClientError<"PresignFileUpload422", PresignFileUpload422> | HonoOpenApiClientError<"PresignFileUpload429", PresignFileUpload429>, R>;
    <Config extends OperationConfig | undefined = undefined>(options: { readonly payload: typeof PresignFileUploadRequestJson.Encoded; readonly config?: Config | undefined }): Effect.Effect<WithOptionalResponse<PresignFileUpload201, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"PresignFileUpload401", PresignFileUpload401> | HonoOpenApiClientError<"PresignFileUpload403", PresignFileUpload403> | HonoOpenApiClientError<"PresignFileUpload413", PresignFileUpload413> | HonoOpenApiClientError<"PresignFileUpload422", PresignFileUpload422> | HonoOpenApiClientError<"PresignFileUpload429", PresignFileUpload429>, R>;
  }
  readonly "completeFileUpload": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof CompleteFileUploadPathParams.Encoded)["id"], options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<CompleteFileUpload200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"CompleteFileUpload401", CompleteFileUpload401> | HonoOpenApiClientError<"CompleteFileUpload403", CompleteFileUpload403> | HonoOpenApiClientError<"CompleteFileUpload404", CompleteFileUpload404> | HonoOpenApiClientError<"CompleteFileUpload409", CompleteFileUpload409> | HonoOpenApiClientError<"CompleteFileUpload413", CompleteFileUpload413> | HonoOpenApiClientError<"CompleteFileUpload422", CompleteFileUpload422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof CompleteFileUploadPathParams.Encoded)["id"], options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<CompleteFileUpload200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"CompleteFileUpload401", CompleteFileUpload401> | HonoOpenApiClientError<"CompleteFileUpload403", CompleteFileUpload403> | HonoOpenApiClientError<"CompleteFileUpload404", CompleteFileUpload404> | HonoOpenApiClientError<"CompleteFileUpload409", CompleteFileUpload409> | HonoOpenApiClientError<"CompleteFileUpload413", CompleteFileUpload413> | HonoOpenApiClientError<"CompleteFileUpload422", CompleteFileUpload422>, R>;
  }
  readonly "downloadFile": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof DownloadFilePathParams.Encoded)["id"], options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<Uint8Array, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"DownloadFile401", DownloadFile401> | HonoOpenApiClientError<"DownloadFile403", DownloadFile403> | HonoOpenApiClientError<"DownloadFile404", DownloadFile404> | HonoOpenApiClientError<"DownloadFile409", DownloadFile409> | HonoOpenApiClientError<"DownloadFile422", DownloadFile422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof DownloadFilePathParams.Encoded)["id"], options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<Uint8Array, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"DownloadFile401", DownloadFile401> | HonoOpenApiClientError<"DownloadFile403", DownloadFile403> | HonoOpenApiClientError<"DownloadFile404", DownloadFile404> | HonoOpenApiClientError<"DownloadFile409", DownloadFile409> | HonoOpenApiClientError<"DownloadFile422", DownloadFile422>, R>;
  }
  readonly "downloadFileStream": (id: (typeof DownloadFilePathParams.Encoded)["id"]) => Stream.Stream<Uint8Array, E | HttpClientError.HttpClientError, R>
  readonly "getFileUrl": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof GetFileUrlPathParams.Encoded)["id"], options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<GetFileUrl200, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetFileUrl401", GetFileUrl401> | HonoOpenApiClientError<"GetFileUrl403", GetFileUrl403> | HonoOpenApiClientError<"GetFileUrl404", GetFileUrl404> | HonoOpenApiClientError<"GetFileUrl409", GetFileUrl409> | HonoOpenApiClientError<"GetFileUrl422", GetFileUrl422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof GetFileUrlPathParams.Encoded)["id"], options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<GetFileUrl200, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"GetFileUrl401", GetFileUrl401> | HonoOpenApiClientError<"GetFileUrl403", GetFileUrl403> | HonoOpenApiClientError<"GetFileUrl404", GetFileUrl404> | HonoOpenApiClientError<"GetFileUrl409", GetFileUrl409> | HonoOpenApiClientError<"GetFileUrl422", GetFileUrl422>, R>;
  }
  readonly "deleteFile": {
    <Config extends OperationConfig | undefined = undefined>(id: (typeof DeleteFilePathParams.Encoded)["id"], options: { readonly config: Config }): Effect.Effect<WithOptionalResponse<void, Config>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"DeleteFile401", DeleteFile401> | HonoOpenApiClientError<"DeleteFile403", DeleteFile403> | HonoOpenApiClientError<"DeleteFile404", DeleteFile404> | HonoOpenApiClientError<"DeleteFile422", DeleteFile422>, R>;
    <Config extends OperationConfig | undefined = undefined>(id: (typeof DeleteFilePathParams.Encoded)["id"], options: { readonly config?: Config | undefined } | undefined): Effect.Effect<WithOptionalResponse<void, Config | undefined>, E | HttpClientError.HttpClientError | SchemaError | HonoOpenApiClientError<"DeleteFile401", DeleteFile401> | HonoOpenApiClientError<"DeleteFile403", DeleteFile403> | HonoOpenApiClientError<"DeleteFile404", DeleteFile404> | HonoOpenApiClientError<"DeleteFile422", DeleteFile422>, R>;
  }
}

export interface HonoOpenApiClientError<Tag extends string, E> {
  readonly _tag: Tag
  readonly request: HttpClientRequest.HttpClientRequest
  readonly response: HttpClientResponse.HttpClientResponse
  readonly cause: E
}

class HonoOpenApiClientErrorImpl extends Data.Error<{
  _tag: string
  cause: any
  request: HttpClientRequest.HttpClientRequest
  response: HttpClientResponse.HttpClientResponse
}> {}

export const HonoOpenApiClientError = <Tag extends string, E>(
  tag: Tag,
  cause: E,
  response: HttpClientResponse.HttpClientResponse,
): HonoOpenApiClientError<Tag, E> =>
  new HonoOpenApiClientErrorImpl({
    _tag: tag,
    cause,
    response,
    request: response.request,
  }) as any

