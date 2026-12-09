export enum PostmanHandler {
  HasKey = 'postman:has-key',
  SetKey = 'postman:set-key',
  FetchCollection = 'postman:fetch-collection',
  ListWorkspaces = 'postman:list-workspaces',
  ListCollections = 'postman:list-collections',
}

export interface PostmanEntry {
  /** Workspace id, or collection uid (what a sync link takes). */
  id: string
  name: string
}
