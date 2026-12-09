import { z } from 'zod'

import { DEFAULT_GROUP_NAME } from '@/constants'

import { ApiRequestFormData, HTTP_METHODS, hasBody } from './ApiRequest.utils'
import { FormField } from './formData'

const KeyValueSchema = z.object({
  key: z.string(),
  value: z.string().optional(),
  disabled: z.boolean().optional(),
})

// Postman's Authorization tab: set on the request, or inherited from the
// folder or collection above it.
const AuthEntrySchema = z.object({ key: z.string(), value: z.unknown() })
const AuthSchema = z.object({
  type: z.string(),
  bearer: AuthEntrySchema.array().optional(),
  apikey: AuthEntrySchema.array().optional(),
  basic: AuthEntrySchema.array().optional(),
})

type Auth = z.infer<typeof AuthSchema>

const CollectionSchema = z.object({
  auth: AuthSchema.nullish(),
  // Parsed one by one below, so a single unsupported entry doesn't fail the file.
  item: z.array(z.unknown()),
  variable: KeyValueSchema.array().optional(),
})

// Environment exports use `values` / `enabled` instead of `variable` / `disabled`.
const EnvironmentSchema = z.object({
  values: z
    .object({
      key: z.string(),
      value: z.string().optional(),
      enabled: z.boolean().optional(),
    })
    .array(),
})

const RequestSchema = z.object({
  auth: AuthSchema.nullish(),
  method: z.string().optional(),
  header: KeyValueSchema.array().optional(),
  url: z.union([z.string(), z.object({ raw: z.string() })]),
  body: z
    .object({
      mode: z.string().optional(),
      raw: z.string().optional(),
      urlencoded: KeyValueSchema.array().optional(),
      formdata: KeyValueSchema.extend({
        type: z.string().optional(),
        src: z.union([z.string(), z.string().array()]).nullish(),
        contentType: z.string().optional(),
      })
        .array()
        .optional(),
    })
    .optional(),
})

type KeyValue = z.infer<typeof KeyValueSchema>
type PostmanRequest = z.infer<typeof RequestSchema>

export type PostmanVariables = Record<string, string>

export type PostmanRequestData = ApiRequestFormData & {
  /** The item's name in the collection, what a later sync matches on. */
  name: string
}

export interface PostmanImport {
  requests: PostmanRequestData[]
  /**
   * Requests we can't turn into a valid one: an undefined `{{variable}}`, a
   * method k6 Studio doesn't support, or a body mode we can't reproduce
   * (file).
   */
  skipped: number
  /**
   * Form-data file fields imported without content: the collection only keeps
   * the path of the file on the machine that exported it.
   */
  missingFiles: number
}

/**
 * Reads the variables out of a Postman environment export, so `{{baseUrl}}` and
 * friends resolve for collections that keep them outside the collection file.
 * Returns null when the JSON isn't an environment.
 */
export function parsePostmanEnvironment(json: string): PostmanVariables | null {
  const environment = parseJson(EnvironmentSchema, json)

  if (environment === null) {
    return null
  }

  return Object.fromEntries(
    environment.values
      .filter(({ enabled }) => enabled !== false)
      .map(({ key, value = '' }) => [key, value])
  )
}

/**
 * Turns a Postman collection export (schema v2.x) into form data, so an
 * existing collection can be loaded instead of retyping every request.
 * Environment variables win over the collection's own, like in Postman.
 * Returns null when the JSON isn't a collection.
 */
export function parsePostman(
  json: string,
  environment: PostmanVariables = {},
  /**
   * Set when syncing into an existing script: these variables (its
   * correlation and test data names) stay `{name}` placeholders instead of
   * taking Postman's stale values, and so does any variable left undefined.
   */
  keepVariables?: ReadonlySet<string>
): PostmanImport | null {
  const collection = parseJson(CollectionSchema, json)

  if (collection === null) {
    return null
  }

  // First match wins in `resolve`, so the environment comes first to override.
  const variables = [
    ...Object.entries(environment),
    ...enabled(collection.variable ?? []).map(
      ({ key, value = '' }) => [key, value] as const
    ),
  ].filter(
    // An empty value is one a script sets at run time (a token, an id), so
    // when syncing it stays a placeholder like the script's own variables.
    ([key, value]) =>
      !keepVariables || (!keepVariables.has(key) && value !== '')
  )
  const resolve = (value: string) => {
    const resolved = variables.reduce(
      (result, [key, replacement]) =>
        result.replaceAll(`{{${key}}}`, replacement),
      value
    )

    return keepVariables
      ? resolved.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, '{$1}')
      : resolved
  }

  const requests: PostmanRequestData[] = []
  let skipped = 0

  for (const { request: entry, group, name, auth } of collectRequests(
    collection.item,
    DEFAULT_GROUP_NAME,
    collection.auth ?? undefined
  )) {
    const request = toApiRequest(entry, group, resolve, auth)

    if (request === null) {
      skipped++
    } else {
      requests.push({ ...request, name })
    }
  }

  const missingFiles = requests
    .flatMap(({ formFields = [] }) => formFields)
    .filter(({ type }) => type === 'file').length

  return { requests, skipped, missingFiles }
}

function parseJson<T>(schema: z.ZodType<T>, json: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(json))

    return result.success ? result.data : null
  } catch {
    return null
  }
}

// Folders nest arbitrarily deep, each level holding `item` and/or `request`.
// The innermost folder name becomes the group, so a collection's structure
// shows up as `group()` calls in the script.
function collectRequests(
  items: unknown,
  group: string = DEFAULT_GROUP_NAME,
  auth?: Auth
): Array<{ request: unknown; group: string; name: string; auth?: Auth }> {
  if (!Array.isArray(items)) {
    return []
  }

  return items.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) {
      return []
    }

    const {
      request,
      item: children,
      name,
      auth: own,
    } = item as Record<string, unknown>

    const trimmed = typeof name === 'string' ? name.trim() : ''
    const childGroup = trimmed || group
    // A folder's own auth applies below it; `inherit` keeps the parent's.
    const parsedAuth = AuthSchema.safeParse(own)
    const childAuth =
      parsedAuth.success && parsedAuth.data.type !== 'inherit'
        ? parsedAuth.data
        : auth

    return [
      ...(request === undefined
        ? []
        : [{ request, group, name: trimmed, auth }]),
      ...collectRequests(children, childGroup, childAuth),
    ]
  })
}

function toApiRequest(
  entry: unknown,
  group: string,
  resolve: (value: string) => string,
  inherited?: Auth
): ApiRequestFormData | null {
  const parsed = RequestSchema.safeParse(entry)

  if (!parsed.success) {
    return null
  }

  const auth =
    parsed.data.auth && parsed.data.auth.type !== 'inherit'
      ? parsed.data.auth
      : inherited
  const headers = withAuth(toHeaders(parsed.data, resolve), auth, resolve)

  const { method: rawMethod = 'GET', url, body } = parsed.data
  const method = HTTP_METHODS.find((known) => known === rawMethod.toUpperCase())

  if (method === undefined) {
    return null
  }

  const resolvedUrl = resolve(typeof url === 'string' ? url : url.raw)

  if (!isHttpUrl(resolvedUrl)) {
    return null
  }

  if (hasBody(method) && body?.mode === 'formdata') {
    return {
      method,
      url: resolvedUrl,
      headers,
      content: '',
      bodyType: 'form-data',
      formFields: toFormFields(body.formdata ?? [], resolve),
      group,
    }
  }

  const content = hasBody(method) ? toContent(body, resolve) : ''

  if (content === null) {
    return null
  }

  return {
    method,
    url: resolvedUrl,
    headers,
    content,
    group,
  }
}

function authValue(entries: Auth['bearer'], key: string) {
  const value = entries?.find((entry) => entry.key === key)?.value

  return typeof value === 'string' ? value : ''
}

/**
 * Turns the Authorization tab into the header Postman would send. A header
 * set by hand wins, like in Postman. ponytail: header auth only (bearer,
 * basic, API key in header); OAuth and the rest are left to the request.
 */
function withAuth(
  headers: Array<{ name: string; value: string }>,
  auth: Auth | undefined,
  resolve: (value: string) => string
) {
  const add = (name: string, value: string) =>
    headers.some((header) => header.name.toLowerCase() === name.toLowerCase())
      ? headers
      : [...headers, { name, value }]

  switch (auth?.type) {
    case 'bearer':
      return add(
        'Authorization',
        `Bearer ${resolve(authValue(auth.bearer, 'token'))}`
      )

    case 'basic': {
      const user = resolve(authValue(auth.basic, 'username'))
      const password = resolve(authValue(auth.basic, 'password'))

      return add('Authorization', `Basic ${btoa(`${user}:${password}`)}`)
    }

    case 'apikey':
      return authValue(auth.apikey, 'in') === 'query'
        ? headers
        : add(
            authValue(auth.apikey, 'key'),
            resolve(authValue(auth.apikey, 'value'))
          )

    default:
      return headers
  }
}

function toHeaders(
  { header = [], body }: PostmanRequest,
  resolve: (value: string) => string
) {
  const headers = enabled(header)
    .filter(({ key }) => key.trim() !== '')
    .map(({ key, value = '' }) => ({ name: key.trim(), value: resolve(value) }))

  // Postman implies it from the body mode, `toRequest` would guess text/plain.
  if (
    body?.mode === 'urlencoded' &&
    !headers.some(({ name }) => name.toLowerCase() === 'content-type')
  ) {
    headers.push({
      name: 'content-type',
      value: 'application/x-www-form-urlencoded',
    })
  }

  return headers
}

function toFormFields(
  formdata: NonNullable<NonNullable<PostmanRequest['body']>['formdata']>,
  resolve: (value: string) => string
): FormField[] {
  return enabled(formdata).map(
    ({ key, value = '', type, src, contentType }) => {
      if (type !== 'file') {
        return {
          name: key,
          type: 'text',
          value: resolve(value),
          fileName: '',
          contentType: '',
        }
      }

      // ponytail: only the name of the first file, attached again in Edit.
      const path = (Array.isArray(src) ? src[0] : src) ?? ''

      return {
        name: key,
        type: 'file',
        value: '',
        fileName: path.split(/[\\/]/).pop() ?? '',
        contentType: contentType ?? '',
      }
    }
  )
}

// Null means the body can't be reproduced, so the request is skipped.
function toContent(
  body: PostmanRequest['body'],
  resolve: (value: string) => string
): string | null {
  switch (body?.mode) {
    case undefined:
    case 'raw':
      return resolve(body?.raw ?? '')

    case 'urlencoded':
      return (
        enabled(body.urlencoded ?? [])
          .map(
            ({ key, value = '' }) =>
              `${encodeURIComponent(key)}=${encodeURIComponent(resolve(value))}`
          )
          .join('&')
          // A `{name}` placeholder is filled in by the script, not sent as is.
          .replace(/%7B([A-Za-z0-9_]+)%7D/g, '{$1}')
      )

    default:
      return null
  }
}

function enabled<T extends KeyValue>(values: T[]) {
  return values.filter(({ disabled }) => disabled !== true)
}

function isHttpUrl(url: string) {
  try {
    const { protocol } = new URL(url)

    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}
