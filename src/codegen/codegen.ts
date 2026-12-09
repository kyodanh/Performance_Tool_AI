import { K6_EXPORTS, REQUIRED_IMPORTS } from '@/constants/imports'
import { getCustomCodeSnippet } from '@/rules/parameterization'
import { applyRules } from '@/rules/rules'
import { ProxyData, RequestSnippetSchema } from '@/types'
import { GeneratorFileData } from '@/types/generator'
import { CustomCodeValue, ParameterizationRule, TestRule } from '@/types/rules'
import { DataFile, Variable } from '@/types/testData'
import { Pacing, TestOptions, ThinkTime } from '@/types/testOptions'
import { isBinaryContent, safeBtoa } from '@/utils/format'
import { groupProxyData } from '@/utils/groups'
import { getContentTypeWithCharsetHeader } from '@/utils/headers'
import * as path from '@/utils/path'
import {
  effectiveThinkTime,
  requestKey,
  resolveThinkTime,
} from '@/utils/thinkTime'
import { exhaustive } from '@/utils/typescript'
import {
  FILE_MARKER,
  parseMultipart,
} from '@/views/Generator/ApiRequest/formData'

import {
  cleanupRecording,
  generateScriptHeader,
  processRedirectChains,
  shouldIncludeHeaderInScript,
} from './codegen.utils'
import { generateImportStatement } from './imports'
import { generateOptions } from './options'
import { SERVER_ERROR_LOG_HELPER } from './serverErrorLog'

export { isBinaryContent }

interface GenerateScriptParams {
  recording: ProxyData[]
  generator: GeneratorFileData
  scriptPath: string
}

export function generateScript({
  recording,
  generator,
  scriptPath,
}: GenerateScriptParams): string {
  const runtime = generator.options.runtime
  const hasBinaryContent = recording.some(
    ({ request }) => request.content != null && isBinaryContent(request.content)
  )

  return `
    // ${generateScriptHeader(generator.wizardUsed)}

    ${generateImports(generator, { hasBinaryContent })}

    export const options = ${generateOptions(generator.options)}

    // Applies to every request below. Raise it for slow report / export
    // endpoints, lower it to make a hung server fail fast.
    const HTTP_TIMEOUT = '${generator.options.httpTimeout}s'

    ${SERVER_ERROR_LOG_HELPER}

    ${generateVariableDeclarations(generator.testData.variables)}
    ${generateDataFileDeclarations(generator.testData.files, scriptPath)}
    ${generateUploadDeclarations(recording, scriptPath)}
    ${generateGetUniqueItemFunction(generator.testData.files)}

    export default function() {
      // Tags every sample of this iteration so the run stats can count how many
      // iterations hit an error — the number a controller reports as failed
      // Vusers. k6 has no per-iteration verdict of its own.
      execution.vu.tags['iter'] = execution.scenario.iterationInTest
      execution.vu.tags['vu'] = execution.vu.idInTest
      ${generateDataRowTag(generator.testData.files)}
      ${wrapPacing(
        generateVUCode(
          recording,
          generator.rules,
          effectiveThinkTime(
            generator.options.thinkTime,
            runtime?.thinkTimeMode
          ),
          generator.options.rendezvous,
          generator.testData.variables,
          generator.options.loops,
          runtime?.continueOnError
        ),
        runtime?.pacing
      )}
    }
  `
}

/**
 * VuGen-style pacing around the iteration. `finally`, because a failed
 * transaction returns early and still has to be paced.
 */
export function wrapPacing(code: string, pacing?: Pacing): string {
  if (pacing === undefined || pacing.type === 'none') {
    return code
  }

  const wait =
    pacing.type === 'after'
      ? `sleep(${timingExpression(pacing.timing)})`
      : `sleep(Math.max(0, ${timingExpression(pacing.timing)} - (Date.now() - iterationStart) / 1000))`

  return `
    const iterationStart = Date.now()
    try {
      ${code}
    } finally {
      // Pacing (runtime settings)
      ${wait}
    }
  `
}

interface GenerateImportsOptions {
  hasBinaryContent?: boolean
}

export function generateImports(
  generator: GeneratorFileData,
  options: GenerateImportsOptions = {}
): string {
  const hasCSVDataFiles = generator.testData.files.some(({ name }) =>
    name.toLowerCase().endsWith('csv')
  )
  const hasJSONDataFiles = generator.testData.files.some(({ name }) =>
    name.toLowerCase().endsWith('json')
  )
  const imports = [
    ...REQUIRED_IMPORTS,
    // Import SharedArray for JSON files
    ...(hasJSONDataFiles ? [K6_EXPORTS['k6/data']] : []),
    // Import k6/experimental/csv for CSV files
    ...(hasCSVDataFiles
      ? [K6_EXPORTS['k6/experimental/csv'], K6_EXPORTS['k6/experimental/fs']]
      : []),
    // Import k6/encoding for binary content
    ...(options.hasBinaryContent ? [K6_EXPORTS['k6/encoding']] : []),
  ]

  return imports.map(generateImportStatement).join('\n')
}

export function generateVariableDeclarations(variables: Variable[]): string {
  if (variables.length === 0) {
    return ''
  }

  const variableKeyValuePairs = variables
    .filter(({ name }) => name)
    .map(({ name, value, file }) =>
      file
        ? // Getter, not a value: it must be read per iteration so each VU gets its
          // own row. Lazy evaluation also keeps it valid before FILES is awaited.
          `get "${name}"() { return getUniqueItem(FILES['${path.name(file.fileName)}'])['${file.propertyName}'] }`
        : `"${name}": ${JSON.stringify(value)}`
    )
    .join(',\n')

  return `const VARS = {\n${variableKeyValuePairs}\n};`
}

export function generateDataFileDeclarations(
  files: DataFile[],
  scriptPath: string
): string {
  if (files.length === 0) {
    return ''
  }

  const scriptDir = path.dirname(scriptPath)

  const fileKeyValuePairs = files
    .map(({ name }) => {
      const displayName = path.name(name)
      const relativePath = path.relative(scriptDir, name)
      const isCSV = name.toLowerCase().endsWith('csv')

      if (isCSV) {
        return `
        "${displayName}": await csv.parse(await fs.open('${relativePath}'), { asObjects: true })`
      }

      return `
        "${displayName}": new SharedArray("${displayName}", () => {
          const data = JSON.parse(open('${relativePath}'));
          return Array.isArray(data) ? data : [data];
        })`
    })
    .join(',\n')

  return `const FILES = {\n${fileKeyValuePairs}\n};`
}

/**
 * Form-data files picked into the Data folder. `open()` only works in the init
 * context, so each file is read once here and the requests reference it.
 * Keyed by file name: they all sit in the one Data folder.
 */
export function generateUploadDeclarations(
  recording: ProxyData[],
  scriptPath: string
): string {
  const files = new Set(
    recording.flatMap(({ request }) =>
      [...(request.content ?? '').matchAll(FILE_MARKER)].map(
        ([, filePath]) => filePath ?? ''
      )
    )
  )

  if (files.size === 0) {
    return ''
  }

  const scriptDir = path.dirname(scriptPath)
  const entries = [...files]
    .map(
      (filePath) =>
        `'${escapeSingleQuotedString(path.basename(filePath))}': open('${escapeSingleQuotedString(path.relative(scriptDir, filePath))}', 'b')`
    )
    .join(',\n')

  return `const UPLOADS = {\n${entries}\n};`
}

/**
 * A multipart body holding Data-folder files, as the object k6 turns into
 * multipart itself — `http.file` can't live inside a string body.
 *
 * ponytail: an object keeps one value per field name. Ceiling: a repeated
 * field (`files` twice) sends only the last; build the body by hand if needed.
 */
function uploadBody(request: ProxyData['request']): string | null {
  const contentType = getContentTypeWithCharsetHeader(request.headers) ?? ''

  if (
    !request.content ||
    !contentType.includes('multipart/form-data') ||
    request.content.match(FILE_MARKER) === null
  ) {
    return null
  }

  const fields = parseMultipart(request.content, contentType)

  if (fields === null) {
    return null
  }

  const entries = fields.map(
    ({ name, type, value, fileName, contentType, path: filePath }) => {
      const key = `'${escapeSingleQuotedString(name)}'`

      if (type === 'file' && filePath) {
        const file = escapeSingleQuotedString(path.basename(filePath))

        return `${key}: http.file(UPLOADS['${file}'], '${escapeSingleQuotedString(fileName)}', '${escapeSingleQuotedString(contentType || 'application/octet-stream')}')`
      }

      return `${key}: \`${escapeTemplateLiteral(value)}\``
    }
  )

  return `{ ${entries.join(', ')} }`
}

export function generateGetUniqueItemFunction(files: DataFile[]) {
  if (files.length === 0) {
    return ''
  }

  return `
    function getUniqueItem(array){
      return array[execution.scenario.iterationInTest % array.length]
    }`
}

/**
 * Tags every metric the VU emits with the data-file row this iteration used.
 * `getUniqueItem` picks the row by `iterationInTest`, so repeating that
 * expression names the row that fed the request — k6 puts VU tags in the CSV
 * `extra_tags` column, which is where the errors table reads them back from.
 *
 * The row index rather than the row's values: the tag ends up in the metric
 * stream, the run report and the AI analysis payload, and a data file holds
 * credentials as often as not.
 */
export function generateDataRowTag(files: DataFile[]): string {
  if (files.length === 0) {
    return ''
  }

  const rows = files
    .map(({ name }) => {
      const displayName = path.name(name)

      return `'${displayName}=' + (execution.scenario.iterationInTest % FILES['${displayName}'].length)`
    })
    .join(" + ';' + ")

  return `execution.vu.tags['data_row'] = ${rows}`
}

export function generateVUCode(
  recording: ProxyData[],
  rules: TestRule[],
  thinkTime: ThinkTime,
  rendezvous: TestOptions['rendezvous'] = {},
  variables: Variable[] = [],
  loops: TestOptions['loops'] = {},
  continueOnError = false
): string {
  const cleanedRecording = cleanupRecording(recording)
  const enabledRules = rules.filter((rule) => rule.enabled)

  const { requestSnippetSchemas, affectedRequestIds } = applyRules(
    cleanedRecording,
    enabledRules,
    variables
  )

  const snippets = processRedirectChains(
    requestSnippetSchemas,
    affectedRequestIds
  )
  const requestSnippets = generateRequestSnippetsFromSchemas(
    snippets,
    thinkTime,
    rendezvous,
    loops
  )

  const parameterizationRules = enabledRules.filter(
    (rule) => rule.type === 'parameterization'
  )
  const parameterizationCustomCode = generateParameterizationCustomCode(
    parameterizationRules
  )

  // Group requests after applying rules to correlate requests between different groups
  const groups = Object.entries(groupProxyData(requestSnippets))

  const groupSnippets = groups
    .map(([groupName, requestSnippetSchemas]) => {
      const requestSnippet = requestSnippetSchemas
        .map(({ snippet }) => snippet)
        .join('\n')

      return generateGroupSnippet(
        groupName,
        requestSnippet,
        thinkTime,
        continueOnError
      )
    })
    .join('\n')

  return [
    `
    let params
    let resp
    // Set by a failed request or check. Like LoadRunner with "continue on
    // error" off, the Vuser ends its iteration after the failing transaction
    // instead of running the rest of the script.
    let trans_failed = false
    let match
    let regex
    let url
    const correlation_vars = {}
    `,
    snippets.some(({ data }) => rendezvous[requestKey(data)])
      ? RENDEZVOUS_HELPER
      : '',
    parameterizationCustomCode,
    groupSnippets,
    thinkTime.sleepType === 'iterations' ? generateSleep(thinkTime.timing) : '',
  ].join('\n')
}

type GenerateRequestSnippetReturnValue = Array<{
  snippet: string
  group?: string
}>

export function generateRequestSnippetsFromSchemas(
  requestSnippetSchemas: RequestSnippetSchema[],
  thinkTime: ThinkTime,
  rendezvous: TestOptions['rendezvous'] = {},
  loops: TestOptions['loops'] = {}
): GenerateRequestSnippetReturnValue {
  return requestSnippetSchemas.reduce<GenerateRequestSnippetReturnValue>(
    (acc, requestSnippetSchema) => {
      const requestSnippet = generateSingleRequestSnippet(requestSnippetSchema)
      const timing = resolveThinkTime(thinkTime, requestSnippetSchema.data)
      const key = requestKey(requestSnippetSchema.data)
      const meets = rendezvous[key] === true
      const count = loops[key] ?? 1

      return [
        ...acc,
        {
          group: requestSnippetSchema.data.group,
          snippet: `
            ${meets ? 'rendezvous()' : ''}
            ${count > 1 ? `for (let loop = 0; loop < ${count}; loop++) {\n${requestSnippet}\n}` : requestSnippet}
            ${timing ? generateSleep(timing) : ''}
          `,
        },
      ]
    },
    []
  )
}

export function generateGroupSnippet(
  groupName: string,
  requestSnippets: string,
  thinkTime: ThinkTime,
  continueOnError = false
): string {
  // Continue on error: the next transaction starts with a clean slate instead
  // of the iteration ending here.
  return `group('${groupName}', function() {
    ${requestSnippets}
  });
  ${continueOnError ? 'trans_failed = false;' : 'if (trans_failed) return;'}
  ${thinkTime.sleepType === 'groups' ? `${generateSleep(thinkTime.timing)}` : ''}`
}

export function generateSingleRequestSnippet(
  requestSnippetSchema: RequestSnippetSchema
): string {
  const {
    before,
    after,
    data: { request },
    checks,
    noRedirect,
  } = requestSnippetSchema

  const method = `'${request.method}'`
  const url = `\`${escapeTemplateLiteral(request.url)}\``
  let content = 'null'
  const upload = uploadBody(request)

  try {
    if (upload !== null) {
      content = upload
    } else if (request.content) {
      if (isBinaryContent(request.content)) {
        const base64Content = safeBtoa(request.content)
        content = `encoding.b64decode('${base64Content}')`
      } else {
        const escapedContent = escapeTemplateLiteral(request.content)
        content = `\`${escapedContent}\``

        // if we have postData parameters we need to pass an object to the k6 post function because if it receives
        // a stringified json it won't correctly post the data.
        const contentTypeHeader =
          getContentTypeWithCharsetHeader(request.headers) ?? ''
        // Recorded forms arrive as a JSON object (HAR params); imported ones
        // (VuGen, API request) keep the raw `a=b&c=d` body, which k6 sends as is.
        if (
          contentTypeHeader.includes('application/x-www-form-urlencoded') &&
          request.content.trimStart().startsWith('{')
        ) {
          content = `JSON.parse(\`${escapedContent}\`)`
        }

        if (contentTypeHeader.includes('multipart/form-data')) {
          content = `\`${escapedContent.replace(/(?:\r\n|\r|\n)/g, '\\r\\n')}\``
        }
      }
    }
  } catch (error) {
    console.error('Failed to serialize request content', error)
  }

  // k6 writes the boundary of an object body, so the recorded one must go.
  const params = generateRequestParams(
    upload === null
      ? request
      : {
          ...request,
          headers: request.headers.filter(
            ([name]) => name.toLowerCase() !== 'content-type'
          ),
        },
    { disableRedirects: noRedirect }
  )

  const main = `
    url = http.url${url}
    resp = http.request(${method}, url, ${content}, params)
    logServerError(resp)
    if (resp.status === 0 || resp.status >= 400) trans_failed = true
  `

  return [params, ...before, main, generateChecks(checks), ...after].join('\n')
}

/**
 * k6 has no cross-VU barrier, so VUs meet on a shared wall-clock tick instead
 * of counting arrivals: everyone waits for the next 30s boundary and fires
 * together.
 *
 * ponytail: approximate on purpose. Ceiling — no "exactly N VUs" guarantee, and
 * an iteration longer than the period spreads VUs over several boundaries.
 * Upgrade path: a k6/experimental/redis counter if exactness matters.
 */
const RENDEZVOUS_HELPER = `
    function rendezvous(period = 30) {
      const now = Date.now()
      const next = Math.ceil(now / (period * 1000)) * period * 1000
      sleep(Math.max(0, (next - Date.now()) / 1000))
    }
    `

function generateSleep(timing: ThinkTime['timing']): string {
  if (timing.type === 'fixed' && timing.value === null) {
    return ''
  }

  return `sleep(${timingExpression(timing)})`
}

/** Seconds, as a JS expression: a number, or a fresh random pick per call. */
function timingExpression(timing: ThinkTime['timing']): string {
  switch (timing.type) {
    case 'fixed':
      return `${timing.value ?? 0}`
    case 'range':
      return `(Math.random() * (${timing.value.max} - ${timing.value.min}) + ${timing.value.min})`
    default:
      return exhaustive(timing)
  }
}

export function generateRequestParams(
  request: ProxyData['request'],
  options: { disableRedirects?: boolean } = {}
): string {
  const headers = request.headers
    .filter(([name]) => shouldIncludeHeaderInScript(name))
    .map(([name, value]) => `'${name}': \`${escapeTemplateLiteral(value)}\``)
    .join(',')

  // A recorded request carries its cookies in `cookies`, and k6's jar already
  // replays everything there that the recording itself set — only a correlated
  // value has to be pinned. An imported or hand-written request is the other
  // way round: empty `cookies`, a `Cookie` header nothing put in the jar, and
  // `shouldIncludeHeaderInScript` drops that header — so read it back here or
  // the cookie is never sent at all.
  // HTTP/2 splits cookies into one `cookie` header each — read them all, not
  // just the first. A correlation that targets Headers lands here rather than
  // in `cookies`, so correlated header cookies are pinned too.
  const headerCookies = request.headers
    .filter(([name]) => name.toLowerCase() === 'cookie')
    .flatMap(([, value]) => parseCookieHeader(value))

  const isCorrelated = ([, value]: [string, string]) =>
    value.includes('${correlation_vars[')

  const cookies = [
    ...new Map(
      request.cookies.length === 0
        ? headerCookies
        : [
            ...request.cookies.filter(isCorrelated),
            ...headerCookies.filter(isCorrelated),
          ]
    ),
  ]
    .map(
      ([name, value]) =>
        `'${name}': {value: \`${escapeTemplateLiteral(value)}\`, replace: true}`
    )
    .join(',\n')

  const params = [
    // ponytail: a script-level const instead of threading the value through
    // every snippet function — one place for the user to edit after export too.
    'timeout: HTTP_TIMEOUT',
    `headers: {
      ${headers}
    }`,
    `cookies: {
      ${cookies}
    }`,
    ...(options.disableRedirects ? ['redirects: 0'] : []),
  ]

  return `params = {
    ${params.join(',\n')}
  }`
}

function parseCookieHeader(header: string): Array<[string, string]> {
  return header
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => pair.includes('='))
    .map((pair) => {
      const separator = pair.indexOf('=')

      return [pair.slice(0, separator), pair.slice(separator + 1)] as [
        string,
        string,
      ]
    })
}

export function generateParameterizationCustomCode(
  rules: ParameterizationRule[]
): string {
  return rules
    .map((rule, index) => ({ rule, parameterizationIndex: index }))
    .filter(({ rule }) => rule.value?.type === 'customCode')
    .map(({ rule, parameterizationIndex }) =>
      getCustomCodeSnippet(
        (rule.value as CustomCodeValue).code,
        parameterizationIndex
      )
    )
    .join('\n')
}

const SAFE_INTERPOLATION =
  /\$\{(?:correlation_vars\['[^']*'\]|VARS\['[^']*'\]|getUniqueItem\(FILES\['[^']*'\]\)\['[^']*'\]|getParameterizationValue\d+\(\))\}/g

export function escapeTemplateLiteral(content: string): string {
  const sentinels: string[] = []
  const withSentinels = content.replace(SAFE_INTERPOLATION, (match) => {
    sentinels.push(match)
    return `__SAFE_INTERPOLATION_${sentinels.length - 1}__`
  })
  const escaped = withSentinels
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')
  return escaped.replace(
    /__SAFE_INTERPOLATION_(\d+)__/g,
    (_, index) => sentinels[Number(index)] ?? ''
  )
}

export function escapeSingleQuotedString(content: string): string {
  return content.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function generateChecks(checks: RequestSnippetSchema['checks']) {
  if (checks.length === 0) {
    return ''
  }

  const checksString = checks
    .map(
      ({ description, expression }) =>
        `'${escapeSingleQuotedString(description)}': ${expression}`
    )
    .join(',')

  // The `name` tag is what ties a failed check back to its request: k6 puts no
  // request context on a check sample, so an untagged check reports as a bare
  // name (see `CheckStats.request`). `url.name` is the same value `http.url`
  // tags the request with, so the two join exactly.
  return `if (!check(resp, { ${checksString} }, { name: url.name })) trans_failed = true`
}
