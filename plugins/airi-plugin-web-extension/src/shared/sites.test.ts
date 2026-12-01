import { describe, expect, it } from 'vitest'

import { detectSiteFromUrl, extractVideoId } from './sites'

describe('extractVideoId', () => {
  it('reads the video id of a YouTube watch URL', () => {
    expect(extractVideoId('youtube', 'https://example.com/watch?v=abc123')).toBe('abc123')
  })

  it('reads the video id of a Bilibili video URL', () => {
    expect(extractVideoId('bilibili', 'https://example.com/video/BV1xx411c7mD')).toBe('BV1xx411c7mD')
  })

  it('reads a different id for each part of a Bilibili multi-part video', () => {
    expect(extractVideoId('bilibili', 'https://example.com/video/BV1xx411c7mD?p=2')).toBe('BV1xx411c7mD?p=2')
    expect(extractVideoId('bilibili', 'https://example.com/video/BV1xx411c7mD?p=3')).toBe('BV1xx411c7mD?p=3')
  })

  it('reads the plain id for the first part of a Bilibili video', () => {
    expect(extractVideoId('bilibili', 'https://example.com/video/BV1xx411c7mD?p=1')).toBe('BV1xx411c7mD')
    expect(extractVideoId('bilibili', 'https://example.com/video/BV1xx411c7mD?p=abc')).toBe('BV1xx411c7mD')
  })

  it('reads a different id for each Bilibili bangumi episode', () => {
    expect(extractVideoId('bilibili', 'https://example.com/bangumi/play/ep101')).toBe('ep101')
    expect(extractVideoId('bilibili', 'https://example.com/bangumi/play/ep102')).toBe('ep102')
  })
})

describe('detectSiteFromUrl', () => {
  it('knows a video site by its host and its subdomains', () => {
    expect(detectSiteFromUrl('https://youtube.com/watch?v=abc123')).toBe('youtube')
    expect(detectSiteFromUrl('https://www.youtube.com/watch?v=abc123')).toBe('youtube')
    expect(detectSiteFromUrl('https://youtu.be/abc123')).toBe('youtube')
    expect(detectSiteFromUrl('https://www.bilibili.com/video/BV1xx411c7mD')).toBe('bilibili')
    expect(detectSiteFromUrl('https://b23.tv/abc123')).toBe('bilibili')
  })

  // ROOT CAUSE:
  //
  // The host was tested with `host.includes('youtube.com')`. A host that only
  // contains the name of a video site, such as `youtube.com.example.com`,
  // passed, so the extension treated an unrelated page as that video site.
  //
  // We fixed this by accepting only the domain itself and its subdomains.
  it('does not take a host that only contains the name of a video site', () => {
    expect(detectSiteFromUrl('https://youtube.com.example.com/watch?v=abc123')).toBe('unknown')
    expect(detectSiteFromUrl('https://notyoutube.com/watch?v=abc123')).toBe('unknown')
    expect(detectSiteFromUrl('https://bilibili.com.example.com/video/BV1xx411c7mD')).toBe('unknown')
    expect(detectSiteFromUrl('https://example.com/youtu.be/abc123')).toBe('unknown')
    expect(detectSiteFromUrl('https://example.com/?next=b23.tv')).toBe('unknown')
  })

  it('does not know a string that is not a URL', () => {
    expect(detectSiteFromUrl('youtube.com')).toBe('unknown')
  })
})

describe('extractVideoId on a short link', () => {
  it('reads the id from the path of a youtu.be link', () => {
    expect(extractVideoId('youtube', 'https://youtu.be/abc123')).toBe('abc123')
  })

  it('reads the query of a host that only contains youtu.be', () => {
    expect(extractVideoId('youtube', 'https://youtu.be.example.com/abc123?v=xyz789')).toBe('xyz789')
  })
})
