import { ipcRenderer } from 'electron'

import { PostmanEntry, PostmanHandler } from './types'

/** Whether a Postman API key is saved. The key itself never leaves main. */
export function hasKey() {
  return ipcRenderer.invoke(PostmanHandler.HasKey) as Promise<boolean>
}

/** Checks the key with Postman, then saves it encrypted; null removes it. */
export function setKey(key: string | null) {
  return ipcRenderer.invoke(PostmanHandler.SetKey, key) as Promise<void>
}

export function listWorkspaces() {
  return ipcRenderer.invoke(PostmanHandler.ListWorkspaces) as Promise<
    PostmanEntry[]
  >
}

export function listCollections(workspaceId: string) {
  return ipcRenderer.invoke(
    PostmanHandler.ListCollections,
    workspaceId
  ) as Promise<PostmanEntry[]>
}

/** The collection JSON behind a Postman link (browser or Via API link). */
export function fetchCollection(url: string) {
  return ipcRenderer.invoke(
    PostmanHandler.FetchCollection,
    url
  ) as Promise<string>
}
