'use strict';

const { BlogspotClient, htmlToText, normalizeEntry } = require('../BlogspotClient');

describe('BlogspotClient helpers', () => {
  test('htmlToText strips tags, decodes entities, and preserves line breaks', () => {
    expect(htmlToText('<p>Hello&nbsp;<b>EP</b> &amp; setup<br/>Line 2</p>')).toBe(
      'Hello EP & setup\nLine 2'
    );
    expect(htmlToText('')).toBe('');
  });

  test('normalizeEntry extracts fields and labels', () => {
    const post = normalizeEntry({
      id: { $t: 'tag:blogger.com,1999:blog-1.post-99' },
      title: { $t: 'Trade with Situational Awareness' },
      published: { $t: '2026-07-24T10:00:00.000-04:00' },
      updated: { $t: '2026-07-24T10:05:00.000-04:00' },
      category: [{ term: 'Episodic pivots' }, { term: 'Market Monitor' }],
      link: [{ rel: 'alternate', href: 'https://stockbee.blogspot.com/2026/07/sa.html' }],
      author: [{ name: { $t: 'Pradeep Bonde' } }],
      content: { $t: '<p>Focus on <b>EP9</b></p>' },
    });

    expect(post).toEqual({
      id: 'tag:blogger.com,1999:blog-1.post-99',
      title: 'Trade with Situational Awareness',
      url: 'https://stockbee.blogspot.com/2026/07/sa.html',
      publishedAt: '2026-07-24T10:00:00.000-04:00',
      updatedAt: '2026-07-24T10:05:00.000-04:00',
      labels: ['Episodic pivots', 'Market Monitor'],
      author: 'Pradeep Bonde',
      text: 'Focus on EP9',
      chars: 12,
    });
  });

  test('normalizeEntry returns null when id is missing', () => {
    expect(normalizeEntry({ title: { $t: 'No ID' } })).toBeNull();
  });
});

describe('BlogspotClient pagination and errors', () => {
  test('requires blog subdomain or URL', () => {
    expect(() => new BlogspotClient('')).toThrow(/requires a blog/);
  });

  test('fetches multiple pages cleanly and respects label filter', async () => {
    const calls = [];
    const mockHttp = {
      get: jest.fn(async (url) => {
        calls.push(url);
        if (url.includes('start-index=1')) {
          return {
            status: 200,
            data: {
              feed: {
                title: { $t: 'Stockbee' },
                openSearch$totalResults: { $t: '2' },
                openSearch$itemsPerPage: { $t: '1' },
                category: [{ term: 'Episodic pivots' }],
                entry: [
                  {
                    id: { $t: 'p1' },
                    title: { $t: 'Post 1' },
                    content: { $t: '<p>One</p>' },
                  },
                ],
              },
            },
          };
        }
        return {
          status: 200,
          data: {
            feed: {
              title: { $t: 'Stockbee' },
              openSearch$totalResults: { $t: '2' },
              openSearch$itemsPerPage: { $t: '1' },
              entry: [
                {
                  id: { $t: 'p2' },
                  title: { $t: 'Post 2' },
                  content: { $t: '<p>Two</p>' },
                },
              ],
            },
          },
        };
      }),
    };

    const client = new BlogspotClient('http://stockbee.blogspot.com/', {
      http: mockHttp,
      delayMs: 0,
    });
    const res = await client.fetchAll({ label: 'Episodic pivots', maxResults: 1 });

    expect(calls[0]).toBe(
      'https://stockbee.blogspot.com/feeds/posts/default/-/Episodic%20pivots?alt=json&start-index=1&max-results=1'
    );
    expect(calls[1]).toContain('start-index=2');
    expect(res.blogTitle).toBe('Stockbee');
    expect(res.posts.map((p) => p.id)).toEqual(['p1', 'p2']);
  });
});
