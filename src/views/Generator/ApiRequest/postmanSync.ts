import { ProxyData } from '@/types'

import { toProxyData } from './ApiRequest.utils'
import { PostmanRequestData } from './parsePostman'

export { postmanLinkError } from './postmanLink'

const SECRET = /pass|pwd|secret|token|key|auth|cookie|session/i

/**
 * The environment is saved in the .k6g, so secrets stay out: the script gets
 * credentials from its CSV and tokens from correlation rules, and anything
 * left unresolved becomes a `{name}` placeholder the validator points at.
 */
export function withoutSecrets(variables: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(variables).filter(([key]) => !SECRET.test(key))
  )
}

/** Downloads the collection; main adds the API key, which never comes here. */
export function fetchPostmanCollection(link: string): Promise<string> {
  return window.studio.postman.fetchCollection(link.trim())
}

export interface PostmanSyncResult {
  manualRequests: ProxyData[]
  /** Requests no longer in the collection, to switch off. */
  removedIds: string[]
  added: number
  changed: number
  removed: number
}

/**
 * Brings the manual requests in line with the collection while keeping what
 * the script built on top of them: a matched request keeps its id (so rules,
 * overrides and disabled state stay attached) and its last response.
 *
 * Matching: by Postman item name once a request has synced, which survives a
 * URL change; before that by method + path, in the same group first and then
 * in any group, since Postman folders rarely mirror the script's transactions.
 * A matched request keeps the script's group: that is its transaction.
 */
export function mergePostmanRequests(
  current: ProxyData[],
  incoming: PostmanRequestData[],
  at: number
): PostmanSyncResult {
  // Scripts from the sheet skill reference uuid variables directly; keep that
  // form so those requests don't read as changed on every sync.
  const directVars = new Set(
    current.flatMap((request) =>
      [...JSON.stringify(request.request).matchAll(DIRECT_VAR)].map(
        ([, name]) => name!
      )
    )
  )
  const toDirect = (text: string) =>
    [...directVars].reduce(
      (result, name) =>
        result.replaceAll(`{${name}}`, `\${correlation_vars['${name}']}`),
      text
    )

  const used = new Set<string>()
  const byName = occurrenceIndex(
    current.filter(
      (request) => request.source === 'postman' && request.postmanName
    ),
    (request) => request.postmanName ?? ''
  )
  // LoadRunner imports belong to their own importer, never to Postman.
  const claimable = current.filter((request) => request.source !== 'vugen')
  const byPath = occurrenceIndex(claimable, pathKey)
  const byPathAnyGroup = occurrenceIndex(claimable, methodAndPath)

  const replacements = new Map<string, ProxyData>()
  const added: ProxyData[] = []
  let changed = 0

  const candidates = incoming.map((data) => {
    const proxy = toProxyData(data)
    const next: ProxyData = {
      ...proxy,
      request: JSON.parse(
        toDirect(JSON.stringify(proxy.request))
      ) as ProxyData['request'],
      source: 'postman',
      postmanName: data.name,
    }
    const match =
      take(byName, data.name, used) ?? take(byPath, pathKey(next), used)

    if (match) {
      used.add(match.id)
    }

    return { data, next, match }
  })

  // Only once every exact match is taken, so a loose one can't steal it.
  for (const candidate of candidates) {
    candidate.match ??= take(
      byPathAnyGroup,
      methodAndPath(candidate.next),
      used
    )

    if (candidate.match) {
      used.add(candidate.match.id)
    }
  }

  for (const { data, next, match } of candidates) {
    if (match === undefined) {
      added.push({ ...next, postmanChange: { status: 'added', at } })
      continue
    }

    if (sameRequest(match, next)) {
      replacements.set(match.id, {
        ...match,
        source: 'postman',
        postmanName: data.name,
      })
      continue
    }

    changed++
    replacements.set(match.id, {
      ...match,
      request: next.request,
      source: 'postman',
      postmanName: data.name,
      postmanChange: {
        status: 'changed',
        previousUrl: match.request.url,
        at,
      },
    })
  }

  const removedIds: string[] = []
  const manualRequests = current.map((request) => {
    const replacement = replacements.get(request.id)

    if (replacement) {
      return replacement
    }

    // Only requests that came from Postman can go missing from it.
    if (request.source !== 'postman') {
      return request
    }

    removedIds.push(request.id)

    return request.postmanChange?.status === 'removed'
      ? request
      : { ...request, postmanChange: { status: 'removed' as const, at } }
  })

  return {
    manualRequests: [...manualRequests, ...added],
    removedIds,
    added: added.length,
    changed,
    removed: removedIds.filter(
      (id) =>
        current.find((request) => request.id === id)?.postmanChange?.status !==
        'removed'
    ).length,
  }
}

const DIRECT_VAR = /\$\{correlation_vars\['([A-Za-z0-9_]+)'\]\}/g

function methodAndPath({ request }: ProxyData) {
  return `${request.method} ${request.url.split('?')[0]}`
}

function pathKey(request: ProxyData) {
  return `${request.group}\0${methodAndPath(request)}`
}

// The same key can repeat (the same call twice in one group): taking the first
// unused one pairs the nth incoming with the nth existing.
function occurrenceIndex(
  requests: ProxyData[],
  key: (request: ProxyData) => string
) {
  const index = new Map<string, ProxyData[]>()

  for (const request of requests) {
    const list = index.get(key(request)) ?? []
    list.push(request)
    index.set(key(request), list)
  }

  return index
}

function take(index: Map<string, ProxyData[]>, key: string, used: Set<string>) {
  return (index.get(key) ?? []).find(({ id }) => !used.has(id))
}

function sameRequest(a: ProxyData, b: ProxyData) {
  const shape = ({ request }: ProxyData) =>
    JSON.stringify([
      request.method,
      request.url,
      // Order doesn't change what is sent; Postman puts auth last, sheets first.
      request.headers
        .map(([name, value]) => `${name.toLowerCase()}: ${value}`)
        .sort(),
      request.content ?? '',
    ])

  return shape(a) === shape(b)
}
