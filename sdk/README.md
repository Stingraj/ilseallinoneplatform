# Libraries for the marketing API

Two small clients with nothing to install: copy the file into your project.

| Language | File | Needs |
| --- | --- | --- |
| JavaScript and TypeScript | `javascript/index.mjs`, types in `index.d.ts` | Node.js 18 or newer |
| Python | `python/marketing.py` | Python 3.9 or newer |

Create a key in the studio under **Marketing → Developers → API keys**, with only the permissions you need. Keep it on
your server: a key in a web page or an app can be read by anyone.

```bash
MARKETING_URL=https://your-site.example MARKETING_KEY=your-key node sdk/javascript/example.mjs
```

```bash
MARKETING_URL=https://your-site.example MARKETING_KEY=your-key python sdk/python/example.py
```

Every address, field and permission is described on your site at `/developers`. Both clients wait and try again when the
API asks them to slow down. After a server error they repeat only reading, never something that could send twice.

## Checking a webhook

Use the body exactly as it arrived, before parsing it.

```js
import { verifyWebhook } from './index.mjs';
if (!verifyWebhook(rawBody, request.headers['x-marketing-signature'], secret)) return response.status(400).end();
```

```python
from marketing import verify_webhook
if not verify_webhook(request.get_data(), request.headers.get("x-marketing-signature"), secret):
    abort(400)
```
