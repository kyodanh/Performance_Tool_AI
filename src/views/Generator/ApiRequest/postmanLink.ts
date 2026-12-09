// Shared by the renderer (to check the link) and main (to fetch it).

// `<owner id>-<collection id>` as in a browser link, or a bare collection id.
const UID =
  /(?:\d+-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/**
 * The collection a link points at: the part after `/collection/` in a browser
 * or API link, or the uid itself pasted on its own.
 */
export function postmanCollectionUid(link: string): string | null {
  const trimmed = link.trim()
  const inPath = /\/collections?\/([^/?#]+)/i.exec(trimmed)?.[1]
  const candidate = inPath ?? trimmed

  return UID.exec(candidate)?.[0] === candidate ? candidate : null
}

export function postmanLinkError(link: string): string | null {
  if (postmanCollectionUid(link) !== null) {
    return null
  }

  try {
    const { protocol, hostname } = new URL(link.trim())

    if (protocol !== 'https:' && protocol !== 'http:') {
      return 'Enter an http(s) link.'
    }

    if (hostname.endsWith('postman.co') || hostname.endsWith('postman.com')) {
      return 'Open the collection itself in Postman and copy that link (it contains /collection/…).'
    }

    // Any other URL that returns collection JSON, e.g. an export on a server.
    return null
  } catch {
    return 'Paste the collection link from Postman, or its id.'
  }
}
