# Kenspire Skill

Generate images and videos using Kenny's Kenspire API server.

## Usage

When Kenny asks you to generate an image or video via WhatsApp, use this skill.

### Image Generation

```javascript
const kenspire = require('./kenspire.js');

// Generate with default model (Gemini 3 Pro)
const imagePath = await kenspire.generateImage("a beautiful sunset over mountains");

// Generate with specific model
const imagePath = await kenspire.generateImage(
  "a cat wearing a space helmet",
  "dalle4"
);

// Generate with options
const imagePath = await kenspire.generateImage(
  "cyberpunk city at night",
  "flux",
  {
    aspect_ratio: "16:9",
    number_of_images: 1
  }
);
```

### Video Generation

```javascript
// Generate video with default model (Sora 2)
const videoPath = await kenspire.generateVideo("waves crashing on a beach");

// Generate with specific model
const videoPath = await kenspire.generateVideo(
  "a drone flying through a forest",
  "veo-3",
  {
    duration: 5,
    aspect_ratio: "16:9"
  }
);
```

### List Available Models

```javascript
const models = kenspire.listModels();
// Returns: { image: [...], video: [...] }
```

## Available Image Models

- `gemini-3-pro` - Gemini 3 Pro Image (default, best quality)
- `gemini-flash` - Gemini 2.5 Flash Image (faster)
- `dalle4` - DALL-E 4
- `flux` - Flux
- `recraft` - Recraft v3
- `ideogram` - Ideogram v2
- `imagen-3` - Imagen 3
- `imagen-4` - Imagen 4
- `imagen-4-ultra` - Imagen 4 Ultra
- `gpt-image-1.5` - GPT Image 1.5
- `gpt-image-1` - GPT Image 1
- `seedream` - SeeDream 4.5

## Available Video Models

- `sora-2` - Sora 2 (default)
- `veo-3` - Google Veo 3 Fast
- `wan-t2v` - Wan 2.2 Text-to-Video
- `wan-i2v` - Wan 2.2 Image-to-Video
- `seedance` - ByteDance SeeDance 1 Pro

## Response Format

The skill returns the **local file path** to the generated media:

- Images: `/home/kj/servers/ImageGen/generated_images/[filename].png`
- Videos: `/home/kj/servers/ImageGen/generated_media/[filename].mp4`

Use the WhatsApp media tags to send to Kenny:
```
[IMAGE:/path/to/image.png]
[AUDIO:/path/to/video.mp4]
```

## Notes

- Kenspire API runs on `http://localhost:8888`
- Image generation typically takes 5-15 seconds
- Video generation can take 30-180 seconds
- The skill automatically polls for completion
- Default aspect ratio for images is 1:1
- Default aspect ratio for videos is 16:9
