import { describe, expect, it } from 'vitest'

import { parsePostman } from './parsePostman'
import { postmanCollectionUid } from './postmanLink'
import {
  mergePostmanRequests,
  postmanLinkError,
  withoutSecrets,
} from './postmanSync'

function collection(
  items: Array<{ name: string; url: string; body?: string }>
) {
  return JSON.stringify({
    variable: [
      { key: 'base', value: 'https://api.test' },
      { key: 'token', value: '' },
    ],
    item: [
      {
        name: '01. Orders',
        item: items.map(({ name, url, body }) => ({
          name,
          request: {
            method: body ? 'POST' : 'GET',
            header: [{ key: 'Authorization', value: 'Bearer {{token}}' }],
            url,
            ...(body && { body: { mode: 'raw', raw: body } }),
          },
        })),
      },
    ],
  })
}

const sync = (json: string) =>
  parsePostman(json, {}, new Set(['order_id']))!.requests

describe('mergePostmanRequests', () => {
  const v1 = collection([
    { name: 'List', url: '{{base}}/v1/orders' },
    { name: 'Get', url: '{{base}}/v1/orders/{{order_id}}' },
  ])

  it('keeps runtime variables as script placeholders', () => {
    const [, get] = sync(v1)

    expect(get?.url).toBe('https://api.test/v1/orders/{order_id}')
    expect(get?.headers).toEqual([
      { name: 'Authorization', value: 'Bearer {token}' },
    ])
  })

  it('marks changed, added and removed requests and keeps ids', () => {
    const first = mergePostmanRequests([], sync(v1), 1)
    const [list, get] = first.manualRequests

    const v2 = collection([
      { name: 'Get', url: '{{base}}/v2/orders/{{order_id}}' },
      { name: 'Create', url: '{{base}}/v2/orders', body: '{}' },
    ])
    const second = mergePostmanRequests(first.manualRequests, sync(v2), 2)

    expect(second).toMatchObject({ added: 1, changed: 1, removed: 1 })
    expect(second.removedIds).toEqual([list!.id])

    const changed = second.manualRequests.find(({ id }) => id === get!.id)
    expect(changed?.request.url).toBe('https://api.test/v2/orders/{order_id}')
    expect(changed?.postmanChange).toEqual({
      status: 'changed',
      previousUrl: 'https://api.test/v1/orders/{order_id}',
      at: 2,
    })

    // Nothing new on Postman: a repeat sync changes nothing.
    const third = mergePostmanRequests(second.manualRequests, sync(v2), 3)
    expect(third).toMatchObject({ added: 0, changed: 0, removed: 0 })
    expect(third.manualRequests).toHaveLength(3)
  })

  it('leaves hand-added and LoadRunner requests alone', () => {
    const [handAdded] = mergePostmanRequests([], sync(v1), 1).manualRequests
    const vugen = { ...handAdded!, id: 'vugen', source: 'vugen' as const }
    const own = {
      ...handAdded!,
      id: 'own',
      source: undefined,
      postmanName: undefined,
    }

    const result = mergePostmanRequests([vugen, own], sync(v1), 2)

    // `own` matches by path (a script built from the same sheet); vugen never.
    expect(result.manualRequests.find(({ id }) => id === 'vugen')).toBe(vugen)
    expect(result.manualRequests.find(({ id }) => id === 'own')?.source).toBe(
      'postman'
    )
  })
})

describe('Postman auth', () => {
  it('inherits bearer auth from the collection, unless a folder says noauth', () => {
    const json = JSON.stringify({
      auth: {
        type: 'bearer',
        bearer: [{ key: 'token', value: '{{access_token}}' }],
      },
      item: [
        {
          name: 'Login',
          auth: { type: 'noauth' },
          item: [{ name: 'Token', request: { url: 'https://a.test/token' } }],
        },
        {
          name: 'Api',
          item: [
            { name: 'List', request: { url: 'https://a.test/list' } },
            {
              name: 'Own header',
              request: {
                url: 'https://a.test/own',
                header: [{ key: 'authorization', value: 'Basic x' }],
              },
            },
          ],
        },
      ],
    })
    const [token, list, own] = parsePostman(
      json,
      {},
      new Set(['access_token'])
    )!.requests

    expect(token?.headers).toEqual([])
    expect(list?.headers).toEqual([
      { name: 'Authorization', value: 'Bearer {access_token}' },
    ])
    expect(own?.headers).toEqual([{ name: 'authorization', value: 'Basic x' }])
  })
})

describe('withoutSecrets', () => {
  it('drops credentials and tokens before the file is saved', () => {
    expect(
      withoutSecrets({
        baseUrl: 'https://a',
        password: 'p',
        access_token: 't',
        apiKey: 'k',
        username: 'u',
      })
    ).toEqual({ baseUrl: 'https://a', username: 'u' })
  })
})

describe('postmanLinkError', () => {
  it('accepts a collection link, a Via API link or a bare uid', () => {
    expect(
      postmanLinkError(
        'https://team.postman.co/workspace/My~6f1c2d3e-1111-2222-3333-444455556666/collection/9287079-f040515a-49e0-4e91-8333-0e77b45319ba?action=share'
      )
    ).toBeNull()
    expect(
      postmanLinkError(
        'https://api.postman.com/collections/9287079-f040515a-49e0-4e91-8333-0e77b45319ba?access_key=k'
      )
    ).toBeNull()
    expect(
      postmanLinkError('9287079-f040515a-49e0-4e91-8333-0e77b45319ba')
    ).toBeNull()
  })

  it('turns away a Postman link that is not a collection', () => {
    expect(
      postmanLinkError('https://team.postman.co/workspace/My~6f1c2d3e')
    ).toMatch(/collection/)
    expect(postmanLinkError('not a link')).not.toBeNull()
  })
})

describe('postmanCollectionUid', () => {
  it('takes the collection uid, not the workspace id', () => {
    expect(
      postmanCollectionUid(
        'https://team.postman.co/workspace/My~6f1c2d3e-1111-2222-3333-444455556666/collection/9287079-f040515a-49e0-4e91-8333-0e77b45319ba'
      )
    ).toBe('9287079-f040515a-49e0-4e91-8333-0e77b45319ba')
  })
})
