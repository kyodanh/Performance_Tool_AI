import { app, ipcMain } from 'electron'
import { z } from 'zod'

import {
  decryptString,
  encryptString,
  isEncryptionAvailable,
} from '@/main/encryption'
import { readFile, unlink, writeFile } from '@/utils/fs'
import * as path from '@/utils/path'
import { postmanCollectionUid } from '@/views/Generator/ApiRequest/postmanLink'

import { PostmanEntry, PostmanHandler } from './types'

const API = 'https://api.getpostman.com'
const TIMEOUT = 30_000

// The key reads and writes the whole Postman account, so it lives here,
// encrypted, and the renderer only ever asks for a collection by link.
const keyFile = () =>
  path.join(app.getPath('userData'), 'k6-studio-postman-key.json')

async function readKey(): Promise<string | null> {
  try {
    const { apiKey } = JSON.parse(await readFile(keyFile(), 'utf-8')) as {
      apiKey: string
    }

    return decryptString(apiKey)
  } catch {
    return null
  }
}

async function getJson(url: string, apiKey?: string) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      ...(apiKey && { 'X-Api-Key': apiKey }),
    },
    signal: AbortSignal.timeout(TIMEOUT),
  })

  if (response.status === 401 || response.status === 403) {
    throw new Error('Postman refused the key or link. Check the API key.')
  }

  if (response.status === 404) {
    throw new Error(
      'Collection not found. Is it in a workspace this key can see?'
    )
  }

  if (!response.ok) {
    throw new Error(`Postman answered ${response.status}.`)
  }

  return (await response.json()) as unknown
}

async function getWithKey(apiPath: string) {
  const apiKey = await readKey()

  if (apiKey === null) {
    throw new Error('Add your Postman API key first (PMAK-…).')
  }

  return getJson(`${API}${apiPath}`, apiKey)
}

const EntrySchema = z.object({
  id: z.string().optional(),
  uid: z.string().optional(),
  name: z.string(),
})

function toEntries(list: unknown, id: 'id' | 'uid'): PostmanEntry[] {
  if (!Array.isArray(list)) {
    return []
  }

  return list
    .flatMap((item) => {
      const parsed = EntrySchema.safeParse(item)
      const value = parsed.success ? parsed.data[id] : undefined

      return parsed.success && value
        ? [{ id: value, name: parsed.data.name.trim() }]
        : []
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function fetchCollection(url: string) {
  const uid = postmanCollectionUid(url)
  // A Via API link carries its own access key; any other URL is fetched as is.
  const needsKey = uid !== null && !url.includes('access_key=')

  let json: unknown

  if (needsKey) {
    json = await getWithKey(`/collections/${uid}`)
  } else {
    json = await getJson(url)
  }

  return JSON.stringify(
    typeof json === 'object' && json !== null && 'collection' in json
      ? json.collection
      : json
  )
}

export function initialize() {
  ipcMain.handle(PostmanHandler.HasKey, async () => (await readKey()) !== null)

  ipcMain.handle(PostmanHandler.SetKey, async (_, key: string | null) => {
    if (key === null) {
      await unlink(keyFile()).catch(() => undefined)
      return
    }

    if (!isEncryptionAvailable()) {
      throw new Error(
        'This system has no secure storage, so the key is not saved.'
      )
    }

    // Fails fast on a mistyped key instead of on the next sync.
    await getJson(`${API}/me`, key.trim())
    await writeFile(
      keyFile(),
      JSON.stringify({ apiKey: encryptString(key.trim()) }),
      { mode: 0o600 }
    )
  })

  ipcMain.handle(PostmanHandler.FetchCollection, (_, url: string) =>
    fetchCollection(url)
  )

  ipcMain.handle(PostmanHandler.ListWorkspaces, async () => {
    const json = (await getWithKey('/workspaces')) as { workspaces?: unknown }

    return toEntries(json.workspaces, 'id')
  })

  ipcMain.handle(
    PostmanHandler.ListCollections,
    async (_, workspaceId: string) => {
      const json = (await getWithKey(
        `/collections?workspace=${encodeURIComponent(workspaceId)}`
      )) as { collections?: unknown }

      return toEntries(json.collections, 'uid')
    }
  )
}
