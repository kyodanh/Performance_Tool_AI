import { contextBridge } from 'electron'

import * as ai from './handlers/ai/preload'
import * as app from './handlers/app/preload'
import * as auth from './handlers/auth/preload'
import * as browser from './handlers/browser/preload'
import * as browserRemote from './handlers/browserRemote/preload'
import * as browserTest from './handlers/browserTest/preload'
import * as claude from './handlers/claude/preload'
import * as cloud from './handlers/cloud/preload'
import * as data from './handlers/dataFiles/preload'
import * as fs from './handlers/fs/preload'
import * as generator from './handlers/generator/preload'
import * as har from './handlers/har/preload'
import * as httpRequest from './handlers/httpRequest/preload'
import * as loadGenerator from './handlers/loadGenerator/preload'
import * as log from './handlers/log/preload'
import * as postman from './handlers/postman/preload'
import * as proxy from './handlers/proxy/preload'
import * as script from './handlers/script/preload'
import * as settings from './handlers/settings/preload'
import * as ui from './handlers/ui/preload'
import * as Sentry from './sentry'

const studio = {
  auth,
  proxy,
  browser,
  script,
  data,
  har,
  httpRequest,
  ui,
  generator,
  browserTest,
  app,
  log,
  settings,
  browserRemote,
  cloud,
  ai,
  claude,
  loadGenerator,
  postman,
  fs,
  platform: process.platform,
} as const

contextBridge.exposeInMainWorld('studio', studio)

Sentry.configureRendererProcess(studio.settings.getSettings)

export type Studio = typeof studio
