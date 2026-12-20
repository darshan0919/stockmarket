# Blogspot / Blogger Public JSON Feed API Schemas

Public, unauthenticated read-only feed served by Blogspot blogs (used for Pradeep Bonde's **Stockbee** archive at `https://stockbee.blogspot.com/`). Confirmed live `2026-12-20` (`5,156` total posts, `28` labels).

Client: [`stock-api/src/clients/BlogspotClient.js`](../stock-api/src/clients/BlogspotClient.js)  
CLI facade: `yarn blogspot:fetch --blog stockbee` ([`packages/jobs-runtime/scripts/fetchBlogspotPosts.js`](../packages/jobs-runtime/scripts/fetchBlogspotPosts.js))

---

## 1. `GET https://<blog>.blogspot.com/feeds/posts/{mode}[/-/{label}]`

**Auth:** None (public feed).

**Path parameters:**

| Param   | Values                            | Notes                                                                             |
| ------- | --------------------------------- | --------------------------------------------------------------------------------- |
| `mode`  | `default` \| `summary`            | `default` returns full HTML `content.$t`; `summary` returns metadata/snippet only |
| `label` | optional URL-encoded label string | Filters posts by Blogger label (e.g. `Episodic%20pivots`, `Market%20Monitor`)     |

**Query parameters:**

| Param         | Type               | Required                                  | Notes                            |
| ------------- | ------------------ | ----------------------------------------- | -------------------------------- |
| `alt`         | `'json'`           | Yes                                       | Returns JSON instead of Atom XML |
| `start-index` | integer (1-based)  | No (default `1`)                          | Offset for pagination            |
| `max-results` | integer (`1..150`) | No (default `25`, client clamps to `150`) | Number of entries per page       |

**Response envelope (`200 OK`):**

```json
{
  "version": "1.0",
  "encoding": "UTF-8",
  "feed": {
    "id": { "$t": "tag:blogger.com,1999:blog-..." },
    "title": { "$t": "Stockbee" },
    "openSearch$totalResults": { "$t": "5156" },
    "openSearch$startIndex": { "$t": "1" },
    "openSearch$itemsPerPage": { "$t": "150" },
    "category": [{ "term": "Episodic pivots" }],
    "entry": [
      {
        "id": { "$t": "tag:blogger.com,1999:blog-...post-..." },
        "published": { "$t": "2026-07-24T..." },
        "updated": { "$t": "2026-07-24T..." },
        "category": [{ "term": "Episodic pivots" }],
        "title": { "$t": "Trade with Situational Awareness" },
        "content": { "type": "html", "$t": "<p>...</p>" },
        "link": [
          {
            "rel": "alternate",
            "type": "text/html",
            "href": "https://stockbee.blogspot.com/2026/07/..."
          }
        ],
        "author": [{ "name": { "$t": "Pradeep Bonde" } }]
      }
    ]
  }
}
```

**Notes:**

- `openSearch$totalResults` is returned as a numeric string (`Number(...)`).
- `entry` may be omitted on empty/out-of-range pages.
- Posts are returned newest-first (`published` descending).
- Stockbee's blog carries `28` labels (including `Episodic pivots`, `Market Monitor`, `Significant Moves`, `Canslim`, `key posts`, `Sector Trends`, `Short Selling`, `Scans`, `IPO`, `Earnings`, `Books`, `Float`).
- **Rate limiting:** undocumented; client uses sequential paging with a default `300 ms` delay between requests (`~35` requests for the full 5,156-post archive).
