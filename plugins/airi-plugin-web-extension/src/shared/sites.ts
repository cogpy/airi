import type { VideoSite } from './types'

/**
 * Whether `host` is `domain` or one of its subdomains.
 *
 * A substring test is not enough: `youtube.com.example.com` and
 * `notyoutube.com` both contain `youtube.com`.
 *
 * @example
 * isHostOf('www.youtube.com', 'youtube.com')
 * // => true
 */
function isHostOf(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

export function detectSiteFromUrl(url: string): VideoSite {
  try {
    const host = new URL(url).hostname
    if (isHostOf(host, 'youtube.com') || isHostOf(host, 'youtu.be'))
      return 'youtube'
    if (isHostOf(host, 'bilibili.com') || isHostOf(host, 'b23.tv'))
      return 'bilibili'
    return 'unknown'
  }
  catch {
    return 'unknown'
  }
}

export function extractVideoId(site: VideoSite, url: string): string | undefined {
  try {
    const parsed = new URL(url)
    if (site === 'youtube') {
      if (isHostOf(parsed.hostname, 'youtu.be'))
        return parsed.pathname.replace('/', '') || undefined
      return parsed.searchParams.get('v') || undefined
    }
    if (site === 'bilibili') {
      const parts = parsed.pathname.split('/').filter(Boolean)
      const videoIndex = parts.findIndex(part => part === 'video')
      if (videoIndex >= 0) {
        // A multi-part video keeps one id and selects the part with `?p=`. Each part is a different video to notify about.
        const id = parts[videoIndex + 1]
        const part = Number(parsed.searchParams.get('p'))
        return id && part > 1 ? `${id}?p=${part}` : id
      }
      // A bangumi page is `/bangumi/play/<episode id>`. The first segment is the same for every episode.
      if (parts[0] === 'bangumi')
        return parts[2]
      return parts[0]
    }
  }
  catch {
    return undefined
  }

  return undefined
}

export function normalizeText(value: string | null | undefined) {
  return value?.replace(/\s+/g, ' ').trim() || ''
}
