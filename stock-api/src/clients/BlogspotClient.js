'use strict';

const { HttpClient } = require('../http/HttpClient.js');

/**
 * @typedef {Object} BlogspotPost
 * @property {string} id - Blogger entry ID (e.g. `tag:blogger.com,1999:blog-...post-...`)
 * @property {string} title - Post title
 * @property {string|null} url - Canonical post URL (`rel="alternate"`)
 * @property {string|null} publishedAt - ISO-8601 publish timestamp
 * @property {string|null} updatedAt - ISO-8601 update timestamp
 * @property {string[]} labels - Post category/label terms
 * @property {string} author - Display name of author
 * @property {string} text - Plain-text post body (HTML stripped)
 * @property {number} chars - Plain-text character count
 */

/**
 * @typedef {Object} BlogspotFeedPage
 * @property {string} blogTitle
 * @property {number} totalResults
 * @property {number} startIndex
 * @property {number} itemsPerPage
 * @property {string[]} labels
 * @property {BlogspotPost[]} posts
 */

/**
 * Convert Blogger HTML post content into readable plain text.
 *
 * @param {string|null|undefined} html
 * @returns {string}
 */
function htmlToText(html) {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Normalize one Blogger Atom/JSON feed entry into a compact `BlogspotPost`.
 *
 * @param {Object} entry
 * @returns {BlogspotPost|null}
 */
function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = (entry.id && entry.id.$t) || null;
  if (!id) return null;
  const altLink = (entry.link || []).find((l) => l && l.rel === 'alternate');
  const rawHtml = (entry.content && entry.content.$t) || (entry.summary && entry.summary.$t) || '';
  const text = htmlToText(rawHtml);

  return {
    id,
    title: String((entry.title && entry.title.$t) || '').trim(),
    url: (altLink && altLink.href) || null,
    publishedAt: (entry.published && entry.published.$t) || null,
    updatedAt: (entry.updated && entry.updated.$t) || null,
    labels: (entry.category || []).map((c) => c && c.term).filter(Boolean),
    author:
      (entry.author && entry.author[0] && entry.author[0].name && entry.author[0].name.$t) || '',
    text,
    chars: text.length,
  };
}

/**
 * Public Blogspot / Blogger JSON Feed v1.0 client (no auth required).
 * See `docs/blogspot-api-schemas.md` for full contract details.
 */
class BlogspotClient {
  /**
   * @param {string} blogSubdomainOrUrl - e.g. `'stockbee'` or `'https://stockbee.blogspot.com'`
   * @param {{ http?: HttpClient, jobName?: string, delayMs?: number }} [opts]
   */
  constructor(blogSubdomainOrUrl, { http, jobName, delayMs = 300 } = {}) {
    if (!blogSubdomainOrUrl || typeof blogSubdomainOrUrl !== 'string') {
      throw new Error('BlogspotClient requires a blog subdomain or URL');
    }
    const cleaned = blogSubdomainOrUrl.trim().replace(/\/+$/, '');
    this.baseUrl = /^https?:\/\//i.test(cleaned)
      ? cleaned.replace(/^http:\/\//i, 'https://')
      : `https://${cleaned}.blogspot.com`;
    this.http = http || new HttpClient({ timeout: 25000, jobName });
    this.delayMs = delayMs;
  }

  /** Attribute outbound calls to a job for API-usage auditing (instance-scoped). */
  setJobName(jobName) {
    if (this.http && typeof this.http.setJobName === 'function') this.http.setJobName(jobName);
  }

  /**
   * Fetch one page of posts from the public Blogger JSON feed.
   *
   * @param {{ startIndex?: number, maxResults?: number, label?: string|null, summaryOnly?: boolean }} [opts]
   * @returns {Promise<BlogspotFeedPage>}
   */
  async fetchPage({ startIndex = 1, maxResults = 150, label = null, summaryOnly = false } = {}) {
    const mode = summaryOnly ? 'summary' : 'default';
    const labelSeg = label ? `/-/${encodeURIComponent(label)}` : '';
    const clampedMax = Math.max(1, Math.min(150, Number(maxResults) || 150));
    const url = `${this.baseUrl}/feeds/posts/${mode}${labelSeg}?alt=json&start-index=${startIndex}&max-results=${clampedMax}`;

    const res = await this.http.get(url);
    const data = res && res.data && typeof res.data === 'object' ? res.data : res;
    const feed = (data && data.feed) || {};
    const totalResults = Number(
      (feed.openSearch$totalResults && feed.openSearch$totalResults.$t) || 0
    );
    const itemsPerPage = Number(
      (feed.openSearch$itemsPerPage && feed.openSearch$itemsPerPage.$t) || clampedMax
    );
    const entries = Array.isArray(feed.entry) ? feed.entry : [];

    return {
      blogTitle: String((feed.title && feed.title.$t) || '').trim(),
      totalResults,
      startIndex,
      itemsPerPage,
      labels: (feed.category || []).map((c) => c && c.term).filter(Boolean),
      posts: entries.map(normalizeEntry).filter(Boolean),
    };
  }

  /**
   * Fetch all posts (up to `maxPages` pages) sequentially with a polite delay.
   *
   * @param {{ label?: string|null, maxResults?: number, maxPages?: number|null, onProgress?: (info: { page: number, fetched: number, total: number }) => void }} [opts]
   * @returns {Promise<{ blogTitle: string, totalResults: number, labels: string[], posts: BlogspotPost[] }>}
   */
  async fetchAll({ label = null, maxResults = 150, maxPages = null, onProgress = null } = {}) {
    const posts = [];
    let startIndex = 1;
    let page = 0;
    let blogTitle = '';
    let totalResults = 0;
    let labels = [];

    for (;;) {
      page += 1;
      const res = await this.fetchPage({ startIndex, maxResults, label });
      if (!blogTitle && res.blogTitle) blogTitle = res.blogTitle;
      if (res.totalResults) totalResults = res.totalResults;
      if (!labels.length && res.labels.length) labels = res.labels;

      posts.push(...res.posts);
      if (typeof onProgress === 'function') {
        onProgress({ page, fetched: posts.length, total: totalResults });
      }

      if (res.posts.length === 0) break;
      if (totalResults > 0 && posts.length >= totalResults) break;
      if (maxPages != null && page >= maxPages) break;

      startIndex += res.posts.length;
      if (this.delayMs > 0) {
        await new Promise((r) => setTimeout(r, this.delayMs));
      }
    }

    return { blogTitle, totalResults, labels, posts };
  }
}

module.exports = { BlogspotClient, htmlToText, normalizeEntry };
