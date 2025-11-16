# EML to JSON Parser

This project provides a Cloudflare Worker to parse `.eml` email files into structured JSON. Includes a simple frontend for drag-and-drop file upload and JSON output.

## Features

- Accepts `.eml` files up to 30MB.
- Parses email headers and body (text/html).
- Frontend allows drag-and-drop upload and copy JSON with a single click.

## Usage, Development & Testing

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/DavidJKTofan/cf-eml-json-parser)

### Frontend

Open your deployed Worker in a browser and drag-and-drop a `.eml` file. Copy JSON using the _"Copy JSON"_ button.

### API Endpoint

POST `.eml` file to `/parse` endpoint:

```bash
curl -X POST "http://localhost:8787/parse" \
  --data-binary @test-email.eml \
  -H "Content-Type: message/rfc822"
```

Response:

```json
{
  "parsed": {
    "headers": { ... },
    "subject": "...",
    "from": "...",
    "to": "...",
    "text": "...",
    "html": "...",
    "attachments": [ ... ]
  }
}
```

- Returns `400` if not `.eml`.
- Returns `413` if file exceeds 30MB.

# Disclaimer

For educational purposes only.
