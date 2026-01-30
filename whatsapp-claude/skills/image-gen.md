# Image Generation Skill

Generate images using Kenspire Studio API.

## API Details
- **Host:** `192.168.240.1` (Docker gateway)
- **Port:** `8001`
- **Endpoint:** `POST /generate`
- **Auth:** `X-Auth-Token: 182baf28-6a52-49c0-9035-d77eb32d3eef`
- **Status:** Poll `GET /status/{task_id}` until `SUCCESS`
- **Images saved to:** `/home/kj/servers/ImageGen/generated_images/`

## Available Image Models
- `flux` - Flux Schnell (fast, good quality) - **recommended default**
- `gpt-image-1` / `gpt-image-1-mini` - GPT Image models
- `imagen-3` / `imagen-4` / `imagen-4-ultra` - Google Imagen
- `gemini-2.5-flash-image` / `gemini-3-pro-image-preview` - Gemini image generation
- `recraft` - Recraft v3
- `ideogram` - Ideogram v2
- `seedream-4.5` - Seedream 4.5

## Available Video Models
- `wan-video/wan-2.2-t2v-fast` - WAN Text-to-Video
- `video_veo_3_fast` - Veo 3 Fast
- `bytedance/seedance-1-pro` - Seedance Pro

## How to Generate Images

Use Node.js to call the API (curl not available in container):

```javascript
const http = require('http');
const data = JSON.stringify({
  type: 'image',
  model: 'flux',  // or other model
  parameters: {
    prompt: 'Your prompt here'
  }
});

const req = http.request({
  hostname: '192.168.240.1',
  port: 8001,
  path: '/generate',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length,
    'X-Auth-Token': '182baf28-6a52-49c0-9035-d77eb32d3eef'
  }
}, res => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => console.log(body));
});
req.write(data);
req.end();
```

Then poll `/status/{task_id}` until status is `SUCCESS`.

## Image Parameters
- `prompt` (required) - Text description
- `aspect_ratio` - e.g., "16:9", "1:1", "9:16"
- `output_format` - "png", "jpg", "webp"

## Video Parameters
- `prompt` (required) - Text description
- `duration` - Length in seconds (1-10)
- `aspect_ratio` - "16:9", "9:16", "1:1"

## Response Format
```json
{
  "task_id": "abc123",
  "status": "SUCCESS",
  "result": {
    "url": "/generated_images/filename.webp",
    "model_name": "flux"
  }
}
```

## IMPORTANT: Returning Images to WhatsApp

After generation succeeds, **always send the image back to the user** using the media tag on its own line:

```
[IMAGE:/home/kj/servers/ImageGen/generated_images/{filename}]
```

- The full path is: `/home/kj/servers/ImageGen/generated_images/` + filename from `result.url`
- Send the `[IMAGE:...]` tag in a **clean standalone message** (not mixed with tool output)
- For videos, use `[FILE:/home/kj/servers/ImageGen/generated_media/{filename}]`
